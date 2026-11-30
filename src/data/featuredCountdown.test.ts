/** The admin countdown on Featured binders: when each would leave the shelf with no new likes. Run: `npm test`. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { FEATURED_WINDOW_MS as W, featuredDropTimes, formatLeft } from './featuredCountdown.ts';

const H = 60 * 60 * 1000;
const now = 10 * W;

test('with room on the shelf, a binder stays until its newest like ages out', () => {
  const likes = new Map([
    ['a', [now - 70 * H, now - 10 * H]],
    ['b', [now - 1 * H]],
  ]);
  const d = featuredDropTimes(likes, now, 12);
  assert.equal(d.get('a'), now - 10 * H + W + 1);
  assert.equal(d.get('b'), now - 1 * H + W + 1);
});

test('a full shelf drops a binder when one below passes it, before its likes run out', () => {
  // limit 1: a and b tie at 2 likes and a wins on id; a's first like ages out first, so b passes it.
  const likes = new Map([
    ['a', [now - 71 * H, now - 2 * H]],
    ['b', [now - 30 * H, now - 29 * H]],
  ]);
  const d = featuredDropTimes(likes, now, 1);
  assert.equal(d.get('a'), now - 71 * H + W + 1);
  assert.equal(d.has('b'), false, 'b is not on the shelf now, so it has no countdown');
});

test('tie broken by id: the higher id loses its place first', () => {
  const likes = new Map([
    ['b', [now - 71 * H, now - 1 * H]],
    ['a', [now - 5 * H]],
  ]);
  // limit 1: now b has 2, a has 1, so b is featured. At now-71h+W, b drops to 1 and ties a; a wins the tie.
  const d = featuredDropTimes(likes, now, 1);
  assert.equal(d.get('b'), now - 71 * H + W + 1);
});

test('formatLeft reads days, hours and minutes', () => {
  assert.equal(formatLeft(2 * 24 * H + 4 * H + 5 * 60_000), '2d 4h');
  assert.equal(formatLeft(5 * H + 12 * 60_000), '5h 12m');
  assert.equal(formatLeft(9 * 60_000), '9m');
  assert.equal(formatLeft(30_000), 'under a minute');
});
