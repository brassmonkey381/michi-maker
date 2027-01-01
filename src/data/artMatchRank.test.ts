import assert from 'node:assert/strict';
import { test } from 'node:test';

import { blendMatches, MATCH_WEIGHTS, snapPalette, type BlendInput, type Lab, type ScoredRow } from './artMatchRank.ts';

const lab = (L: number, a: number, b: number, w: number): Lab => ({ L, a, b, w });
const sum = (xs: Lab[]) => xs.reduce((s, x) => s + x.w, 0);
const near = (x: number, y: number) => Math.abs(x - y) < 1e-9;

// ─── snapPalette ───────────────────────────────────────────────────────────────────────────────

test('a Claude colour within dE 25 takes the measured shade and keeps its share (MIC-137)', () => {
  const out = snapPalette([lab(50, 10, 10, 1)], [lab(55, 20, 5, 0.6), lab(90, 0, 0, 0.4)]);
  assert.equal(out.length, 1);
  assert.deepEqual({ L: out[0].L, a: out[0].a, b: out[0].b }, { L: 55, a: 20, b: 5 });
  assert.ok(near(out[0].w, 1));
});

test('the nearest measured colour wins when two are inside dE 25', () => {
  const out = snapPalette([lab(50, 0, 0, 1)], [lab(70, 0, 0, 0.5), lab(52, 0, 0, 0.5)]);
  assert.equal(out[0].L, 52);
});

test('a Claude colour outside dE 25 stays as it is, at half share, then all renormalise', () => {
  const out = snapPalette([lab(50, 0, 0, 0.5), lab(20, 60, 40, 0.5)], [lab(52, 2, 0, 1)]);
  assert.equal(out.length, 2);
  assert.deepEqual([out[0].L, out[1].L], [52, 20]);
  assert.ok(near(out[0].w, 0.5 / 0.75));
  assert.ok(near(out[1].w, 0.25 / 0.75));
  assert.ok(near(sum(out), 1));
});

test('exactly dE 25 still snaps; just past it does not', () => {
  assert.equal(snapPalette([lab(50, 0, 0, 1)], [lab(75, 0, 0, 1)])[0].L, 75);
  assert.equal(snapPalette([lab(50, 0, 0, 1)], [lab(75.01, 0, 0, 1)])[0].L, 50);
  assert.equal(MATCH_WEIGHTS.snapDE, 25);
});

test('two Claude colours landing on one measured colour merge into one, weights added', () => {
  const out = snapPalette([lab(50, 0, 0, 0.4), lab(54, 3, 0, 0.4), lab(10, 40, -40, 0.2)], [lab(52, 1, 0, 0.7), lab(95, 0, 0, 0.3)]);
  assert.equal(out.length, 2);
  assert.equal(out[0].L, 52);
  assert.ok(near(out[0].w, 0.8 / 0.9));
  assert.ok(near(sum(out), 1));
});

test('keeps the top 3 by weight and sums to 1', () => {
  const claude = [lab(10, 0, 0, 0.1), lab(30, 0, 0, 0.4), lab(60, 0, 0, 0.3), lab(90, 0, 0, 0.2)];
  const out = snapPalette(claude, null);
  assert.deepEqual(out.map((x) => x.L), [30, 60, 90]);
  assert.ok(near(sum(out), 1));
});

test('fallbacks: no Claude colours -> measured top 3; no pixels -> Claude as is; neither -> empty', () => {
  const measured = [lab(1, 0, 0, 0.1), lab(2, 0, 0, 0.2), lab(3, 0, 0, 0.3), lab(4, 0, 0, 0.25), lab(5, 0, 0, 0.15)];
  const m = snapPalette([], measured);
  assert.deepEqual(m.map((x) => x.L), [3, 4, 2]);
  assert.ok(near(sum(m), 1));
  const claude = [lab(40, 10, 10, 0.5), lab(70, -10, 20, 0.3), lab(20, 0, -30, 0.2)];
  assert.deepEqual(snapPalette(claude, null), claude);
  assert.deepEqual(snapPalette(claude, []), claude);
  assert.deepEqual(snapPalette([], null), []);
  assert.deepEqual(snapPalette([], []), []);
});

test('zero weights still give a usable palette (equal shares)', () => {
  const out = snapPalette([lab(10, 0, 0, 0), lab(50, 0, 0, 0)], null);
  assert.deepEqual(out.map((x) => x.w), [0.5, 0.5]);
});

// ─── blendMatches ──────────────────────────────────────────────────────────────────────────────

