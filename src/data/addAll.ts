/**
 * "ADD ALL N CARDS TO A BINDER" (MIC-091, owner 2026-12-17: "quickly bulk add some search results
 * to a binder and not have to manually click each one"). The browse kit hands over every match in
 * the order shown; this decides what lands: each card once, minus the ones the chosen binder
 * already holds (counted, so the toast can say how many were skipped).
 */
import type { DemoPage } from './binderTypes.ts';

/** Cards a binder's pockets already hold. */
export function cardsInBinder(pages: readonly DemoPage[]): Set<string> {
  const out = new Set<string>();
  for (const p of pages) for (const s of p.slots) if (s.cardId) out.add(s.cardId);
  return out;
}

/** The ids to add, in order, each once, skipping what is already there. */
export function planAddAll(ids: readonly string[], already: ReadonlySet<string> = new Set()): { add: string[]; skipped: number } {
  const seen = new Set<string>();
  const add: string[] = [];
  let skipped = 0;
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (already.has(id)) skipped += 1;
    else add.push(id);
  }
  return { add, skipped };
}

/** Pages a new binder takes for `n` cards, nine pockets a page (pagesForCards). */
export const newBinderPages = (n: number): number => Math.ceil(Math.max(0, n) / 9);

/** A new binder's name from what was searched: "chimchar" reads "Chimchar"; a set view its set. */
export function addAllTitle(query: string, setName?: string | null): string {
  const q = query.trim().replace(/\s+/g, ' ');
  if (q) {
    const named = /[:<>=$]/.test(q) ? q : q.charAt(0).toUpperCase() + q.slice(1);
    return named.length > 60 ? `${named.slice(0, 59)}…` : named;
  }
  return setName?.trim() || 'New binder';
}
