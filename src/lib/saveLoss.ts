/**
 * MIC-100 (Brian, 2026-12-24: "say which cards or art pockets were lost"): WHAT a failed save left behind, named so
 * the member can put it back.
 *
 * A failed write is not proof of loss: the change may have landed and only the reply was lost, or a multi-step move
 * may have half finished. So the first answer is a COMPARISON of the screen with the server's copy, pocket by pocket
 * (diffBinder), naming only real differences. Only when the server cannot be read does it fall back to what the
 * failed writes were carrying (guessFromFailures), worded "may not have saved".
 *
 * Pure: types only, so `node --test` covers it (saveLoss.test.ts). The store runs it; the banner shows it.
 * Nothing here goes into analytics but the counts (lossCounts).
 */
import type { DemoBinder, DemoPage, DemoSlot } from '@/data/binderTypes';

/** 1-based, as a person counts. page 'tray' for the binder's tray. */
export interface Where {
  page: number | 'tray';
  row: number;
  rowSpan: number;
  col: number;
}

export type LossKind =
  | 'not_saved' // on screen, not on the server
  | 'moved' // on the server, in another place
  | 'changed' // same place, different content or setting
  | 'still_saved' // removed on screen, still on the server
  | 'maybe'; // the server could not be read: the failed write was carrying this

export type LossWhat = 'card' | 'art' | 'pocket' | 'page' | 'order' | 'style' | 'cover' | 'name' | 'binder' | 'tray' | 'change';

export interface LossItem {
  /** Stable, for de-duplication across failures. */
  key: string;
  binderId: string | null;
  what: LossWhat;
  kind: LossKind;
  cardId?: string;
  /** Where on screen (for still_saved: where the server still has it). */
  where?: Where | null;
  /** For moved: where the server has it. */
  savedAt?: Where | null;
  /** For a page or a whole binder: how many pockets it holds. */
  pockets?: number;
  /** For 'maybe' on a removal: the thing was taken off the screen. */
  removed?: boolean;
  /**
   * MIC-103: the whole pocket as the screen had it (card or art, crop, spans, finish, sleeve) and the page it sat on,
   * kept in memory so "Put them back" can rebuild it after the screen is replaced. Never sent to analytics.
   */
  slot?: DemoSlot;
  pageId?: string;
  /** MIC-103: why "Put them back" could not restore it ("pocket 2 now has another card"). */
  reason?: string;
}

// --- comparison -------------------------------------------------------------------------------------------------

type Placed = { slot: DemoSlot; pageId: string; where: Where };

const slotWhat = (s: DemoSlot): LossWhat => (s.type === 'artwork' ? 'art' : s.type === 'card' ? 'card' : 'pocket');
/**
 * What a pocket shows. Settings a person would not call "lost" (sleeve colour, finish) are left out.
 * Through norm(), not plain JSON.stringify: image_crop is jsonb, and Postgres hands its keys back in its own order
 * ({ h, w, x, y }) where the screen built { x, y, w, h }. Plain stringify called a saved crop different (MIC-103).
 */
export const slotContent = (s: DemoSlot) => norm([s.type, s.cardId ?? null, s.imageUrl ?? null, s.rowSpan ?? 1, s.colSpan ?? 1, s.imageCrop ?? null]);
const contentOf = slotContent;
/** null and absent read the same: the server writes null where the screen leaves a field out. */
export function norm(v: unknown): string {
  return JSON.stringify(v ?? null, (_k, x) => {
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      const o: Record<string, unknown> = {};
      for (const k of Object.keys(x).sort()) if (x[k] !== undefined && x[k] !== null) o[k] = x[k];
      return o;
    }
    return x;
  });
}

function placed(b: DemoBinder, withTray: boolean, pageNo: (id: string, i: number) => number): Placed[] {
  const out: Placed[] = [];
  b.pages.forEach((p, i) => {
    for (const s of p.slots) out.push({ slot: s, pageId: p.id, where: { page: pageNo(p.id, i), row: s.row + 1, rowSpan: s.rowSpan ?? 1, col: s.col + 1 } });
  });
  if (withTray) (b.tray ?? []).forEach((s, i) => out.push({ slot: s, pageId: 'tray', where: { page: 'tray', row: 1, rowSpan: 1, col: i + 1 } }));
  return out;
}

const PAGE_STYLE_KEYS: (keyof DemoPage)[] = ['rows', 'cols', 'backgroundColor', 'sleeve', 'artBacking', 'artView', 'mat'];

