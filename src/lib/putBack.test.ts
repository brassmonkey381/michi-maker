/**
 * MIC-103: "Put them back". Run: `npm test`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { DemoBinder, DemoPage, DemoSlot } from '@/data/binderTypes';

import { canTryAgain, failuresAfterPutBack, localPicture, planPutBack, putBackHeadline, restorable, RETRY_REASON, verifyPutBack, withRestored } from './putBack.ts';
import { diffBinder, guessFromFailures, type LossItem } from './saveLoss.ts';

const card = (id: string, row: number, col: number, cardId: string, extra: Partial<DemoSlot> = {}): DemoSlot =>
  ({ id, row, col, rowSpan: 1, colSpan: 1, type: 'card', cardId, ...extra }) as DemoSlot;
const art = (id: string, row: number, col: number, extra: Partial<DemoSlot> = {}): DemoSlot =>
  ({ id, row, col, rowSpan: 1, colSpan: 1, type: 'artwork', imageUrl: 'https://x/a.png', ...extra }) as DemoSlot;
const page = (id: string, slots: DemoSlot[], extra: Partial<DemoPage> = {}): DemoPage => ({ id, rows: 3, cols: 3, slots, ...extra }) as DemoPage;
const binder = (pages: DemoPage[], extra: Partial<DemoBinder> = {}): DemoBinder =>
  ({ id: 'b1', title: 'B', layoutStyle: 'free', isExample: false, pages, ...extra }) as DemoBinder;
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

/** The server's copy, and a screen with extra pockets that did not save. */
function lost(extra: DemoSlot[], onPage = 1) {
  const server = binder([page('p1', [card('s1', 0, 0, 'pika')]), page('p2', [])]);
  const screen = clone(server);
  screen.pages[onPage].slots.push(...extra);
  return { server, screen, items: diffBinder(screen, server) };
}

test('the full pocket is kept on the list item: crop, spans, finish, sleeve', () => {
  const slot = art('a1', 0, 0, { rowSpan: 2, colSpan: 2, imageCrop: { x: 0, y: 0, w: 0.5, h: 0.5 }, finish: 'holo', sleeve: 'black' } as Partial<DemoSlot>);
  const { items } = lost([slot]);
  assert.equal(items.length, 1);
  assert.deepEqual(items[0].slot, slot);
  assert.equal(items[0].pageId, 'p2');
});

test('all restored: every lost card and art pocket goes back, in list order, ids reused', () => {
  const { server, items } = lost([card('c1', 0, 0, 'umb'), art('a1', 1, 1), card('c2', 2, 2, 'mew')]);
  const plan = planPutBack(items, [server]);
  assert.deepEqual(plan.put.map((w) => w.slot.id), ['c1', 'a1', 'c2']);
  assert.equal(plan.skipped.length, 0);
  assert.ok(plan.put.every((w) => w.pageId === 'p2' && w.binderId === 'b1'));
});

test('a pocket now taken by another card stays on the list with the reason, nothing is overwritten', () => {
  const { server, items } = lost([card('c1', 0, 1, 'umb')]);
  server.pages[1].slots.push(card('other', 0, 1, 'char'));
  const plan = planPutBack(items, [server]);
  assert.equal(plan.put.length, 0);
  assert.equal(plan.skipped[0].reason, 'that pocket now has another card');
});

test('a spanning art pocket is refused if ANY cell it covers is taken, and says which', () => {
  const { server, items } = lost([art('a1', 0, 0, { rowSpan: 2, colSpan: 2 })]);
  server.pages[1].slots.push(card('other', 1, 1, 'char'));
  const plan = planPutBack(items, [server]);
  assert.equal(plan.skipped[0].reason, 'row 2, pocket 2 now has another card');
});

test('a page that is gone: listed with "page N is gone"', () => {
  const { server, items } = lost([card('c1', 0, 0, 'umb')]);
  server.pages.splice(1, 1);
  const plan = planPutBack(items, [server]);
  assert.equal(plan.skipped[0].reason, 'page 2 is gone');
});

test('a binder that is gone', () => {
  const { items } = lost([card('c1', 0, 0, 'umb')]);
  assert.equal(planPutBack(items, []).skipped[0].reason, 'the binder is gone');
});

