import assert from 'node:assert/strict';
import { test } from 'node:test';

import { publicPageNumbers, scorePage, sumLine } from './colourLab.ts';

const o = { bar: 0.25, minCards: 3, floor: 6, nearFraction: 0.7 };
const shares = new Map([
  ['a', 0.9],
  ['b', 0.6],
  ['c', 0.3],
]);

test('a page counts at the bar, averaged over its filled pockets (MIC-080)', () => {
  const p = scorePage({ id: 'p', pageNo: 2, held: false, cardIds: ['a', 'b', 'c', 'y', 'z', 'q', 'r', 's', 't'] }, shares, o);
  assert.equal(p.filled, 9);
  assert.equal(p.inColour, 3);
  assert.equal(p.divisor, 9);
  assert.ok(Math.abs(p.share - 1.8 / 9) < 1e-9);
  assert.equal(p.verdict, 'near'); // 0.20: under the bar, over 0.7 x 0.25
  assert.equal(sumLine(p), '1.80 ÷ 9 pockets = 0.20');
});

test('the floor keeps a three-card page from counting on one card', () => {
  const p = scorePage({ id: 'p', pageNo: 1, held: false, cardIds: ['a', 'x', 'y'] }, shares, o);
  assert.equal(p.divisor, 6);
  assert.equal(p.verdict, 'below'); // 0.9 / 6 = 0.15
  const q = scorePage({ id: 'q', pageNo: 1, held: false, cardIds: ['a', 'b', 'c'] }, shares, o);
  assert.equal(q.verdict, 'counts'); // 1.8 / 6 = 0.3
});

test('too few cards, and held pages, never count', () => {
  const few = scorePage({ id: 'p', pageNo: 1, held: false, cardIds: ['a', 'b'] }, shares, { ...o, floor: 1 });
  assert.equal(few.verdict, 'few');
  const held = scorePage({ id: 'p', pageNo: 1, held: true, cardIds: ['a', 'b', 'c'] }, shares, o);
  assert.equal(held.verdict, 'held');
});

test('page numbers skip private pages', () => {
  const n = publicPageNumbers([{ id: '1' }, { id: '2', isPublic: false }, { id: '3', isPublic: true }]);
  assert.deepEqual([...n.entries()], [['1', 1], ['3', 2]]);
});
