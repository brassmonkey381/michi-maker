import assert from 'node:assert/strict';
import { test } from 'node:test';

import { oneOfEachNumber } from './setChecklist.ts';

const c = (id: string, number: string, name: string) => ({ id, number, name });

test('one card per number, the plain printing over its patterns, in number order', () => {
  const out = oneOfEachNumber([
    c('3', '002/131', 'Pinsir (Master Ball Pattern)'),
    c('1', '001/131', 'Exeggcute (Poke Ball Pattern)'),
    c('2', '001/131', 'Exeggcute'),
    c('4', '002/131', 'Pinsir'),
    c('5', '010/131', 'Lone Trainer (Full Art)'),
  ]);
  assert.deepEqual(out.map((x) => x.id), ['2', '4', '5']);
});

test('a patterned card alone at its number is the card itself; numberless cards stay, last', () => {
  const out = oneOfEachNumber([c('9', '', 'Promo thing'), c('7', '003/131', 'Ball (Poke Ball Pattern)')]);
  assert.deepEqual(out.map((x) => x.id), ['7', '9']);
});