test('a page made smaller since: it no longer fits', () => {
  const { server, items } = lost([card('c1', 2, 2, 'umb')]);
  server.pages[1].rows = 2;
  assert.equal(planPutBack(items, [server]).skipped[0].reason, 'it no longer fits on page 2');
});

test('two lost pockets for one cell: the first goes back, the second is listed', () => {
  const items: LossItem[] = [
    { key: 'slot:c1', binderId: 'b1', what: 'card', kind: 'not_saved', slot: card('c1', 0, 0, 'umb'), pageId: 'p2', where: { page: 2, row: 1, rowSpan: 1, col: 1 } },
    { key: 'slot:c2', binderId: 'b1', what: 'card', kind: 'not_saved', slot: card('c2', 0, 0, 'mew'), pageId: 'p2', where: { page: 2, row: 1, rowSpan: 1, col: 1 } },
  ];
  const plan = planPutBack(items, [binder([page('p1', []), page('p2', [])])]);
  assert.deepEqual(plan.put.map((w) => w.slot.id), ['c1']);
  assert.equal(plan.skipped[0].reason, 'another lost pocket goes there');
});

test('a retry never duplicates: a pocket the server already has in place counts as back, no write', () => {
  const { server, items } = lost([card('c1', 0, 0, 'umb')]);
  server.pages[1].slots.push(card('c1', 0, 0, 'umb'));
  const plan = planPutBack(items, [server]);
  assert.equal(plan.put.length, 0);
  assert.deepEqual(plan.already.map((i) => i.key), ['slot:c1']);
});

test('the same id saved somewhere else (edited on another device): not moved, listed', () => {
  const { server, items } = lost([card('c1', 0, 0, 'umb')]);
  server.pages[0].slots.push(card('c1', 2, 2, 'umb'));
  assert.equal(planPutBack(items, [server]).skipped[0].reason, 'it is saved on page 1 now');
});

test('uploaded art that never reached storage is not saved as a broken picture', () => {
  const { server, items } = lost([art('a1', 0, 0, { imageUrl: 'blob:https://michi-maker.com/123' }), art('a2', 1, 0, { imageUrl: 'https://store/x.png' })]);
  const plan = planPutBack(items, [server], new Set(['https://store/x.png']));
  assert.equal(plan.put.length, 0);
  assert.deepEqual(plan.skipped.map((s) => s.reason), ['its picture never finished uploading: add it again', 'its picture never finished uploading: add it again']);
  assert.ok(localPicture('data:image/png;base64,xx') && !localPicture('https://a/b.png'));
});

test('moved, changed, removed, page and style items are not touched by the button', () => {
  const kinds: LossItem[] = [
    { key: 'a', binderId: 'b1', what: 'card', kind: 'moved', slot: card('m', 0, 0, 'umb'), pageId: 'p1' },
    { key: 'b', binderId: 'b1', what: 'card', kind: 'changed' },
    { key: 'c', binderId: 'b1', what: 'card', kind: 'still_saved' },
    { key: 'd', binderId: 'b1', what: 'page', kind: 'not_saved' },
    { key: 'e', binderId: 'b1', what: 'style', kind: 'maybe' },
    { key: 'f', binderId: 'b1', what: 'card', kind: 'maybe', removed: true },
  ];
  assert.ok(kinds.every((k) => !restorable(k)));
  assert.equal(planPutBack(kinds, [binder([page('p1', [])])]).untouched.length, kinds.length);
});

test('a guess (server not reachable earlier) is checked against the fresh copy: already saved means no write', () => {
  const screen = binder([page('p1', [card('c1', 0, 0, 'umb')])]);
  const items = guessFromFailures([{ edit: 'upsertSlot', args: ['p1', card('c1', 0, 0, 'umb')] }], [screen]);
  assert.ok(restorable(items[0]));
  const plan = planPutBack(items, [clone(screen)]);
  assert.equal(plan.put.length, 0);
  assert.equal(plan.already.length, 1);
  const plan2 = planPutBack(items, [binder([page('p1', [])])]);
  assert.equal(plan2.put.length, 1);
});

