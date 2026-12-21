import assert from 'node:assert/strict';
import { test } from 'node:test';

import { type CollectorCard, evolutionLineSet, speciesAllOf, speciesCounts, speciesOf, groupPageSlices, joinGroups, speciesSet, subjectGroups, subjectsTitle, withCameos } from './collectorBinders.ts';

const card = (id: string, name: string, extra: Partial<CollectorCard> = {}): CollectorCard => ({
  id, name, number: '1/100', setId: 'dp1', releaseDate: '2007-05-23', rarity: 'Common', evolutionLine: [], ...extra,
});

const chim = ['chimchar', 'monferno', 'infernape'];
const turt = ['turtwig', 'grotle', 'torterra'];
const cards = [
  card('c1', 'Chimchar', { evolutionLine: chim }),
  card('c2', 'Chimchar', { evolutionLine: chim, releaseDate: '2009-01-01' }),
  card('m1', 'Monferno', { evolutionLine: chim }),
  card('t1', 'Turtwig', { evolutionLine: turt }),
  card('g1', 'Grotle', { evolutionLine: turt }),
  card('p1', 'Piplup'),
  card('x1', 'Eevee'),
];

test('MIC-091: one subject is exactly the single build', () => {
  const one = subjectGroups(['Chimchar'], (s) => speciesSet(cards, s));
  assert.deepEqual(joinGroups(one), speciesSet(cards, 'Chimchar'));
});

test('MIC-091: several Pokémon in subject order, each group its own', () => {
  const g = subjectGroups(['Chimchar', 'Turtwig', 'Piplup'], (s) => speciesSet(cards, s));
  assert.deepEqual(g.map((x) => x.result.pockets.map((p) => p.cardId)), [['c1', 'c2'], ['t1'], ['p1']]);
  assert.equal(joinGroups(g).pockets.length, 4);
});

test('MIC-091: lines that overlap keep a card once, with the first subject', () => {
  const g = subjectGroups(['Chimchar', 'Monferno', 'Turtwig'], (s) => evolutionLineSet(cards, s));
  assert.deepEqual(g.map((x) => x.result.pockets.length), [3, 0, 2]);
  const ids = joinGroups(g).pockets.map((p) => p.cardId);
  assert.equal(new Set(ids).size, ids.length);
});

test('MIC-091: a reverse holo is its own pocket; cameos ride their subject', () => {
  const g = subjectGroups(['Chimchar', 'Piplup'], (s) =>
    s === 'Chimchar'
      ? { pockets: [{ cardId: 'c1' }, { cardId: 'c1', finish: 'Reverse Holofoil' as const }], missing: [] }
      : withCameos(speciesSet(cards, s), [card('x1', 'Eevee'), card('c1', 'Chimchar')]));
  assert.deepEqual(g[0].result.pockets.length, 2);
  // c1 is already with Chimchar, so Piplup's cameo copy of it is skipped.
  assert.deepEqual(g[1].result.pockets.map((p) => p.cardId), ['p1', 'x1']);
});

test('MIC-091: titles read as a list', () => {
  assert.equal(subjectsTitle([]), '');
  assert.equal(subjectsTitle(['Chimchar']), 'Chimchar');
  assert.equal(subjectsTitle(['Chimchar', 'Turtwig']), 'Chimchar & Turtwig');
  assert.equal(subjectsTitle(['Chimchar', 'Turtwig', 'Piplup']), 'Chimchar, Turtwig & Piplup');
});

test('MIC-091: each group starts a new page', () => {
  assert.deepEqual(groupPageSlices(20, 9), [[0, 9], [9, 18], [18, 20]]);
  assert.deepEqual(groupPageSlices(20, 9, [10, 0, 4, 6]), [[0, 9], [9, 10], [10, 14], [14, 20]]);
  assert.deepEqual(groupPageSlices(0, 9, []), []);
});

test('MIC-091: a tag team belongs to every Pokémon it names', () => {
  assert.deepEqual(speciesAllOf('Blastoise & Piplup GX'), ['Blastoise', 'Piplup']);
  assert.deepEqual(speciesAllOf('Pikachu & Zekrom-GX'), ['Pikachu', 'Zekrom']);
  assert.equal(speciesOf('Blastoise & Piplup GX'), 'Blastoise');
  const tt = [...cards, card('bp', 'Blastoise & Piplup GX', { releaseDate: '2019-11-01' }), card('b1', 'Blastoise')];
  assert.deepEqual(speciesSet(tt, 'Piplup').pockets.map((p) => p.cardId), ['p1', 'bp']);
  assert.deepEqual(speciesSet(tt, 'Blastoise').pockets.map((p) => p.cardId).sort(), ['b1', 'bp']);
  const pipLine = [card('pl', 'Piplup', { evolutionLine: ['piplup', 'prinplup', 'empoleon'] }), card('bp', 'Blastoise & Piplup GX')];
  assert.deepEqual(evolutionLineSet(pipLine, 'Piplup').pockets.map((p) => p.cardId).sort(), ['bp', 'pl']);
  const byId = new Map(tt.map((c) => [c.id, c]));
  assert.deepEqual(speciesCounts(speciesSet(tt, 'Piplup'), (id) => byId.get(id)), [{ species: 'Piplup', count: 2 }]);
});

test('MIC-091: a tag team shared by two picked names is kept once, with the first', () => {
  const tt = [card('p1', 'Piplup'), card('b1', 'Blastoise'), card('bp', 'Blastoise & Piplup GX', { releaseDate: '2019-11-01' })];
  const g = subjectGroups(['Piplup', 'Blastoise'], (s) => speciesSet(tt, s));
  assert.deepEqual(g.map((x) => x.result.pockets.map((p) => p.cardId)), [['p1', 'bp'], ['b1']]);
  const h = subjectGroups(['Blastoise', 'Piplup'], (s) => speciesSet(tt, s));
  assert.deepEqual(h.map((x) => x.result.pockets.map((p) => p.cardId)), [['b1', 'bp'], ['p1']]);
});
