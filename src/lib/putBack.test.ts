/**
 * MIC-103: "Put them back". Run: `npm test`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { DemoBinder, DemoPage, DemoSlot } from '@/data/binderTypes';

import { canTryAgain, localPicture, planPutBack, putBackHeadline, restorable, RETRY_REASON, verifyPutBack } from './putBack.ts';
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
});

test('the button is offered only while another try can help', () => {
  const base: LossItem = { key: 'slot:c1', binderId: 'b1', what: 'card', kind: 'not_saved', slot: card('c1', 0, 0, 'umb'), pageId: 'p1' };
  assert.ok(canTryAgain(base));
  assert.ok(canTryAgain({ ...base, reason: RETRY_REASON }));
  assert.ok(!canTryAgain({ ...base, reason: 'that pocket now has another card' }));
  assert.ok(!canTryAgain({ ...base, reason: 'page 2 is gone' }));
});