test('only what a second read shows counts as back', () => {
  const { server, items } = lost([card('c1', 0, 0, 'umb'), card('c2', 0, 1, 'mew')]);
  const plan = planPutBack(items, [server]);
  const after = clone(server);
  after.pages[1].slots.push(card('c1', 0, 0, 'umb'));
  const v = verifyPutBack(plan.put, [after]);
  assert.deepEqual(v.back.map((w) => w.slot.id), ['c1']);
  assert.deepEqual(v.missing.map((w) => w.slot.id), ['c2']);
});

test('headlines', () => {
  assert.equal(putBackHeadline(6, 6), 'All 6 are back');
  assert.equal(putBackHeadline(1, 1), 'It’s back');
  assert.equal(putBackHeadline(4, 6), '4 of 6 are back');
  assert.equal(putBackHeadline(0, 3), 'None could go back yet');
  // MIC-118: with changes still listed, the line counts only what went back and says how many did not.
  assert.equal(putBackHeadline(2, 2, 2), '2 cards are back · 2 couldn’t go back');
  assert.equal(putBackHeadline(1, 1, 1), '1 card is back · 1 couldn’t go back');
  assert.equal(putBackHeadline(0, 2, 2), 'None could go back yet');
});

test('the button is offered only while another try can help', () => {
  const base: LossItem = { key: 'slot:c1', binderId: 'b1', what: 'card', kind: 'not_saved', slot: card('c1', 0, 0, 'umb'), pageId: 'p1' };
  assert.ok(canTryAgain(base));
  assert.ok(canTryAgain({ ...base, reason: RETRY_REASON }));
  assert.ok(!canTryAgain({ ...base, reason: 'that pocket now has another card' }));
  assert.ok(!canTryAgain({ ...base, reason: 'page 2 is gone' }));
});

test('a failed swap is not "back": same id and pocket, but the server still has the earlier card', () => {
  // The user swapped pika for umb in s1, the save failed and the server could not be read: a guess with the NEW card.
  const screen = binder([page('p1', [card('s1', 0, 0, 'umb')])]);
  const items = guessFromFailures([{ edit: 'upsertSlot', args: ['p1', card('s1', 0, 0, 'umb')] }], [screen]);
  assert.ok(restorable(items[0]));
  const server = binder([page('p1', [card('s1', 0, 0, 'pika')])]);
  const plan = planPutBack(items, [server]);
  assert.equal(plan.already.length, 0);
  assert.equal(plan.put.length, 0, 'never overwritten');
  assert.equal(plan.skipped.length, 1);
  assert.equal(plan.skipped[0].reason, 'that pocket still has the earlier card');
  assert.ok(!canTryAgain(plan.skipped[0]));
  // Same for art, said as a picture.
  const artPlan = planPutBack(
    guessFromFailures([{ edit: 'upsertSlot', args: ['p1', art('s1', 0, 0, { imageUrl: 'https://x/new.png' })] }], [binder([page('p1', [art('s1', 0, 0, { imageUrl: 'https://x/new.png' })])])]),
    [binder([page('p1', [art('s1', 0, 0, { imageUrl: 'https://x/old.png' })])])],
  );
  assert.equal(artPlan.skipped[0]?.reason, 'that pocket still has the earlier picture');
});

test('a reseat guess that knew only the cell never inserts a blank pocket', () => {
  // The pocket was not on screen, so the failed reseat carried only id, page and cell.
  const items = guessFromFailures([{ edit: 'reseatSlots', args: [[{ slotId: 'gone1', pageId: 'p1', row: 1, col: 1 }]] }], [binder([page('p1', [])])]);
  assert.equal(items.length, 1);
  assert.ok(!restorable(items[0]), 'no cardId: not offered');
  const plan = planPutBack(items, [binder([page('p1', [])])]);
  assert.equal(plan.put.length, 0);
  assert.equal(plan.untouched.length, 1, 'still listed, as before');
  // A card needs its card; art needs a picture or a card.
  const base: LossItem = { key: 'k', binderId: 'b1', what: 'card', kind: 'maybe', pageId: 'p1', slot: card('x', 0, 0, '') };
  assert.ok(!restorable(base));
  assert.ok(!restorable({ ...base, what: 'art', slot: art('x', 0, 0, { imageUrl: undefined }) }));
  assert.ok(restorable({ ...base, what: 'art', slot: art('x', 0, 0, { imageUrl: undefined, cardId: 'pika' }) }));
});

