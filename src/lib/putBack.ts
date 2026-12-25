/**
 * MIC-103 (Brian, 2026-12-24: "build the put them back fix"): the "Put them back" button in the save message.
 *
 * Rules, all decided here against a FRESH read of the server's copy (never the screen):
 * 1. Only card and art pockets that did not save (or may not have saved) go back. Moved, changed, removed, page,
 *    style and whole-binder items stay listed as they are.
 * 2. A pocket goes back only if its page still exists and every cell it covers is empty on the server, and it fits
 *    the page. Nothing is overwritten, deleted or moved: the write is an insert the database refuses on a taken cell.
 * 3. A pocket whose id the server already has at the same place is already back (a lost reply, or a retry): nothing
 *    is written again, so a retry cannot make duplicates (the slot ids are reused).
 * 4. Uploaded art whose picture never reached storage cannot be fixed by saving the pocket: it is skipped, so a
 *    broken picture is never saved.
 * 5. Only what a SECOND read shows counts as back (verifyPutBack).
 *
 * Pure: no react-native, no Supabase. The store runs the reads and writes.
 */
import type { DemoBinder, DemoPage, DemoSlot } from '@/data/binderTypes';

import type { LossItem } from './saveLoss.ts';

export interface PutBackWrite {
  item: LossItem;
  binderId: string;
  pageId: string;
  slot: DemoSlot;
}

export interface PutBackPlan {
  /** To insert, in list order. */
  put: PutBackWrite[];
  /** Already on the server where it belongs. */
  already: LossItem[];
  /** Could not go back, with the reason to show. */
  skipped: LossItem[];
  /** Not something this button restores (moved, changed, pages...). Listed as before. */
  untouched: LossItem[];
}

/** Can this list item be put back by the button at all? */
export function restorable(it: LossItem): boolean {
  return (it.what === 'card' || it.what === 'art') && (it.kind === 'not_saved' || it.kind === 'maybe') && !it.removed && !!it.slot && !!it.pageId && it.pageId !== 'tray';
}

/** Worth offering the button for: never tried, or its save failed and another try may work. A taken pocket or a gone
 * page will not change by pressing again, so it is listed without the button. */
export const RETRY_REASON = 'it didn’t save again: try again';
export function canTryAgain(it: LossItem): boolean {
  return restorable(it) && (!it.reason || it.reason === RETRY_REASON);
}

/** A picture that only ever lived on this device: the upload never finished. */
export function localPicture(url: string | undefined): boolean {
  return !!url && /^(blob:|data:|file:|content:|ph:|asset:)/i.test(url);
}

const covers = (s: DemoSlot, r: number, c: number) => r >= s.row && r < s.row + (s.rowSpan ?? 1) && c >= s.col && c < s.col + (s.colSpan ?? 1);
const content = (s: DemoSlot) => JSON.stringify([s.type, s.cardId ?? null, s.imageUrl ?? null, s.rowSpan ?? 1, s.colSpan ?? 1, s.imageCrop ?? null]);

function pageNumber(b: DemoBinder, pageId: string): number {
  return b.pages.findIndex((p) => p.id === pageId) + 1;
}

function blockerText(other: DemoSlot, r: number, c: number, span: boolean): string {
  const what = other.type === 'artwork' ? 'art' : other.type === 'card' ? 'another card' : 'something else';
  // The list line already names the pocket; a spanning one says which of its cells is taken.
  return span ? `row ${r + 1}, pocket ${c + 1} now has ${what}` : `that pocket now has ${what}`;
}

/**
 * @param server  the server's binders, freshly read (a binder missing from it is gone)
 * @param missingArt  picture URLs the store checked and found missing from storage
 */
export function planPutBack(items: readonly LossItem[], server: readonly DemoBinder[], missingArt: ReadonlySet<string> = new Set()): PutBackPlan {
  const plan: PutBackPlan = { put: [], already: [], skipped: [], untouched: [] };
  const byId = new Map(server.map((b) => [b.id, b]));
  // Cells this plan is about to fill, so two lost pockets cannot both claim one cell.
  const claimed = new Map<string, DemoSlot[]>();
  for (const it of items) {
    if (!restorable(it)) {
      plan.untouched.push(it);
      continue;
    }
    const slot = it.slot!;
    const skip = (reason: string) => plan.skipped.push({ ...it, reason });
    const b = it.binderId ? byId.get(it.binderId) : undefined;
    if (!b) {
      skip('the binder is gone');
      continue;
    }
    // Already there (a lost reply, a retry, or saved after all)?
    let found: { page: DemoPage; s: DemoSlot } | null = null;
    for (const p of b.pages) for (const s of p.slots) if (s.id === slot.id) found = { page: p, s };
    if (found) {
      if (found.page.id === it.pageId && found.s.row === slot.row && found.s.col === slot.col) plan.already.push(it);
      else skip(`it is saved on page ${pageNumber(b, found.page.id)} now`);
      continue;
    }
    const page = b.pages.find((p) => p.id === it.pageId);
    const no = it.where && it.where.page !== 'tray' ? it.where.page : null;
    if (!page) {
      skip(no ? `page ${no} is gone` : 'its page is gone');
      continue;
    }
    if (slot.type === 'artwork' && !slot.cardId && (localPicture(slot.imageUrl) || (slot.imageUrl && missingArt.has(slot.imageUrl)))) {
      skip('its picture never finished uploading: add it again');
      continue;
    }
    const rows = page.rows ?? 3, cols = page.cols ?? 3;
    const rs = slot.rowSpan ?? 1, cs = slot.colSpan ?? 1;
    if (slot.row + rs > rows || slot.col + cs > cols) {
      skip(`it no longer fits on page ${pageNumber(b, page.id)}`);
      continue;
    }
    let blocked: string | null = null;
    const mine = claimed.get(page.id) ?? [];
    for (let r = slot.row; r < slot.row + rs && !blocked; r++) {
      for (let c = slot.col; c < slot.col + cs && !blocked; c++) {
        const other = page.slots.find((s) => covers(s, r, c));
        if (other) blocked = blockerText(other, r, c, rs > 1 || cs > 1);
        else if (mine.some((s) => covers(s, r, c))) blocked = 'another lost pocket goes there';
      }
    }
    if (blocked) {
      skip(blocked);
      continue;
    }
    claimed.set(page.id, [...mine, slot]);
    plan.put.push({ item: it, binderId: b.id, pageId: page.id, slot });
  }
  return plan;
}

/** Which writes the server now really has: same id, same page, same cell, same content. */
export function verifyPutBack(writes: readonly PutBackWrite[], server: readonly DemoBinder[]): { back: PutBackWrite[]; missing: PutBackWrite[] } {
  const at = new Map<string, { pageId: string; s: DemoSlot }>();
  for (const b of server) for (const p of b.pages) for (const s of p.slots) at.set(s.id, { pageId: p.id, s });
  const back: PutBackWrite[] = [], missing: PutBackWrite[] = [];
  for (const w of writes) {
    const hit = at.get(w.slot.id);
    if (hit && hit.pageId === w.pageId && hit.s.row === w.slot.row && hit.s.col === w.slot.col && content(hit.s) === content(w.slot)) back.push(w);
    else missing.push(w);
  }
  return { back, missing };
}

/** "All 6 are back." / "4 of 6 are back." / "None could go back." */
export function putBackHeadline(back: number, tried: number): string {
  if (tried === 0 || back === 0) return 'None could go back yet';
  if (back === tried) return tried === 1 ? 'It’s back' : `All ${tried} are back`;
  return `${back} of ${tried} are back`;
}
