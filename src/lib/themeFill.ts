/**
 * THEME FILL for Complete page: the cards that share the page's own scene, from the data server.
 *
 * `theme_fill` (tcgscan-data migration 85, 2026-10-21) takes the page's card ids, finds the
 * scene and object words two or more of them share, weights them by prominence and rarity, and
 * returns the cards that share at least two of those words, the page's own cards and same-art
 * copies left out. Only ids and scores come back: no tag reaches this device, the same boundary
 * as lib/depth and lib/themeScores. Publishable key only.
 *
 * A 404 (the migration not applied) or another 4xx is an honest "nothing": an empty list. A 5xx
 * or a network error is asked TWICE more, after 0.7 s and then 2 s (Triage QA 2027-01-01: the
 * first call right after Create answered 500 in all four walks and the Same theme tile sat empty;
 * under load the 500s ran for 4 to 5 s, so one retry at 0.7 s was not always enough), and if the
 * third try fails too it THROWS, so the sheet can tell "the server did not answer" (hide the tile)
 * from "no shared scene" (say so).
 */
import { getApiKey, getApiUrl } from 'tcgscan-browse';

export interface ThemeFillHit {
  id: string;
  artBand: number;
  fullArt: boolean;
  score: number;
}

/** Thrown when theme_fill failed three times (5xx or network); the caller hides the fill. */
export class ThemeFillUnavailable extends Error {}

/** The pause before each retry. */
const RETRY_MS = [700, 2000];

export async function themeFill(ids: readonly string[], limit = 60, opts: { fullArt?: boolean; retryMs?: readonly number[] } = {}): Promise<ThemeFillHit[]> {
  const url = getApiUrl();
  const key = getApiKey();
  if (!url || !key || ids.length === 0) return [];
  const body = JSON.stringify({ p_card_ids: ids, p_limit: Math.min(500, limit), ...(opts.fullArt === undefined ? {} : { p_full_art: opts.fullArt }) });
  let lastError = '';
  const pauses = opts.retryMs ?? RETRY_MS;
  for (let attempt = 0; attempt <= pauses.length; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, pauses[attempt - 1]));
    let res: Response;
    try {
      res = await fetch(`${url}/rpc/theme_fill`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body });
    } catch (e) {
      lastError = e instanceof Error ? e.message : 'network';
      continue;
    }
    if (res.status >= 500) {
      lastError = `HTTP ${res.status}`;
      continue;
    }
    if (!res.ok) return [];
    try {
      const rows = (await res.json()) as { id: string | number; art_band?: number; full_art?: boolean; score?: number }[] | null;
      return (rows ?? []).map((r) => ({ id: String(r.id), artBand: r.art_band ?? 2, fullArt: r.full_art === true, score: r.score ?? 0 }));
    } catch {
      return [];
    }
  }
  throw new ThemeFillUnavailable(`theme_fill unavailable (${lastError})`);
}