test('edits made while it runs are kept: only the pockets that came back are added; late failures are kept', () => {
  // Pressed with c1 and c2 lost. Meanwhile the member renamed the binder and put a card in pocket (2, 2).
  const { items } = lost([card('c1', 0, 0, 'umb'), card('c2', 1, 1, 'mew')]);
  const server = binder([page('p1', [card('s1', 0, 0, 'pika')]), page('p2', [])]);
  const plan = planPutBack(items, [server]);
  const edited = binder([page('p1', [card('s1', 0, 0, 'pika')]), page('p2', [card('mine', 2, 2, 'eevee')])], { title: 'Renamed meanwhile' });
  const out = withRestored([edited], plan.put);
  assert.equal(out[0].title, 'Renamed meanwhile', 'the edit stays');
  assert.deepEqual(out[0].pages[1].slots.map((s) => s.id).sort(), ['c1', 'c2', 'mine']);
  // Nothing doubled: a pocket already on screen, or a cell the member filled, is left as the member has it.
  const twice = withRestored(out, plan.put);
  assert.equal(twice[0], out[0], 'no change, same object');
  const filled = binder([page('p1', [card('s1', 0, 0, 'pika')]), page('p2', [card('mine', 0, 0, 'eevee')])]);
  assert.deepEqual(withRestored([filled], plan.put)[0].pages[1].slots.map((s) => s.id).sort(), ['c2', 'mine']);
  // An untouched binder keeps its identity.
  const other = binder([], { id: 'b2' });
  assert.equal(withRestored([other], plan.put)[0], other);
  // Failures from before the press belong to the list; any that arrive meanwhile are kept, with the error up.
  assert.deepEqual(failuresAfterPutBack(['a', 'b'], 2), { late: [], clearError: true });
  assert.deepEqual(failuresAfterPutBack(['a', 'b', 'late'], 2), { late: ['late'], clearError: false });
  assert.deepEqual(failuresAfterPutBack([], 2), { late: [], clearError: true }, 'a list reset meanwhile is not a new failure');
});

test('a crop the server hands back in jsonb key order is the same crop', () => {
  // The screen builds { x, y, w, h } (BinderScreen's default too); Postgres jsonb returns { h, w, x, y }.
  const screenCrop = { x: 0, y: 0, w: 1, h: 1 };
  const pgCrop = { h: 1, w: 1, x: 0, y: 0 };
  const { items } = lost([art('a1', 1, 1, { imageCrop: screenCrop } as Partial<DemoSlot>)]);
  const before = binder([page('p1', [card('s1', 0, 0, 'pika')]), page('p2', [])]);
  const plan = planPutBack(items, [before]);
  assert.equal(plan.put.length, 1);
  // First press: the insert landed; the second read has the jsonb order. It is back.
  const after = binder([page('p1', [card('s1', 0, 0, 'pika')]), page('p2', [art('a1', 1, 1, { imageCrop: pgCrop } as Partial<DemoSlot>)])]);
  const v = verifyPutBack(plan.put, [after]);
  assert.equal(v.back.length, 1, 'counted back');
  assert.equal(v.missing.length, 0);
  // A later press: already back, not "still has the earlier picture".
  const again = planPutBack(items, [after]);
  assert.equal(again.already.length, 1);
  assert.equal(again.skipped.length, 0);
  // And the MIC-100 comparison does not call it changed.
  assert.deepEqual(diffBinder(clone(after), after), []);
  const screen = binder([page('p1', [card('s1', 0, 0, 'pika')]), page('p2', [art('a1', 1, 1, { imageCrop: screenCrop } as Partial<DemoSlot>)])]);
  assert.deepEqual(diffBinder(screen, after), [], 'the screen crop and the jsonb crop are the same pocket');
  // A really different crop still counts as different.
  const moved = binder([page('p1', [card('s1', 0, 0, 'pika')]), page('p2', [art('a1', 1, 1, { imageCrop: { h: 0.5, w: 1, x: 0, y: 0 } } as Partial<DemoSlot>)])]);
  assert.equal(verifyPutBack(plan.put, [moved]).back.length, 0);
});
