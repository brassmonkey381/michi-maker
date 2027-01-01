/**
 * MATCH A PICTURE (MIC-137), the client glue: ask the art-match function to read a picture, then
 * find cards that fit the read (what is in it, how it is drawn, its colours) in one ranked list.
 *
 * Loaded with import() from MatchPictureSheet, itself loaded with import() on press, so a visitor
 * without the 'art-match' flag downloads none of this.
 *
 * PRIVACY: client analytics events carry counts and the mode only. Never the picture, a colour
 * value, a tag word, the caption or a file name (the server logs the same way).
 */
import { getApiKey, getApiUrl, searchByColors } from 'tcgscan-browse';

import { cleanArtMatch, type ArtMatchRead } from '@/data/artMatch';
import { blendMatches, type Lab, type ScoredRow } from '@/data/artMatchRank';
import { promoteArtCards } from '@/data/artRank';
import { rarityBoost } from '@/data/storyBinder';
import { paletteDistance } from '@/data/suggestBackgrounds';
import { track } from '@/lib/analytics';
import { colorIndexHolding, loadedColorIndexes, loadPokemonColorIndexes, searchLoadedIndexes } from '@/lib/colorIndexes';
import { DEV_MODE } from '@/lib/devMode';
import type { ShrunkPicture } from '@/lib/shrinkForMatch';
import { requireSupabase } from '@/lib/supabase';
import { scoreThemeOutcome, type ThemeOutcome } from '@/lib/themeScoresCore';

export type ArtMatchAsk =
  | { status: 'ok'; read: ArtMatchRead }
  | { status: 'limit' | 'refused' | 'forbidden' | 'unavailable' | 'timeout' };

/** The browser gives up on a read after this long and falls back to the measured colours. */
export const ASK_TIMEOUT_MS = 25_000;

/**
 * Ask the art-match function to read one picture (JPEG base64, no data: prefix). Never throws.
 * 429 limit, 422 refused, 401/403 forbidden (a guest, or an account not on the tester list),
 * anything else or a bad answer unavailable, no answer in 25 s timeout. A 200 is cleaned again
 * here against the same closed list the server used.
 */
export async function askArtMatch(jpegBase64: string): Promise<ArtMatchAsk> {
  const started = Date.now();
  const done = (out: ArtMatchAsk): ArtMatchAsk => {
    const r = out.status === 'ok' ? out.read : null;
    track('art_match.ask', {
      status: out.status,
      ms: Date.now() - started,
      n_colours: r?.colours.length ?? 0,
      n_want: r?.want.length ?? 0,
      n_bonus: r?.bonus.length ?? 0,
      n_style: r?.style.length ?? 0,
    });
    return out;
  };
  const call = async (): Promise<ArtMatchAsk> => {
    try {
      const supabase = requireSupabase();
      const { data, error } = await supabase.functions.invoke<Record<string, unknown>>('art-match', { body: { image: jpegBase64, dev: DEV_MODE } });
      if (error) {
        // A non-2xx arrives as an error whose context is the response (lib/nameIdeas).
        const status = (error as { context?: Response }).context?.status;
        if (status === 429) return { status: 'limit' };
        if (status === 422) return { status: 'refused' };
        if (status === 401 || status === 403) return { status: 'forbidden' };
        return { status: 'unavailable' };
      }
      if (!data || typeof data !== 'object') return { status: 'unavailable' };
      // The server already passed the safety gate (a refusal is a 422), so the 200 is re-cleaned as safe.
      const v = cleanArtMatch({ ...data, label: 'safe', minor_concern: false });
      return v.ok ? { status: 'ok', read: v.read } : { status: 'unavailable' };
    } catch {
      return { status: 'unavailable' };
    }
  };
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<ArtMatchAsk>((resolve) => {
    timer = setTimeout(() => resolve({ status: 'timeout' }), ASK_TIMEOUT_MS);
  });
  const out = await Promise.race([call(), timeout]);
  if (timer) clearTimeout(timer);
  return done(out);
}

