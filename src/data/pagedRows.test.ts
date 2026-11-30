import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fetchAllRows, PAGE_ROWS } from './pagedRows.ts';

/** A fake table of `n` rows that, like PostgREST, never answers more than 1000 at once. */
function table(n: number) {
  const calls: [number, number][] = [];
  const rows = Array.from({ length: n }, (_, i) => ({ card_id: `c${i}`, quantity: 1 + (i % 3) }));
  const page = async (from: number, to: number) => {
    calls.push([from, to]);
    return { data: rows.slice(from, Math.min(to + 1, from + PAGE_ROWS)), error: null };
  };
  return { calls, page };
}

test('a Want list past 1000 rows comes back whole, page by page', async () => {
  const t = table(2500);
  const got = await fetchAllRows(t.page);
  assert.equal(got.length, 2500);
  assert.equal(got[2499].card_id, 'c2499');
  assert.deepEqual(t.calls, [
    [0, 999],
    [1000, 1999],
    [2000, 2999],
  ]);
});

test('exactly 1000 rows asks once more and stops on the empty page', async () => {
  const t = table(1000);
  assert.equal((await fetchAllRows(t.page)).length, 1000);
  assert.equal(t.calls.length, 2);
});

test('a short list is one request', async () => {
  const t = table(3);
  assert.equal((await fetchAllRows(t.page)).length, 3);
  assert.equal(t.calls.length, 1);
});

test('a failed page fails the whole read (never a silently short list)', async () => {
  let n = 0;
  const page = async () => (n++ === 0 ? { data: Array.from({ length: PAGE_ROWS }, () => ({})), error: null } : { data: null, error: { message: 'timeout' } });
  await assert.rejects(fetchAllRows(page), /timeout/);
});
