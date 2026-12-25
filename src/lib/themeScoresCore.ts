/**
 * MIC-022: the theme-scoring calls, with no kit import so `node --test` covers them (themeScoresCore.test.ts).
 * lib/themeScores wraps these with the data server's address and key. The why of the scoring itself is there.
 */
import type { StoryCard, ThemeScore } from '@/data/storyBinder';
import type { StoryTheme } from '@/data/storyThemes';

/** Where the score function lives. `fetch` is for tests. */
export interface ScoreApi {
  url: string;
  key: string;
  fetch?: typeof fetch;
}

/** A scored row as the RPC returns it. Snake case: this is the wire, not the domain. */
export interface ScoreRow {
  id: string | number;
  name?: string | null;
  rarity?: string | null;
  illustrator?: string | null;
  evolution_line?: string[] | null;
  language?: string | null;
  score: number | string;
  hits?: string[] | null;
  qualifies?: boolean | null;
}

export interface ScoreOptions {
  /**
   * Owned card ids. Omitted or null scores the whole catalog. AN EMPTY SET SCORES NOTHING (MIC-022): it used to be
   * dropped from the request, which silently asked for the whole catalog instead.
   */
  pool?: ReadonlySet<string> | null;
  /** Language bound; omitted is unconstrained. */
  languages?: string[];
  /**
   * How many scored cards to ask for.
   *
   * HIGHER THAN THE PAGE NEEDS, on purpose. The rarity filter still runs on this side, because
   * `isPictureRarity` is a display judgement about printings rather than anything the tag data
   * knows, so a limit tuned to the number of pockets would be cut down again after it arrived.
   */
  limit?: number;
  /** MIC-022: give up on one call after this long (it then counts as failed, []). Default: no limit. */
  timeoutMs?: number;
  /** Cancels the calls in flight (closing the sheet, a deadline). */
  signal?: AbortSignal;
}

/**
 * The biggest pool one call carries. Measured 2026-12-24: 2,000 ids in 0.8 s, 2,400 in 1.0 s, no cap. A bigger
 * collection is split and the parts merged: a card's score does not depend on the rest of the pool (checked on
 * 2,000 ids, one call vs two: same scores, same qualifying, only the order of `hits` differed), and the best `limit`
 * of the whole are always among the best `limit` of their own part.
 */
export const POOL_CHUNK = 2000;

export function body(theme: StoryTheme, opts: ScoreOptions, pool?: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {
    p_want: theme.want,
    p_bonus: theme.bonus ?? [],
    p_avoid: theme.avoid ?? [],
    p_limit: opts.limit ?? 400,
  };
  if (pool) out.p_pool = pool;
  if (opts.languages?.length) out.p_lang = opts.languages;
  return out;
}

/** The planner's order: qualifying first, then score, ties by id, so a plan is reproducible. */
export function byRank(a: ThemeScore, b: ThemeScore): number {
  return Number(b.qualifies) - Number(a.qualifies) || b.score - a.score || (a.card.id < b.card.id ? -1 : a.card.id > b.card.id ? 1 : 0);
}

export function toScore(r: ScoreRow): ThemeScore {
  const card: StoryCard = {
    id: String(r.id),
    name: r.name ?? '',
    rarity: r.rarity ?? '',
    illustrator: r.illustrator ?? undefined,
    evolutionLine: r.evolution_line ?? undefined,
    language: r.language ?? undefined,
  };
  return {
    card,
    score: Number(r.score) || 0,
    hits: r.hits ?? [],
    qualifies: Boolean(r.qualifies),
  };
}

/**
 * Every card that belongs to `theme`, best first, already scored.
 *
 * This is the old `themeCandidates` with its body on the server. It keeps that function's
 * contract: qualifying cards first, then by score, ties broken by id so a plan is reproducible.
 * Fails soft to [] — a theme with no candidates is a page the planner simply does not fill, and
 * that is the same outcome the corpus read had when it was refused.
 */
export type ThemeOutcome = { scores: ThemeScore[]; ok: boolean };

