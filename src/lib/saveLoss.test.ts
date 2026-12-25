/**
 * MIC-100: which pockets a failed save left behind. Run: `npm test`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { DemoBinder, DemoPage, DemoSlot } from '@/data/binderTypes';

import { diffBinder, guessFromFailures, lossCounts, summarize, whereText, type LossItem } from './saveLoss.ts';

const card = (id: string, row: number, col: number, cardId: string, extra: Partial<DemoSlot> = {}): DemoSlot =>
  ({ id, row, col, rowSpan: 1, colSpan: 1, type: 'card', cardId, ...extra }) as DemoSlot;
const art = (id: string, row: number, col: number, extra: Partial<DemoSlot> = {}): DemoSlot =>
  ({ id, row, col, rowSpan: 1, colSpan: 1, type: 'artwork', imageUrl: 'https://x/a.png', ...extra }) as DemoSlot;
const page = (id: string, slots: DemoSlot[], extra: Partial<DemoPage> = {}): DemoPage => ({ id, rows: 3, cols: 3, slots, ...extra }) as DemoPage;
const binder = (pages: DemoPage[], extra: Partial<DemoBinder> = {}): DemoBinder =>
  ({ id: 'b1', title: 'B', layoutStyle: 'free', isExample: false, pages, ...extra }) as DemoBinder;
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const NAMES: Record<string, string> = { umb: 'Umbreon VMAX', pika: 'Pikachu', char: 'Charizard', eev: 'Eevee', mew: 'Mew' };
const nameOf = (id: string) => NAMES[id];

const base = () => binder([page('p1', [card('s1', 0, 0, 'pika')]), page('p2', []), page('p3', [card('s9', 2, 2, 'mew')])]);

test('a single card that did not save is named with its page and row', () => {
  const server = base();
  const screen = clone(server);
  screen.pages[2].slots.push(card('s2', 0, 0, 'umb'));
  const items = diffBinder(screen, server);
  assert.equal(items.length, 1);
  assert.deepEqual([items[0].kind, items[0].what, items[0].cardId], ['not_saved', 'card', 'umb']);
  const s = summarize(items, 'server', nameOf);
  assert.equal(s.headline, "1 pocket didn't save");
  assert.equal(s.names, 'Umbreon VMAX (page 3, row 1)');
});

test('an art pocket, and a spanning one with its rows', () => {
  const server = base();
  const screen = clone(server);
  screen.pages[2].slots.push(card('s2', 0, 0, 'umb'), art('a1', 1, 0), art('a2', 0, 1, { rowSpan: 2, colSpan: 2 }));
  const items = diffBinder(screen, server);
  const s = summarize(items, 'server', nameOf);
  assert.equal(s.headline, "3 pockets didn't save");
  assert.equal(s.names, 'Umbreon VMAX (page 3, row 1), an art pocket (page 3, rows 1-2) and an art pocket (page 3, row 2)');
  assert.deepEqual(lossCounts(items), { cards: 1, art: 2, other: 0 });
  assert.equal(whereText(items.find((i) => i.key === 'slot:a2')!.where, true), 'page 3, rows 1-2, pocket 2');
});

test('two names in the same row each get their pocket', () => {
  const server = base();
  const screen = clone(server);
  screen.pages[2].slots.push(card('s2', 0, 0, 'umb'), card('s3', 0, 1, 'pika'));
  const s = summarize(diffBinder(screen, server), 'server', nameOf);
  assert.equal(s.names, 'Umbreon VMAX (page 3, row 1, pocket 1) and Pikachu (page 3, row 1, pocket 2)');
});

test('a reply lost after a save that worked: the server has it, nothing is claimed', () => {
  const screen = base();
  screen.pages[1].slots.push(card('s2', 0, 0, 'umb'));
  const server = clone(screen);
  assert.deepEqual(diffBinder(screen, server), []);
});

test('a delete-then-insert that minted a new id for the same card in the same place is no loss', () => {
  const screen = base();
  const server = clone(screen);
  server.pages[0].slots[0].id = 's1-new';
  assert.deepEqual(diffBinder(screen, server), []);
});

test('a move that half finished: the card is still saved in its old place', () => {
  const server = base();
  const screen = clone(server);
  screen.pages[0].slots[0].row = 2; // moved on screen, the update never landed
  const [it] = diffBinder(screen, server);
  assert.equal(it.kind, 'moved');
  const s = summarize([it], 'server', nameOf);
  assert.match(s.lines[0], /^Pikachu: moved to page 1, row 3, pocket 1, still saved at page 1, row 1, pocket 1$/);
});

test('a swap that half finished names only the pocket that did not land', () => {
  const server = binder([page('p1', [card('a', 0, 0, 'pika'), card('b', 0, 1, 'char')])]);
  const screen = binder([page('p1', [card('a', 0, 1, 'pika'), card('b', 0, 0, 'char')])]);
  const half = binder([page('p1', [card('a', 0, 1, 'pika'), card('b', 0, 1, 'char')])]); // A landed, B did not
  assert.equal(diffBinder(screen, server).length, 2, 'nothing landed: both');
  const items = diffBinder(screen, half);
  assert.equal(items.length, 1);
  assert.equal(items[0].cardId, 'char');
  assert.equal(items[0].kind, 'moved');
});

test('a deleted card still on the server is named as still saved', () => {
  const server = base();
  const screen = clone(server);
  screen.pages[2].slots = [];
  const items = diffBinder(screen, server);
  assert.deepEqual([items[0].kind, items[0].cardId], ['still_saved', 'mew']);
  assert.equal(summarize(items, 'server', nameOf).lines[0], 'Mew: removed here, still saved at page 3, row 3, pocket 3');
});

test('a card swapped for another in the same pocket is a change', () => {
  const server = base();
  const screen = clone(server);
  screen.pages[0].slots[0].cardId = 'eev';
  const items = diffBinder(screen, server);
  assert.deepEqual([items[0].kind, items[0].cardId], ['changed', 'eev']);
});

test('pages, page order, page style and cover are named for what they are', () => {
  const server = base();
  const screen = clone(server);
  screen.pages = [screen.pages[1], screen.pages[0], screen.pages[2]];
  screen.pages.push(page('p4', [card('n1', 0, 0, 'eev')]));
  screen.pages[2].backgroundColor = '#112233';
  screen.cover = { model: 'x' } as unknown as DemoBinder['cover'];
  const items = diffBinder(screen, server);
  const labels = summarize(items, 'server', nameOf).lines;
  assert.ok(labels.includes('a new page with 1 pocket (page 4): not saved'), labels.join(' | '));
  assert.ok(labels.includes('page order: change not saved'));
  assert.ok(labels.includes('page style (page 3): change not saved'));
  assert.ok(labels.includes('the cover: change not saved'));
  assert.equal(summarize(items, 'server', nameOf).headline, "4 changes didn't save");
  // null on the server and absent on screen are the same.
  const s2 = clone(server);
  (s2.pages[0] as unknown as Record<string, unknown>).sleeve = null;
  assert.deepEqual(diffBinder(base(), s2), []);
});

test('a binder the server never got', () => {
  const screen = base();
  const items = diffBinder(screen, null);
  assert.equal(summarize(items, 'server', nameOf).lines[0], 'the whole binder with 2 pockets: not saved');
});

test('many at once: three names, then "and N more", and the full list', () => {
  const server = binder([page('p1', [])]);
  const screen = clone(server);
  ['pika', 'char', 'eev', 'mew', 'umb'].forEach((c, i) => screen.pages[0].slots.push(card(`s${i}`, Math.floor(i / 3), i % 3, c)));
  const s = summarize(diffBinder(screen, server), 'server', nameOf);
  assert.equal(s.names, 'Pikachu (page 1, row 1, pocket 1), Charizard (page 1, row 1, pocket 2), Eevee (page 1, row 1, pocket 3) and 2 more');
  assert.equal(s.more, 2);
  assert.equal(s.lines.length, 5);
});

test('tray cards are compared too', () => {
  const server = base();
  const screen = clone(server);
  screen.tray = [card('t1', 0, 0, 'umb')];
  assert.equal(summarize(diffBinder(screen, server), 'server', nameOf).names, 'Umbreon VMAX (tray)');
  assert.deepEqual(diffBinder(screen, server, false), [], 'no tray in the read: not compared');
});

test('offline: the failed writes are listed as "may not have saved", several at once, located on screen', () => {
  const screen = base();
  screen.pages[2].slots.push(card('s2', 0, 0, 'umb'), art('a1', 1, 0));
  const failures = [
    { edit: 'upsertSlot', args: ['p3', screen.pages[2].slots[1]] },
    { edit: 'upsertSlot', args: ['p3', screen.pages[2].slots[2]] },
    { edit: 'upsertSlot', args: ['p3', screen.pages[2].slots[1]] }, // the same pocket twice: once
    { edit: 'deleteSlot', args: ['gone'] },
    { edit: 'reorderPages', args: ['b1', ['p2', 'p1', 'p3']] },
  ];
  const items: LossItem[] = guessFromFailures(failures, [screen]);
  assert.equal(items.length, 4);
  assert.ok(items.every((i) => i.kind === 'maybe'));
  const s = summarize(items, 'guess', nameOf);
  assert.equal(s.headline, '4 changes may not have saved');
  assert.equal(s.names, 'Umbreon VMAX (page 3, row 1), an art pocket (page 3, row 2), a removed card and 1 more');
  assert.ok(s.lines.includes('a removed card: removal may not have saved'));
});

test('the guess covers moves and swaps by where they are now', () => {
  const screen = binder([page('p1', [card('a', 0, 1, 'pika'), card('b', 0, 0, 'char')])]);
  const items = guessFromFailures([{ edit: 'swapSlotCells', args: ['p1', screen.pages[0].slots[0], 'p1', screen.pages[0].slots[1]] }], [screen]);
  assert.deepEqual(items.map((i) => i.cardId).sort(), ['char', 'pika']);
  const moved = guessFromFailures([{ edit: 'reseatSlots', args: [[{ slotId: 'a', pageId: 'p1', row: 0, col: 1 }]] }], [screen]);
  assert.equal(moved[0].cardId, 'pika', 'named from the screen, not from the move');
});