/**
 * The real differences between the screen and the server's copy of one binder. `server` null: the server has no
 * such binder. `serverHasTray`: the read included the tray (a database without the tray migration has none).
 */
export function diffBinder(screen: DemoBinder, server: DemoBinder | null, serverHasTray = true): LossItem[] {
  const bid = screen.id;
  if (!server) {
    const pockets = screen.pages.reduce((n, p) => n + p.slots.length, 0) + (screen.tray?.length ?? 0);
    return [{ key: `binder:${bid}`, binderId: bid, what: 'binder', kind: 'not_saved', pockets }];
  }
  const items: LossItem[] = [];
  const screenPageNo = new Map(screen.pages.map((p, i) => [p.id, i + 1]));
  const serverPageIds = new Set(server.pages.map((p) => p.id));
  const screenPageIds = new Set(screen.pages.map((p) => p.id));
  // A server-only page is numbered where it sits on the server, after the screen's pages if it is past them.
  const pageNo = (id: string, i: number) => screenPageNo.get(id) ?? i + 1;

  // Whole pages first: a page that is only on one side is one item, not one per pocket.
  screen.pages.forEach((p, i) => {
    if (!serverPageIds.has(p.id)) items.push({ key: `page:${p.id}`, binderId: bid, what: 'page', kind: 'not_saved', where: { page: i + 1, row: 0, rowSpan: 1, col: 0 }, pockets: p.slots.length });
  });
  server.pages.forEach((p, i) => {
    if (!screenPageIds.has(p.id)) items.push({ key: `page:${p.id}`, binderId: bid, what: 'page', kind: 'still_saved', where: { page: i + 1, row: 0, rowSpan: 1, col: 0 }, pockets: p.slots.length });
  });

  const withTray = serverHasTray;
  const onBoth = (x: Placed) => x.pageId === 'tray' || (serverPageIds.has(x.pageId) && screenPageIds.has(x.pageId));
  const mine = placed(screen, withTray, (_id, i) => i + 1).filter(onBoth);
  const theirs = placed(server, withTray, pageNo).filter(onBoth);
  const theirsById = new Map(theirs.map((x) => [x.slot.id, x]));
  const used = new Set<string>();
  const leftMine: Placed[] = [];

  for (const m of mine) {
    const t = theirsById.get(m.slot.id);
    if (!t) { leftMine.push(m); continue; }
    used.add(t.slot.id);
    const sameCell = t.pageId === m.pageId && t.slot.row === m.slot.row && t.slot.col === m.slot.col;
    if (contentOf(t.slot) !== contentOf(m.slot)) {
      items.push({ key: `slot:${m.slot.id}`, binderId: bid, what: slotWhat(m.slot), kind: 'changed', cardId: m.slot.cardId, where: m.where, ...(sameCell ? {} : { savedAt: t.where }) });
    } else if (!sameCell) {
      items.push({ key: `slot:${m.slot.id}`, binderId: bid, what: slotWhat(m.slot), kind: 'moved', cardId: m.slot.cardId, where: m.where, savedAt: t.where });
    }
  }
  let leftTheirs = theirs.filter((t) => !used.has(t.slot.id));

  // Ids that differ but the same thing in the same place (a delete-then-insert that minted a new id) is no loss.
  const cell = (x: Placed) => `${x.pageId}|${x.slot.row}|${x.slot.col}|${contentOf(x.slot)}`;
  const theirCells = new Map<string, Placed[]>();
  for (const t of leftTheirs) theirCells.set(cell(t), [...(theirCells.get(cell(t)) ?? []), t]);
  const stillMine: Placed[] = [];
  for (const m of leftMine) {
    const hit = theirCells.get(cell(m))?.shift();
    if (hit) leftTheirs = leftTheirs.filter((t) => t !== hit);
    else stillMine.push(m);
  }
  // The same thing somewhere else: moved.
  for (const m of stillMine) {
    const i = leftTheirs.findIndex((t) => contentOf(t.slot) === contentOf(m.slot));
    if (i >= 0) {
      const t = leftTheirs[i];
      leftTheirs = leftTheirs.filter((_, j) => j !== i);
      items.push({ key: `slot:${m.slot.id}`, binderId: bid, what: slotWhat(m.slot), kind: 'moved', cardId: m.slot.cardId, where: m.where, savedAt: t.where });
    } else {
      items.push({ key: `slot:${m.slot.id}`, binderId: bid, what: slotWhat(m.slot), kind: 'not_saved', cardId: m.slot.cardId, where: m.where, slot: { ...m.slot }, pageId: m.pageId });
    }
  }
  for (const t of leftTheirs) items.push({ key: `slot:${t.slot.id}`, binderId: bid, what: slotWhat(t.slot), kind: 'still_saved', cardId: t.slot.cardId, where: t.where });

  // Page order and page settings, for pages on both sides.
  const order = (ids: string[], keep: Set<string>) => ids.filter((id) => keep.has(id)).join(',');
  const both = new Set([...screenPageIds].filter((id) => serverPageIds.has(id)));
  if (order(screen.pages.map((p) => p.id), both) !== order(server.pages.map((p) => p.id), both)) {
    items.push({ key: `order:${bid}`, binderId: bid, what: 'order', kind: 'changed' });
  }
  const serverPage = new Map(server.pages.map((p) => [p.id, p]));
  screen.pages.forEach((p, i) => {
    const sp = serverPage.get(p.id);
    if (sp && PAGE_STYLE_KEYS.some((k) => norm(p[k]) !== norm(sp[k]))) {
      items.push({ key: `style:${p.id}`, binderId: bid, what: 'style', kind: 'changed', where: { page: i + 1, row: 0, rowSpan: 1, col: 0 } });
    }
  });
  // Binder settings.
  if ((screen.title ?? '') !== (server.title ?? '')) items.push({ key: `name:${bid}`, binderId: bid, what: 'name', kind: 'changed' });
  if (norm(screen.cover) !== norm(server.cover)) items.push({ key: `cover:${bid}`, binderId: bid, what: 'cover', kind: 'changed' });
  if (norm(screen.pageStyle) !== norm(server.pageStyle)) items.push({ key: `bstyle:${bid}`, binderId: bid, what: 'style', kind: 'changed' });
  return sortItems(items);
}

