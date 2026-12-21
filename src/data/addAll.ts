/**
 * "ADD ALL N CARDS TO A BINDER" (MIC-091, owner 2026-12-17: "quickly bulk add some search results
 * to a binder and not have to manually click each one"). The browse kit hands over every match in
 * the order shown; this decides what lands: each card once, minus the ones the chosen binder
 * already holds (counted, so the toast can say how many were skipped).
 */
import { type DemoPage, occupiedCells } from './binderTypes.ts';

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

/**
 * Where a batch lands at the back of a binder, and how many cards fit there: the store's own rule
 * (addCardsToBinder without a start page). It starts on the first of the empty pages at the end,
 * else on a page added for it, one card a pocket, up to `maxPages`.
 */
export function backOfBinder(pages: readonly DemoPage[], maxPages: number): { startPage: number; room: number } {
  let start = pages.length;
  while (start > 0 && pages[start - 1].slots.length === 0) start -= 1;
  const last = pages[pages.length - 1];
  const perPage = last ? last.rows * last.cols : 9;
  // The store fills the FIRST empty page at the back, then adds pages; it does not go on to a second empty one.
  const onEmpty = start < pages.length ? pages[start].rows * pages[start].cols - occupiedCells(pages[start]).size : 0;
  return { startPage: start < pages.length ? start : pages.length, room: onEmpty + Math.max(0, maxPages - pages.length) * perPage };
}

/** What one destination of the editor's "Add all" would do, said before it is picked. */
export function addAllDetail(plan: { add: readonly string[]; skipped: number }, room: number, limit: string): string {
  const n = plan.add.length;
  const parts = !n ? [] : n <= room ? [`Adds ${n}`] : [`Adds the first ${Math.max(0, room)}`, `${n - Math.max(0, room)} left out (${limit})`];
  if (plan.skipped) parts.push(n ? `${plan.skipped} already in it` : `All ${plan.skipped} are already in it`);
  return parts.join(' · ');
}

/** What it did: "18 cards added to your hand; 7 didn't fit (a hand holds 24); 3 already in it". */
export function addAllResult(added: number, where: string, leftOut: number, limit: string, skipped: number): string {
  return (
    `${added} card${added === 1 ? '' : 's'} added to ${where}` +
    (leftOut > 0 ? `; ${leftOut} didn't fit (${limit})` : '') +
    (skipped > 0 ? `; ${skipped} already in it` : '')
  );
}

/**
 * The words on the browser's "Add all" button (owner, 2026-12-21: "add all N to binder"). It sits
 * in the results row in place of the count, so the number is the count too.
 */
export function addAllButtonLabel(n: number, total: number, short = false): string {
  const k = (x: number) => x.toLocaleString('en-US');
  // Short: the editor (it asks hand or binder next, owner 2026-12-21), or a row too narrow for more.
  return `${total > n ? 'Add first' : 'Add all'} ${k(n)}${short ? '' : ' to binder'}`;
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
