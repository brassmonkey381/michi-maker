import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addAllButtonLabel, addAllDetail, addAllResult, addAllTitle, backOfBinder, cardsInBinder, newBinderPages, planAddAll } from './addAll.ts';

test('MIC-091: add all keeps the order, each card once, and skips what the binder holds', () => {
  const held = cardsInBinder([
    { id: 'p', rows: 3, cols: 3, slots: [{ id: 's', row: 0, col: 0, rowSpan: 1, colSpan: 1, type: 'card', cardId: 'b' }, { id: 't', row: 0, col: 1, rowSpan: 1, colSpan: 1, type: 'artwork' }] },
  ]);
  assert.deepEqual([...held], ['b']);
  assert.deepEqual(planAddAll(['a', 'b', 'a', 'c'], held), { add: ['a', 'c'], skipped: 1 });
  assert.deepEqual(planAddAll(['a', 'b']), { add: ['a', 'b'], skipped: 0 });
});

test('MIC-091: a new binder from add all is named for the search', () => {
  assert.equal(addAllTitle('chimchar'), 'Chimchar');
  assert.equal(addAllTitle('  artist:arita  '), 'artist:arita');
  assert.equal(addAllTitle('', 'Diamond & Pearl'), 'Diamond & Pearl');
  assert.equal(addAllTitle(''), 'New binder');
  assert.equal(addAllTitle('x'.repeat(80)).length, 60);
  assert.equal(newBinderPages(0), 0);
  assert.equal(newBinderPages(10), 2);
});

test('MIC-091: the editor adds at the back, from the first empty page, up to the plan', () => {
  const page = (id: string, full: boolean) => ({ id, rows: 3, cols: 3, slots: full ? [{ id: `s${id}`, row: 0, col: 0, rowSpan: 1, colSpan: 1, type: 'card' as const, cardId: id }] : [] });
  assert.deepEqual(backOfBinder([page('a', true), page('b', true)], 5), { startPage: 2, room: 27 });
  assert.deepEqual(backOfBinder([page('a', true), page('b', false)], 5), { startPage: 1, room: 36 });
  assert.deepEqual(backOfBinder([page('a', true), page('b', false), page('c', false)], 5), { startPage: 1, room: 27 });
  assert.deepEqual(backOfBinder([page('a', true)], 1), { startPage: 1, room: 0 });
  assert.equal(backOfBinder([page('a', true)], Infinity).room, Infinity);
});

test('MIC-091: a destination says what fits, what is left out and what it holds', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`);
  assert.equal(addAllDetail({ add: ids(18), skipped: 3 }, 24, 'a hand holds 24'), 'Adds 18 · 3 already in it');
  assert.equal(addAllDetail({ add: ids(57), skipped: 0 }, 24, 'a hand holds 24'), 'Adds the first 24 · 33 left out (a hand holds 24)');
  assert.equal(addAllDetail({ add: [], skipped: 21 }, 24, 'a hand holds 24'), 'All 21 are already in it');
  assert.equal(addAllResult(24, 'your hand', 33, 'a hand holds 24', 2), "24 cards added to your hand; 33 didn't fit (a hand holds 24); 2 already in it");
  assert.equal(addAllResult(1, 'this binder', 0, '', 0), '1 card added to this binder');
});

test('MIC-091: the button says how many, to binder', () => {
  assert.equal(addAllButtonLabel(21, 21), 'Add all 21 to binder');
  assert.equal(addAllButtonLabel(1000, 4321), 'Add first 1,000 to binder');
  assert.equal(addAllButtonLabel(21, 21, true), 'Add all 21');
  assert.equal(addAllButtonLabel(1000, 4321, true), 'Add first 1,000');
});