// --- guess, when the server cannot be read ----------------------------------------------------------------------

export interface FailedWrite {
  edit: string;
  args: readonly unknown[];
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object';

/**
 * What the failed writes were carrying, located on the screen where possible. Every item is 'maybe': the server
 * was not read, so none of this is known to be lost.
 */
export function guessFromFailures(failures: readonly FailedWrite[], screen: readonly DemoBinder[]): LossItem[] {
  const slotAt = new Map<string, { b: DemoBinder; p: Placed }>();
  const pageAt = new Map<string, { b: DemoBinder; no: number; page: DemoPage }>();
  for (const b of screen) {
    for (const p of placed(b, true, (_id, i) => i + 1)) slotAt.set(p.slot.id, { b, p });
    b.pages.forEach((page, i) => pageAt.set(page.id, { b, no: i + 1, page }));
  }
  const binderOfPage = (id: unknown) => (typeof id === 'string' ? pageAt.get(id)?.b.id ?? null : null);
  const out = new Map<string, LossItem>();
  const add = (it: LossItem) => { if (!out.has(it.key)) out.set(it.key, it); };
  const slotItem = (s: unknown, pageId?: unknown, binderId?: string | null) => {
    if (!isObj(s) || typeof s.id !== 'string') return;
    const hit = slotAt.get(s.id);
    const slot = (hit?.p.slot ?? s) as DemoSlot;
    const where: Where | null = hit
      ? hit.p.where
      : typeof pageId === 'string' && pageAt.has(pageId)
        ? { page: pageAt.get(pageId)!.no, row: (slot.row ?? 0) + 1, rowSpan: slot.rowSpan ?? 1, col: (slot.col ?? 0) + 1 }
        : null;
    // A pocket the screen still shows, or a whole one the failed write carried, can be rebuilt later (MIC-103).
    const whole = !!hit || (typeof slot.type === 'string' && typeof slot.row === 'number' && typeof slot.col === 'number');
    const onPage = hit ? hit.p.pageId : typeof pageId === 'string' ? pageId : undefined;
    add({
      key: `slot:${slot.id}`,
      binderId: hit?.b.id ?? binderId ?? binderOfPage(pageId),
      what: slotWhat(slot),
      kind: 'maybe',
      cardId: slot.cardId,
      where,
      ...(whole && onPage ? { slot: { ...slot, rowSpan: slot.rowSpan ?? 1, colSpan: slot.colSpan ?? 1 }, pageId: onPage } : {}),
    });
  };
  const binderId = (a: unknown) => (typeof a === 'string' ? a : isObj(a) && typeof a.id === 'string' ? a.id : null);

  for (const f of failures) {
    const a = f.args;
    switch (f.edit) {
      case 'upsertSlot': slotItem(a[1], a[0]); break;
      case 'moveSlotToCell': slotItem(a[0], a[1]); break;
      case 'swapSlotCells': slotItem(a[1], a[0]); slotItem(a[3], a[2]); break;
      case 'insertTraySlots': for (const s of (Array.isArray(a[1]) ? a[1] : [])) slotItem(s, undefined, binderId(a[0])); break;
      case 'reseatSlots':
        for (const m of (Array.isArray(a[0]) ? a[0] : [])) if (isObj(m) && typeof m.slotId === 'string') slotItem({ id: m.slotId, row: m.row, col: m.col, type: 'card' }, m.pageId);
        break;
      case 'deleteSlot': add({ key: `slot:${String(a[0])}`, binderId: null, what: 'pocket', kind: 'maybe', removed: true }); break;
      case 'insertPage': {
        const page = a[1] as DemoPage | undefined;
        if (page?.id) {
          const at = pageAt.get(page.id);
          add({ key: `page:${page.id}`, binderId: binderId(a[0]), what: 'page', kind: 'maybe', where: at ? { page: at.no, row: 0, rowSpan: 1, col: 0 } : null, pockets: page.slots?.length ?? 0 });
        }
        break;
      }
      case 'updatePage': {
        const at = typeof a[0] === 'string' ? pageAt.get(a[0]) : undefined;
        add({ key: `style:${String(a[0])}`, binderId: at?.b.id ?? null, what: 'style', kind: 'maybe', where: at ? { page: at.no, row: 0, rowSpan: 1, col: 0 } : null });
        break;
      }
      case 'deletePage': add({ key: `page:${String(a[0])}`, binderId: null, what: 'page', kind: 'maybe', removed: true }); break;
      case 'reorderPages': add({ key: `order:${String(a[0])}`, binderId: binderId(a[0]), what: 'order', kind: 'maybe' }); break;
      case 'updateBinder': {
        const id = binderId(a[0]);
        const patch = isObj(a[1]) ? a[1] : {};
        const keys = Object.keys(patch);
        if (keys.includes('title')) add({ key: `name:${id}`, binderId: id, what: 'name', kind: 'maybe' });
        if (keys.includes('cover')) add({ key: `cover:${id}`, binderId: id, what: 'cover', kind: 'maybe' });
        if (keys.includes('pageStyle')) add({ key: `bstyle:${id}`, binderId: id, what: 'style', kind: 'maybe' });
        if (!keys.some((k) => k === 'title' || k === 'cover' || k === 'pageStyle')) add({ key: `change:${id}`, binderId: id, what: 'change', kind: 'maybe' });
        break;
      }
      case 'insertBinder': {
        const b = a[0] as DemoBinder | undefined;
        if (b?.id) add({ key: `binder:${b.id}`, binderId: b.id, what: 'binder', kind: 'maybe', pockets: b.pages.reduce((n, p) => n + p.slots.length, 0) });
        break;
      }
      case 'deleteBinder': add({ key: `binder:${String(a[0])}`, binderId: binderId(a[0]), what: 'binder', kind: 'maybe', removed: true }); break;
      case 'clearTray': add({ key: `tray:${String(a[0])}`, binderId: binderId(a[0]), what: 'tray', kind: 'maybe' }); break;
      case 'replaceBinder':
      case 'replaceBinderPages': {
        const id = binderId(a[0]);
        add({ key: `change:${id}`, binderId: id, what: 'change', kind: 'maybe' });
        break;
      }
      default: add({ key: `change:${f.edit}`, binderId: null, what: 'change', kind: 'maybe' });
    }
  }
  return sortItems([...out.values()]);
}

/** Which binders the failed writes touched, so only those are compared. Empty: could not tell. */
export function bindersOfFailures(failures: readonly FailedWrite[], screen: readonly DemoBinder[]): Set<string> {
  const ids = new Set<string>();
  for (const it of guessFromFailures(failures, screen)) if (it.binderId) ids.add(it.binderId);
  return ids;
}

function sortItems(items: LossItem[]): LossItem[] {
  const pageKey = (w?: Where | null) => (!w ? 1e9 : w.page === 'tray' ? 1e8 : w.page);
  return items.sort((x, y) => pageKey(x.where) - pageKey(y.where) || (x.where?.row ?? 0) - (y.where?.row ?? 0) || (x.where?.col ?? 0) - (y.where?.col ?? 0));
}

// --- words ------------------------------------------------------------------------------------------------------

const POCKET_WHATS = new Set<LossWhat>(['card', 'art', 'pocket']);

export function whereText(w: Where | null | undefined, long = false): string {
  if (!w) return '';
  if (w.page === 'tray') return 'tray';
  if (!w.row) return `page ${w.page}`;
  const rows = w.rowSpan > 1 ? `rows ${w.row}-${w.row + w.rowSpan - 1}` : `row ${w.row}`;
  return long ? `page ${w.page}, ${rows}, pocket ${w.col}` : `page ${w.page}, ${rows}`;
}

export function itemLabel(it: LossItem, nameOf: (cardId: string) => string | undefined): string {
  switch (it.what) {
    case 'card': return (it.cardId && nameOf(it.cardId)) || 'a card';
    case 'art': return 'an art pocket';
    case 'pocket': return it.removed ? 'a removed card' : 'a pocket';
    case 'page': return it.removed || it.kind === 'still_saved' ? 'a removed page' : 'a new page';
    case 'order': return 'page order';
    case 'style': return it.where ? 'page style' : 'binder style';
    case 'cover': return 'the cover';
    case 'name': return 'the binder name';
    case 'binder': return it.removed ? 'a deleted binder' : 'the whole binder';
    case 'tray': return 'the tray';
    default: return 'a change';
  }
}

/** One line of the full list. */
export function itemLine(it: LossItem, nameOf: (cardId: string) => string | undefined): string {
  const label = itemLabel(it, nameOf);
  const at = whereText(it.where, true);
  const pk = it.pockets ? ` with ${it.pockets} ${it.pockets === 1 ? 'pocket' : 'pockets'}` : '';
  if (it.reason) return `${label}${at ? ` (${at})` : ''}: couldn’t go back, ${it.reason}`;
  switch (it.kind) {
    case 'not_saved': return `${label}${pk}${at ? ` (${at})` : ''}: not saved`;
    case 'moved': return `${label}: moved to ${at}, still saved at ${whereText(it.savedAt, true)}`;
    case 'changed': return `${label}${at ? ` (${at})` : ''}: change not saved`;
    case 'still_saved': return `${label}${pk}: removed here, still saved${at ? ` at ${at}` : ''}`;
    default: return `${label}${pk}${at ? ` (${at})` : ''}: ${it.removed ? 'removal may not have saved' : 'may not have saved'}`;
  }
}

export interface LossSummary {
  headline: string;
  /** Up to 3 names with places, then "and N more". */
  names: string;
  lines: string[];
  more: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
function joinNames(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export function summarize(items: readonly LossItem[], basis: 'server' | 'guess', nameOf: (cardId: string) => string | undefined): LossSummary {
  const n = items.length;
  const pockets = items.every((it) => POCKET_WHATS.has(it.what));
  const noun = pockets ? ['pocket', 'pockets'] : ['change', 'changes'];
  const verb = basis === 'server' ? (n === 1 ? "didn't save" : "didn't save") : 'may not have saved';
  const headline = `${plural(n, noun[0], noun[1])} ${verb}`;
  const first = items.slice(0, 3);
  const short = (it: LossItem) => whereText(it.kind === 'still_saved' ? null : it.where);
  const shown = first.map((it) => {
    // Two names in the same row get their pocket too, so they do not read as one card listed twice.
    const at = first.some((o) => o !== it && short(o) && short(o) === short(it)) ? whereText(it.where, true) : short(it);
    return `${itemLabel(it, nameOf)}${at ? ` (${at})` : ''}`;
  });
  const more = Math.max(0, n - 3);
  const names = more ? `${shown.join(', ')} and ${more} more` : joinNames(shown);
  return { headline, names, lines: items.map((it) => itemLine(it, nameOf)), more };
}

/** The only part of a loss that goes to analytics: counts, never names or places. */
export function lossCounts(items: readonly LossItem[]): { cards: number; art: number; other: number } {
  let cards = 0, art = 0, other = 0;
  for (const it of items) {
    if (it.what === 'card') cards++;
    else if (it.what === 'art') art++;
    else other++;
  }
  return { cards, art, other };
}
