import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  naturalSortKey, sortKeysFor,
  atLevel, COLLECT_LEVELS, COLLECT_WHAT, type CollectorCard, type CollectorResult, isPatternPrint, kindOf, levelApplies, levelCounts, seriesSet,
  sortedVariants, speciesSet, variantShort, whatOf,
} from './collectorBinders.ts';

const card = (id: string, name: string, number: string, extra: Partial<CollectorCard> = {}): CollectorCard => ({
  id, name, number, setId: 's1', releaseDate: '2008-02-01', rarity: 'Common', evolutionLine: [], ...extra,
});

// MIC-095: Turtwig the way the price data has it: a common in two prints, a holo in one,
// a WotC-era style card in 1st Edition and Unlimited, and a Poké Ball pattern print.
const variants: Record<string, string[]> = {
  a: ['Reverse Holofoil', 'Normal'],
  b: ['Holofoil'],
  c: ['Unlimited', '1st Edition'],
  p: ['Holofoil'],
};
const names: Record<string, string> = { a: 'Turtwig', b: 'Turtwig', c: 'Turtwig', p: 'Turtwig (Poke Ball Pattern)' };
const opts = { isPattern: (id: string) => isPatternPrint(names[id] ?? ''), variantsOf: (id: string) => variants[id] };
const run: CollectorResult = { pockets: [{ cardId: 'a' }, { cardId: 'p' }, { cardId: 'b' }, { cardId: 'c' }], missing: [] };

test('the two choices name every subject and both depths, each with a one-line definition', () => {
  assert.deepEqual(COLLECT_WHAT.map((w) => w.id), ['set', 'series', 'species', 'line', 'dex']);
  assert.deepEqual(COLLECT_LEVELS.map((l) => l.id), ['complete', 'master']);
  for (const x of [...COLLECT_WHAT, ...COLLECT_LEVELS]) {
    assert.ok(x.blurb.length > 10 && x.blurb.length < 140, x.id);
    assert.doesNotMatch(x.blurb, /—/);
  }
  assert.equal(levelApplies('dex'), false);
  assert.equal(levelApplies('species'), true);
});

test('old kinds map onto the two choices and back, so links and saved state keep their meaning', () => {
  assert.equal(whatOf('complete'), 'set');
  assert.equal(whatOf('master'), 'set');
  assert.equal(whatOf('species'), 'species');
  assert.equal(whatOf('line'), 'line');
  assert.equal(whatOf('dex'), 'dex');
  assert.equal(kindOf('set', 'master'), 'master');
  assert.equal(kindOf('set', 'complete'), 'complete');
  assert.equal(kindOf('species', 'master'), 'species');
});

test('complete is one pocket per card and leaves the pattern prints out', () => {
  const r = atLevel(run, 'complete', opts);
  assert.deepEqual(r.pockets.map((p) => p.cardId), ['a', 'b', 'c']);
  assert.ok(r.pockets.every((p) => !p.finish));
});

test('master gives each print its own pocket, beside its card, plain print first', () => {
  const r = atLevel(run, 'master', { ...opts, order: 'beside' });
  assert.deepEqual(r.pockets.map((p) => `${p.cardId}:${p.finish ?? ''}`), ['a:Normal', 'a:Reverse Holofoil', 'p:', 'b:', 'c:1st Edition', 'c:Unlimited']);
});

test('master with prints after keeps the numbered run whole', () => {
  const r = atLevel(run, 'master', { ...opts, order: 'after' });
  assert.deepEqual(r.pockets.map((p) => `${p.cardId}:${p.finish ?? ''}`), ['a:Normal', 'b:', 'c:1st Edition', 'a:Reverse Holofoil', 'p:', 'c:Unlimited']);
});

test('a card with no price data keeps one pocket; cameos stay beside', () => {
  const r = atLevel({ pockets: [{ cardId: 'x' }, { cardId: 'a', cameo: true }], missing: [] }, 'master', { ...opts, order: 'after' });
  assert.deepEqual(r.pockets.map((p) => `${p.cardId}:${p.finish ?? ''}:${p.cameo ? 'c' : ''}`), ['x::', 'a:Normal:c', 'a:Reverse Holofoil:c']);
});

test('the counts beside the choice match what each depth builds', () => {
  assert.deepEqual(levelCounts(run, opts), { complete: 3, master: 6 });
});

test('a Pokémon binder at master depth counts every print (the three-starter shape)', () => {
  const cards = [card('a', 'Turtwig', '103/130'), card('b', 'Turtwig', '104/130'), card('c', 'Turtwig', '1/18'), card('p', 'Turtwig (Poke Ball Pattern)', '103/130')];
  const r = speciesSet(cards, 'Turtwig');
  assert.equal(r.pockets.length, 4);
  assert.equal(atLevel(r, 'complete', opts).pockets.length, 3);
  assert.equal(atLevel(r, 'master', opts).pockets.length, 6);
});

test('prints sort in one order and read short on a pocket', () => {
  assert.deepEqual(sortedVariants(['Reverse Holofoil', 'Unlimited Holofoil', 'Normal', 'Odd']), ['Normal', 'Unlimited Holofoil', 'Reverse Holofoil', 'Odd']);
  assert.equal(variantShort('Reverse Holofoil'), 'Reverse');
  assert.equal(variantShort('1st Edition'), '1st Ed.');
  assert.equal(variantShort('Something New'), 'Something New');
  assert.ok(isPatternPrint('Pikachu (Master Ball Pattern)'));
  assert.ok(isPatternPrint('Eevee (Poké Ball Pattern)'));
  assert.ok(!isPatternPrint('Poké Ball'));
});

test('a series is each set complete, oldest set first', () => {
  const r = seriesSet([
    { releaseDate: '2009-05-01', cards: [card('y2', 'B', '2/10'), card('y1', 'A', '1/10')] },
    { releaseDate: '2008-02-01', cards: [card('x1', 'C', '1/10')] },
  ]);
  assert.deepEqual(r.pockets.map((p) => p.cardId), ['x1', 'y1', 'y2']);
});

test('a series opens in its own order: set by set, number order inside each', () => {
  assert.equal(naturalSortKey('series'), 'number');
  assert.ok(sortKeysFor('series').some((k) => k.id === 'number'));
  assert.ok(sortKeysFor('series').some((k) => k.id === 'release'));
});
