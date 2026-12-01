/**
 * THE COLOUR LAB'S ARITHMETIC (MIC-080 round 2, owner 2026-11-30, on Discover "Binders in pink":
 * "yes add that"). Pure: the same sums search_binder_pages_by_cards does on the server
 * (supabase/migrations/20261111120000_discover_page_rank_floor.sql), redone per page so the lab
 * can show why a page counts, by how much, and which pages just missed.
 *
 *   page share = (sum of the colour share of every card in a pocket) / max(filled pockets, floor, 1)
 *   a page counts when share >= the colour's bar, it has at least `minCards` cards and one of
 *   them is in the colour. Only public pages count, and a page held by moderation never does;
 *   page numbers count every public page (held ones too), as the server's do.
 */

export type PageVerdict = 'counts' | 'near' | 'few' | 'held' | 'below';

export interface ScoredPage {
  pageId: string;
  /** Its number among the binder's public pages (what "p. 3" means on Discover). */
  pageNo: number;
  /** Pockets with a card in them (art-only pockets are not cards). */
  filled: number;
  /** Pockets whose card is in the colour (share >= the card floor). */
  inColour: number;
  /** The sum of those cards' shares. */
  sum: number;
  /** What the sum is divided by: max(filled, floor, 1). */
  divisor: number;
  share: number;
  verdict: PageVerdict;
}

export interface ScoreOpts {
  bar: number;
  minCards: number;
  floor: number;
  /** A near miss is at least this fraction of the bar (and under it). */
  nearFraction: number;
}

export const NEAR_FRACTION = 0.7;

export function scorePage(
  page: { id: string; pageNo: number; held: boolean; cardIds: readonly string[] },
  shareOf: ReadonlyMap<string, number>,
  o: ScoreOpts,
): ScoredPage {
  let sum = 0;
  let inColour = 0;
  for (const id of page.cardIds) {
    const s = shareOf.get(id);
    if (s === undefined) continue;
    sum += s;
    inColour += 1;
  }
  const filled = page.cardIds.length;
  const divisor = Math.max(filled, o.floor, 1);
  const share = sum / divisor;
  let verdict: PageVerdict;
  if (page.held) verdict = 'held';
  else if (share >= o.bar && inColour > 0 && filled >= Math.max(o.minCards, 1)) verdict = 'counts';
  else if (share >= o.bar) verdict = 'few';
  else if (share >= o.bar * o.nearFraction && inColour > 0) verdict = 'near';
  else verdict = 'below';
  return { pageId: page.id, pageNo: page.pageNo, filled, inColour, sum, divisor, share, verdict };
}

/** Public page numbers in order (position, then id), as the server numbers them. */
export function publicPageNumbers(pages: readonly { id: string; isPublic?: boolean }[]): Map<string, number> {
  const out = new Map<string, number>();
  let n = 0;
  for (const p of pages) {
    if (p.isPublic === false) continue;
    n += 1;
    out.set(p.id, n);
  }
  return out;
}

/** "0.31" */
export const fmtShare = (x: number) => (Math.round(x * 100) / 100).toFixed(2);

/** How a page's number was reached, in one line: "2.79 ÷ 9 pockets = 0.31". */
export function sumLine(p: ScoredPage): string {
  const why = p.divisor > p.filled ? `${p.divisor} (at least ${p.divisor}, page has ${p.filled})` : `${p.divisor} pockets`;
  return `${fmtShare(p.sum)} ÷ ${why} = ${fmtShare(p.share)}`;
}