/* ----------------------------------------------------------------------------------------------
 * THE SESSION'S PICTURE. Kept in a module variable so the thumbnail chip beside the results can
 * reopen the sheet with the same picture, colours and chips, with no new read. Gone on reload.
 * -------------------------------------------------------------------------------------------- */

export type PictureState = 'reading' | 'ok' | 'limit' | 'refused' | 'forbidden' | 'unavailable' | 'timeout';

export type PictureSession = {
  pic: ShrunkPicture;
  /** Colours measured from the 32 px copy (pictureLab), null when that failed. */
  measured: Lab[] | null;
  state: PictureState;
  read: ArtMatchRead | null;
  /** The three colour dots as shown (snapped, or as the person edited them). */
  dots: Lab[];
  /** True once the person changed a dot: a late answer never overwrites it. */
  edited: boolean;
  /** The chips still on, by tag. */
  on: string[];
};

let session: PictureSession | null = null;
const listeners = new Set<() => void>();

export function lastPicture(): PictureSession | null {
  return session;
}

/** Replace the session's picture state; a sheet reading it (useSyncExternalStore) repaints. */
export function keepPicture(next: PictureSession | null): void {
  session = next;
  for (const l of listeners) l();
}

export function subscribePicture(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/* ----------------------------------------------------------------------------------------------
 * FINDING CARDS. Three lists (theme, style, colour), each fetched once per input and remembered,
 * so the sheet can warm them while the person edits (a chip re-runs theme and style; a dot re-runs
 * the colour list and the blend on the device) and "Find cards like this" is quick.
 * -------------------------------------------------------------------------------------------- */

export type PictureQuery = {
  want: string[];
  bonus: string[];
  style: string[];
  /** The palette to search by (weights need not sum to 1). */
  colours: Lab[];
};

export type CardFacts = { name?: string; fullArtKind?: string; rarity?: string } | undefined;

export const LABEL_LIKE = 'Like your picture' as const;
export const LABEL_COLOURS = "In your picture's colours" as const;

const THEME_OPTS = { limit: 400, timeoutMs: 8000 };
const themeMemo = new Map<string, Promise<ThemeOutcome>>();

function themeList(want: string[], bonus: string[]): Promise<ThemeOutcome> {
  if (!want.length) return Promise.resolve({ scores: [], ok: true });
  const key = JSON.stringify([want, bonus]);
  const hit = themeMemo.get(key);
  if (hit) return hit;
  const p = scoreThemeOutcome({ id: 'art-match', title: '', blurb: '', art: [], want, bonus }, THEME_OPTS, { url: getApiUrl(), key: getApiKey() }).then((r) => {
    if (!r.ok) themeMemo.delete(key); // a failure is tried again next time
    return r;
  });
  if (themeMemo.size > 24) themeMemo.clear();
  themeMemo.set(key, p);
  return p;
}

/** Start the theme and style calls for this query, so Find cards finds them done. */
export function warmPictureMatches(q: PictureQuery): void {
  void themeList(q.want, q.bonus);
  void themeList(q.style, q.bonus);
  void loadPokemonColorIndexes();
}

type ColourRow = { id: string; name: string; distance: number | null };

async function colourList(query: Lab[], facts: (id: string) => CardFacts): Promise<ColourRow[]> {
  if (!query.length) return [];
  await loadPokemonColorIndexes();
  if (loadedColorIndexes().length) {
    return searchLoadedIndexes(query, 'art', 400).map((h) => ({ id: h.id, name: facts(h.id)?.name ?? '', distance: distanceTo(query, h.id) ?? h.score }));
  }
  // No index loaded: the kit's search (server path), the colour score taken from the rank.
  const ids = await searchByColors(query, 'art', { limit: 120 }).catch(() => [] as string[]);
  return ids.map((id, i) => ({ id, name: facts(id)?.name ?? '', distance: (60 * i) / Math.max(1, ids.length) }));
}

function distanceTo(query: Lab[], id: string): number | null {
  const index = colorIndexHolding(id);
  if (!index) return null;
  const d = paletteDistance(query, index.colors(id, 'art'));
  return Number.isFinite(d) ? d : null;
}

function kindFrom(fullArtKind: string | undefined, rarity: string | undefined): 'sir' | 'ir' | 'nfa' | null {
  if (fullArtKind === 'special_illustration_rare') return 'sir';
  if (fullArtKind === 'illustration_rare') return 'ir';
  if (fullArtKind === 'named_full_art') return 'nfa';
  if (fullArtKind !== undefined || !rarity) return null;
  const boost = rarityBoost(rarity);
  return boost >= 0.6 ? 'ir' : boost >= 0.45 ? 'nfa' : null;
}

/**
 * Cards that fit the picture, best first (at most 120), and the results label.
 * No words, or both theme calls failed, or nothing came back with a theme or style score: the
 * colour list alone with artwork promoted, labelled "In your picture's colours".
 * `facts` reads the catalog (name, fullArtKind, rarity) for a card id.
 */
export async function findPictureMatches(q: PictureQuery, facts: (id: string) => CardFacts): Promise<{ ids: string[]; label: 'Like your picture' | "In your picture's colours" }> {
  const [T, S, C] = await Promise.all([themeList(q.want, q.bonus), themeList(q.style, q.bonus), colourList(q.colours, facts)]);
  const hasWords = q.want.length > 0 || q.style.length > 0;
  const themeFailed = (!q.want.length || !T.ok) && (!q.style.length || !S.ok);
  const rows = (o: ThemeOutcome): ScoredRow[] => (o.ok ? o.scores.filter((x) => x.qualifies).map((x) => ({ id: x.card.id, name: x.card.name, score: x.score })) : []);
  const theme = rows(T);
  const style = rows(S);
  const rarityOf = new Map<string, string>();
  for (const o of [T, S]) for (const x of o.scores) if (x.card.rarity) rarityOf.set(x.card.id, x.card.rarity);

  if (!hasWords || themeFailed || (!theme.length && !style.length)) {
    const ids = promoteArtCards(C.map((c) => c.id), (id) => facts(id)?.fullArtKind).slice(0, 120);
    track('art_match.find', { mode: 'colours', n: ids.length, n_theme: 0, n_style: 0, n_colour: C.length });
    return { ids, label: LABEL_COLOURS };
  }

  // Theme and style cards get a true colour score too, not just "outside the colour top 400".
  const inColour = new Set(C.map((c) => c.id));
  const colour: ColourRow[] = [...C];
  for (const r of [...theme, ...style]) {
    if (inColour.has(r.id)) continue;
    inColour.add(r.id);
    colour.push({ id: r.id, name: r.name, distance: distanceTo(q.colours, r.id) });
  }
  const blended = blendMatches({
    theme,
    style,
    colour,
    artKind: (id) => {
      const f = facts(id);
      return kindFrom(f ? (f.fullArtKind ?? '') : undefined, f?.rarity ?? rarityOf.get(id));
    },
    limit: 120,
  });
  if (DEV_MODE) {
    // Tuning MATCH_WEIGHTS (spec section 5): ids and numbers only.
    console.log('[art-match] top', blended.slice(0, 24).map((b) => `${b.id} t=${b.t.toFixed(2)} s=${b.s.toFixed(2)} c=${b.c.toFixed(2)} = ${b.score.toFixed(3)}`).join('\n'));
  }
  track('art_match.find', { mode: 'blend', n: blended.length, n_theme: theme.length, n_style: style.length, n_colour: C.length });
  return { ids: blended.map((b) => b.id), label: LABEL_LIKE };
}
