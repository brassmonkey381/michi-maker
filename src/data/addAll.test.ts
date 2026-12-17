import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addAllTitle, cardsInBinder, newBinderPages, planAddAll } from './addAll.ts';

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
