/**
 * MIC-022: theme scoring over the free cards, a few at a time, never past the deadline. Run: `npm test`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { StoryTheme } from '@/data/storyThemes';

import { POOL_CHUNK, scoreThemeOutcome, scoreThemesBounded, type ScoreApi } from './themeScoresCore.ts';

const theme = (id: string): StoryTheme => ({ id, want: [`scene:${id}`] }) as unknown as StoryTheme;
const THEMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(theme);
const sleep = (ms: number) => new Promise((z) => setTimeout(z, ms));

/** A pretend score function: answers per theme (the first want tag), records every body it was sent. */
function server(answer: (want: string, body: Record<string, unknown>, signal?: AbortSignal) => Promise<Response | 'throw'>) {
  const bodies: Record<string, unknown>[] = [];
  let inFlight = 0, maxInFlight = 0;
  const f = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    bodies.push(body);
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      const r = await answer((body.p_want as string[])[0], body, init.signal ?? undefined);
      if (r === 'throw') throw new TypeError('Failed to fetch');
      return r;
    } finally { inFlight--; }
  }) as unknown as typeof fetch;
  const api: ScoreApi = { url: 'https://x/rest/v1', key: 'k', fetch: f };
  return { api, bodies, max: () => maxInFlight };
}
const rows = (want: string, ids: string[]) => new Response(JSON.stringify(ids.map((id, i) => ({ id, score: 1 - i / 100, qualifies: true, hits: [want] }))), { status: 200 });

test('the free cards are sent as the pool', async () => {
  const s = server(async (w) => rows(w, ['1']));
  const r = await scoreThemeOutcome(theme('a'), { pool: new Set(['1', '2', '3']) }, s.api);
  assert.equal(r.ok, true);
  assert.deepEqual(s.bodies[0].p_pool, ['1', '2', '3']);
});

test('an empty pool scores nothing and makes no call (it used to ask for the whole catalog)', async () => {
  const s = server(async (w) => rows(w, ['1']));
  const r = await scoreThemeOutcome(theme('a'), { pool: new Set() }, s.api);
  assert.deepEqual(r, { scores: [], ok: true });
  assert.equal(s.bodies.length, 0);
  const whole = await scoreThemeOutcome(theme('a'), { pool: null }, s.api);
  assert.equal(whole.scores.length, 1);
  assert.equal('p_pool' in s.bodies[0], false, 'no pool: the whole catalog, as before');
});

test('results stay aligned to the themes when some calls fail, at 5 at a time', async () => {
  const s = server(async (w) => {
    await sleep(w === 'scene:a' ? 40 : 5); // the first one slowest: answers land out of order
    if (w === 'scene:c') return new Response('{"code":"57014"}', { status: 500 });
    if (w === 'scene:f') return 'throw';
    return rows(w, [w]);
  });
  const progress: number[] = [];
  const r = await scoreThemesBounded(THEMES, { pool: new Set(['x']), concurrency: 5, onProgress: (d) => progress.push(d) }, s.api);
  assert.ok(s.max() <= 5 && s.max() >= 2, `in flight at most 5 (${s.max()})`);
  assert.equal(r.failed, 2);
  assert.equal(r.timedOut, 0);
  THEMES.forEach((t, i) => {
    const want = (t.want as string[])[0];
    if (want === 'scene:c' || want === 'scene:f') assert.deepEqual(r.lists[i], []);
    else assert.equal(r.lists[i][0].card.id, want, `theme ${i} holds its own answer`);
  });
  assert.deepEqual(progress, [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('a slow call is given up after its own limit', async () => {
  const s = server((w, _b, signal) => new Promise((z, no) => {
    if (w !== 'scene:b') return z(rows(w, [w]));
    signal?.addEventListener('abort', () => no(new Error('aborted')));
  }) as Promise<Response>);
  const t = Date.now();
  const r = await scoreThemesBounded(THEMES.slice(0, 3), { pool: new Set(['x']), concurrency: 5, timeoutMs: 80 }, s.api);
  assert.ok(Date.now() - t < 1000);
  assert.equal(r.failed, 1);
  assert.deepEqual(r.lists[1], []);
  assert.equal(r.lists[2][0].card.id, 'scene:c');
});

test('the overall deadline answers with what is back, and nothing changes afterwards', async () => {
  const s = server((w) => sleep(w === 'scene:a' || w === 'scene:b' ? 20 : 400).then(() => rows(w, [w])));
  const t = Date.now();
  const r = await scoreThemesBounded(THEMES, { pool: new Set(['x']), concurrency: 5, deadlineMs: 150 }, s.api);
  assert.ok(Date.now() - t < 350, 'answered at the deadline');
  assert.equal(r.lists[0][0].card.id, 'scene:a');
  assert.equal(r.lists[1][0].card.id, 'scene:b');
  assert.equal(r.timedOut, 6);
  const snapshot = JSON.stringify(r.lists);
  await sleep(500);
  assert.equal(JSON.stringify(r.lists), snapshot, 'a late answer does not change the result');
});

test('a large pool is split, and the merged answer keeps rank and limit', async () => {
  const ids = Array.from({ length: POOL_CHUNK * 2 + 10 }, (_, i) => String(100000 + i));
  const s = server(async (w, body) => {
    const pool = body.p_pool as string[];
    // score by id so the best are spread across the parts
    const scored = pool.map((id) => ({ id, score: (Number(id) % 97) / 97, qualifies: Number(id) % 3 !== 0, hits: [w] }));
    scored.sort((a, b) => Number(b.qualifies) - Number(a.qualifies) || b.score - a.score || (a.id < b.id ? -1 : 1));
    return new Response(JSON.stringify(scored.slice(0, body.p_limit as number)), { status: 200 });
  });
  const r = await scoreThemeOutcome(theme('a'), { pool: new Set(ids), limit: 50 }, s.api);
  assert.equal(s.bodies.length, 3);
  assert.ok(s.bodies.every((b) => (b.p_pool as string[]).length <= POOL_CHUNK));
  const one = await scoreThemeOutcome(theme('a'), { pool: new Set(ids), limit: 50 }, { ...s.api, fetch: (async (_u: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const scored = (body.p_pool as string[]).map((id) => ({ id, score: (Number(id) % 97) / 97, qualifies: Number(id) % 3 !== 0, hits: ['scene:a'] }));
    scored.sort((a, b) => Number(b.qualifies) - Number(a.qualifies) || b.score - a.score || (a.id < b.id ? -1 : 1));
    return new Response(JSON.stringify(scored.slice(0, 50)), { status: 200 });
  }) as unknown as typeof fetch });
  assert.equal(r.scores.length, 50);
  // The unsplit answer, computed over the whole pool in one go, is the same list.
  const whole = ids.map((id) => ({ id, score: (Number(id) % 97) / 97, qualifies: Number(id) % 3 !== 0 }))
    .sort((a, b) => Number(b.qualifies) - Number(a.qualifies) || b.score - a.score || (a.id < b.id ? -1 : 1)).slice(0, 50).map((x) => x.id);
  assert.deepEqual(r.scores.map((x) => x.card.id), whole);
  assert.ok(one.scores.length > 0);
});

test('one failed part fails the theme rather than returning half a list', async () => {
  const ids = Array.from({ length: POOL_CHUNK + 5 }, (_, i) => String(i));
  let n = 0;
  const s = server(async (w) => (n++ === 1 ? new Response('{}', { status: 500 }) : rows(w, ['1'])));
  const r = await scoreThemeOutcome(theme('a'), { pool: new Set(ids) }, s.api);
  assert.deepEqual(r, { scores: [], ok: false });
});