/** scoreTheme, plus whether the server answered (a failed or timed-out call and a theme with no cards both give []). */
export async function scoreThemeOutcome(theme: StoryTheme, opts: ScoreOptions, api: ScoreApi): Promise<ThemeOutcome> {
  const { url, key } = api;
  const fetcher = api.fetch ?? fetch;
  if (!url || !key || theme.want.length === 0) return { scores: [], ok: true };
  if (opts.pool && opts.pool.size === 0) return { scores: [], ok: true }; // nothing owned: nothing qualifies, no call
  const ids = opts.pool ? [...opts.pool] : null;
  const parts: (readonly string[] | undefined)[] = [];
  if (!ids) parts.push(undefined);
  else for (let i = 0; i < ids.length; i += POOL_CHUNK) parts.push(ids.slice(i, i + POOL_CHUNK));
  const one = async (pool?: readonly string[]): Promise<ThemeScore[] | null> => {
    const ctl = new AbortController();
    const stop = () => ctl.abort();
    opts.signal?.addEventListener('abort', stop);
    const timer = opts.timeoutMs ? setTimeout(stop, opts.timeoutMs) : null;
    try {
      if (opts.signal?.aborted) return null;
      const res = await fetcher(`${url}/rpc/score_cards_by_theme`, {
        method: 'POST',
        headers: { apikey: key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body(theme, opts, pool)),
        signal: ctl.signal,
      });
      if (!res.ok) return null;
      const rows = (await res.json()) as ScoreRow[] | null;
      return Array.isArray(rows) ? rows.map(toScore) : [];
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', stop);
    }
  };
  const got = await Promise.all(parts.map(one));
  if (got.some((g) => g === null)) return { scores: [], ok: false };
  if (got.length === 1) return { scores: got[0]!, ok: true };
  return { scores: got.flatMap((g) => g!).sort(byRank).slice(0, opts.limit ?? 400), ok: true };
}

export interface ScoreManyOptions extends ScoreOptions {
  /** How many calls at once. Default 1 (in order), which is what Story binder has always done. */
  concurrency?: number;
  /** MIC-022: stop waiting after this long overall; themes not back by then count as failed ([]). */
  deadlineMs?: number;
  /** After each theme settles: how many have, of how many. */
  onProgress?: (done: number, total: number) => void;
}

export interface ScoreManyResult {
  /** Aligned with the themes asked for: lists[i] is themes[i]'s, [] when it failed or was not back in time. */
  lists: ThemeScore[][];
  failed: number;
  timedOut: number;
}

/** Several themes, a few at a time, aligned to the input, never waiting past the deadline. */
export async function scoreThemesBounded(themes: readonly StoryTheme[], opts: ScoreManyOptions, api: ScoreApi): Promise<ScoreManyResult> {
  const lists: ThemeScore[][] = themes.map(() => []);
  const settled = themes.map(() => false);
  let failed = 0;
  let done = 0;
  const ctl = new AbortController();
  const outer = opts.signal;
  const abortAll = () => ctl.abort();
  outer?.addEventListener('abort', abortAll);
  let next = 0;
  const worker = async () => {
    while (next < themes.length && !ctl.signal.aborted) {
      const i = next++;
      const r = await scoreThemeOutcome(themes[i], { ...opts, signal: ctl.signal }, api);
      if (ctl.signal.aborted && !r.ok) return; // cut off by the deadline: counted below, not as a failure
      lists[i] = r.scores;
      settled[i] = true;
      if (!r.ok) failed++;
      done++;
      opts.onProgress?.(done, themes.length);
    }
  };
  const n = Math.max(1, Math.min(opts.concurrency ?? 1, themes.length || 1));
  const all = Promise.all(Array.from({ length: n }, worker));
  let timer: ReturnType<typeof setTimeout> | null = null;
  const deadline = opts.deadlineMs
    ? new Promise<void>((z) => { timer = setTimeout(() => { ctl.abort(); z(); }, opts.deadlineMs); })
    : null;
  await (deadline ? Promise.race([all, deadline]) : all);
  if (timer) clearTimeout(timer);
  outer?.removeEventListener('abort', abortAll);
  ctl.abort(); // nothing keeps running after we answer
  // A copy, so a call that lands after the answer cannot change what was returned.
  return { lists: lists.map((l, i) => (settled[i] ? l : [])), failed, timedOut: settled.filter((x) => !x).length };
}