const row = (id: string, score: number, name = id): ScoredRow => ({ id, name, score });
const col = (id: string, distance: number | null, name = id) => ({ id, name, distance });
const none: BlendInput['artKind'] = () => null;

test('t and s are relative to the best row; c = 1 - d / 60, floored at 0', () => {
  const out = blendMatches({
    theme: [row('a', 10), row('b', 5)],
    style: [row('a', 2), row('c', 4)],
    colour: [col('a', 0), col('b', 30), col('c', 120)],
    artKind: none,
  });
  const by = new Map(out.map((x) => [x.id, x]));
  assert.ok(near(by.get('a')!.t, 1));
  assert.ok(near(by.get('b')!.t, 0.5));
  assert.ok(near(by.get('a')!.s, 0.5));
  assert.ok(near(by.get('c')!.s, 1));
  assert.ok(near(by.get('a')!.c, 1));
  assert.ok(near(by.get('b')!.c, 0.5));
  assert.equal(by.get('c')!.c, 0);
  // a: 0.45 + 0.10 + 0.35 = 0.90, all three agree: +0.10 +0.05.
  assert.ok(near(by.get('a')!.score, 0.9 + 0.15));
  // b: 0.225 + 0 + 0.175; only t agrees.
  assert.ok(near(by.get('b')!.score, 0.4));
  assert.equal(MATCH_WEIGHTS.colourScale, 60);
});

test('tiers: any theme or style card sorts above every colour-only card', () => {
  const out = blendMatches({
    theme: [row('weak-theme', 0.01), row('top', 100)],
    style: [],
    colour: [col('perfect-colour', 0), col('weak-theme', 59), col('top', 59)],
    artKind: (id) => (id === 'perfect-colour' ? 'sir' : null),
  });
  assert.deepEqual(out.map((x) => x.id), ['top', 'weak-theme', 'perfect-colour']);
  const colourOnly = out.find((x) => x.id === 'perfect-colour')!;
  assert.ok(colourOnly.score > out[1].score, 'the colour card scores higher but still sits below the tier');
});

test('agreement: +0.10 for two strong signals, +0.05 more for three', () => {
  const two = blendMatches({ theme: [row('x', 1)], style: [], colour: [col('x', 0)], artKind: none })[0];
  assert.ok(near(two.score, 0.45 + 0.35 + MATCH_WEIGHTS.agree2));
  const three = blendMatches({ theme: [row('x', 1)], style: [row('x', 1)], colour: [col('x', 0)], artKind: none })[0];
  assert.ok(near(three.score, 1 + MATCH_WEIGHTS.agree2 + MATCH_WEIGHTS.agree3));
  // Thresholds are strict: t = 0.3 and c = 0.6 do not count.
  const edge = blendMatches({ theme: [row('top', 10), row('x', 3)], style: [], colour: [col('x', 24), col('top', 1000)], artKind: none });
  const x = edge.find((r) => r.id === 'x')!;
  assert.ok(near(x.score, 0.45 * 0.3 + 0.35 * 0.6));
});

test('art bonus: x1.12 for special illustration and illustration rares, x1.06 for named full art', () => {
  const kinds: Record<string, 'sir' | 'ir' | 'nfa' | null> = { s: 'sir', i: 'ir', n: 'nfa', p: null };
  const out = blendMatches({ theme: ['s', 'i', 'n', 'p'].map((id) => row(id, 1)), style: [], colour: [], artKind: (id) => kinds[id] });
  const by = new Map(out.map((x) => [x.id, x.score]));
  const base = by.get('p')!;
  assert.ok(near(by.get('s')!, base * 1.12));
  assert.ok(near(by.get('i')!, base * 1.12));
  assert.ok(near(by.get('n')!, base * 1.06));
  assert.deepEqual(out.map((x) => x.id), ['s', 'i', 'n', 'p']);
});

test('a card the colour index does not hold gets the median c', () => {
  const out = blendMatches({
    theme: [row('held', 1), row('unheld', 1), row('absent', 1)],
    style: [],
    colour: [col('held', 6), col('unheld', null), col('c1', 30), col('c2', 54), col('inf', Number.POSITIVE_INFINITY)],
    artKind: none,
  });
  const by = new Map(out.map((x) => [x.id, x.c]));
  // Known c values: 0.9, 0.5, 0.1 -> median 0.5. null and Infinity count as not held.
  assert.ok(near(by.get('held')!, 0.9));
  assert.ok(near(by.get('unheld')!, 0.5));
  assert.ok(near(by.get('absent')!, 0.5));
  assert.ok(near(by.get('inf')!, 0.5));
});

test('median of an even count is the mean of the middle two', () => {
  const out = blendMatches({ theme: [row('x', 1)], style: [], colour: [col('a', 0), col('b', 30), col('c', 42), col('d', 60)], artKind: none });
  // c values 1, 0.5, 0.3, 0 -> median 0.4.
  assert.ok(near(out.find((r) => r.id === 'x')!.c, 0.4));
});

test('spread: at most 2 printings of one name in the first 24; the rest wait, in score order', () => {
  const theme: ScoredRow[] = [];
  for (let i = 0; i < 6; i++) theme.push(row(`pika-${i}`, 100 - i, 'Pikachu'));
  for (let i = 0; i < 30; i++) theme.push(row(`other-${i}`, 50 - i, `Mon ${i}`));
  const out = blendMatches({ theme, style: [], colour: [], artKind: none });
  const first = out.slice(0, 24);
  assert.equal(first.filter((x) => x.id.startsWith('pika')).length, 2);
  assert.deepEqual(first.slice(0, 2).map((x) => x.id), ['pika-0', 'pika-1']);
  const rest = out.slice(24).map((x) => x.id);
  // Held-back Pikachus rejoin above the lower-scored others, in their own order.
  assert.deepEqual(rest.slice(0, 4), ['pika-2', 'pika-3', 'pika-4', 'pika-5']);
  assert.equal(out.length, 36);
});

test('spread is by name, case and spaces ignored; nameless rows are never grouped', () => {
  const theme = [row('a', 9, 'Eevee'), row('b', 8, ' eevee '), row('c', 7, 'EEVEE'), row('d', 6, ''), row('e', 5, ''), row('f', 4, '')];
  const out = blendMatches({ theme, style: [], colour: [], artKind: none });
  assert.deepEqual(out.map((x) => x.id), ['a', 'b', 'd', 'e', 'f', 'c']);
});

test('spread keeps the tiers: held-back theme cards stay above colour-only cards', () => {
  const theme = [row('m1', 3, 'Mew'), row('m2', 2, 'Mew'), row('m3', 1, 'Mew')];
  const out = blendMatches({ theme, style: [], colour: [col('z', 0, 'Zubat')], artKind: none });
  assert.deepEqual(out.map((x) => x.id), ['m1', 'm2', 'm3', 'z']);
});

test('empty lists: no theme, no style, no colour, and all empty', () => {
  const colourOnly = blendMatches({ theme: [], style: [], colour: [col('a', 30), col('b', 0)], artKind: none });
  assert.deepEqual(colourOnly.map((x) => x.id), ['b', 'a']);
  assert.ok(colourOnly.every((x) => x.t === 0 && x.s === 0));

  const styleOnly = blendMatches({ theme: [], style: [row('s', 2), row('r', 4)], colour: [], artKind: none });
  assert.deepEqual(styleOnly.map((x) => x.id), ['r', 's']);
  // No colour list at all: every c is 0 (median of nothing).
  assert.ok(styleOnly.every((x) => x.c === 0));

  const themeNoStyle = blendMatches({ theme: [row('t', 1)], style: [], colour: [col('t', 0)], artKind: none });
  assert.equal(themeNoStyle[0].s, 0);

  assert.deepEqual(blendMatches({ theme: [], style: [], colour: [], artKind: none }), []);
});

test('zero or junk scores do not divide by zero and do not count as a theme match', () => {
  const out = blendMatches({ theme: [row('a', 0), row('b', Number.NaN)], style: [row('c', -3)], colour: [col('d', 0)], artKind: none });
  assert.ok(out.every((x) => Number.isFinite(x.score) && x.t === 0 && x.s === 0));
  assert.equal(out.length, 4);
});

test('a card in several lists is one row; the first name seen is kept, a later one fills a blank', () => {
  const out = blendMatches({
    theme: [row('a', 1, ''), row('a', 2, '')],
    style: [row('a', 1, 'Ditto')],
    colour: [col('a', 0, 'Other')],
    artKind: none,
  });
  assert.equal(out.length, 1);
  assert.ok(near(out[0].t, 1));
});

test('limit: 120 by default, or the one asked for', () => {
  const colour = Array.from({ length: 300 }, (_, i) => col(`c${i}`, i / 10, `Mon ${i}`));
  assert.equal(blendMatches({ theme: [], style: [], colour, artKind: none }).length, 120);
  assert.equal(blendMatches({ theme: [], style: [], colour, artKind: none, limit: 7 }).length, 7);
});
