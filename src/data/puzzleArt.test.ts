import assert from 'node:assert/strict';
import test from 'node:test';

import { artGroups, baseName, duplicatePositions, normNumber, pickDistinctArt, printKey } from './puzzleArt.ts';

// The page Brian sent (2026-12-22): Phantasmal Flames Suicune and its store prints, plus a different Suicune.
const SUICUNE = [
  { id: '662229', name: 'Suicune', number: '026/094', hp: 130 },
  { id: '666533', name: 'Suicune (Cosmos Holo) (Gamestop Exclusive)', number: '026/094', hp: 130 },
  { id: '670788', name: 'Suicune (Cosmos Holo)', number: '026/094', hp: 130 },
  { id: '671234', name: 'Suicune (EB Games Exclusive)', number: '026/094', hp: 130 },
  { id: '178866', name: 'Suicune', number: '59/214', hp: 110 },
  { id: '276391', name: 'Suicune', number: '059/214', hp: 110 },
  { id: '219271', name: 'Suicune', number: '037/189', hp: 110 },
];
const POLIWAG = { id: '1', name: 'Poliwag', number: '060/198', hp: 60 };

test('base names drop their notes in brackets', () => {
  assert.equal(baseName('Suicune (Cosmos Holo) (Gamestop Exclusive)'), 'suicune');
  assert.equal(baseName('Suicune V (Full Art)'), 'suicune v');
  assert.equal(baseName('Mr. Mime'), 'mr. mime');
});

test('numbers compare without leading zeros', () => {
  assert.equal(normNumber('026/094'), '26/94');
  assert.equal(normNumber('SV022/SV122'), 'sv22/sv122');
  assert.equal(normNumber('SM149'), 'sm149');
  assert.equal(normNumber(''), '');
  assert.equal(printKey({ id: 'x', name: 'Promo', number: '' }), null);
});

test('stamped and blister prints of one card are one art; a different Suicune is not', () => {
  const g = artGroups(SUICUNE);
  const crystal = new Set(['662229', '666533', '670788', '671234'].map((id) => g.get(id)));
  assert.equal(crystal.size, 1);
  assert.equal(g.get('178866'), g.get('276391'), 'Lost Thunder 59/214 and its 059/214 stamped print');
  assert.notEqual(g.get('178866'), g.get('662229'));
  assert.notEqual(g.get('219271'), g.get('178866'), 'same name and HP, different number: different art');
});

test('same name, number and HP by two different illustrators are two pictures', () => {
  const cards = [
    { id: '88847', name: 'Sableye', number: '22/100', hp: 60, illustrator: 'Hajime Kusajima' },
    { id: '88850', name: 'Sableye', number: '22/100', hp: 60, illustrator: 'Yukiko Baba' },
    { id: 'x', name: 'Sableye', number: '022/100', hp: 60, illustrator: '' },
  ];
  const g = artGroups(cards);
  assert.notEqual(g.get('88847'), g.get('88850'));
  assert.notEqual(g.get('x'), g.get('88847'), 'an unknown illustrator does not guess between two');
  assert.notEqual(g.get('x'), g.get('88850'));
  const one = artGroups([{ id: 'a', name: 'Dedenne', number: '57/189', hp: 70, illustrator: 'Shibuzoh.' }, { id: 'b', name: 'Dedenne', number: '057/189', hp: 70, illustrator: '' }, { id: 'c', name: 'Dedenne', number: '57/189', hp: 70, illustrator: 'shibuzoh' }]);
  assert.equal(one.get('a'), one.get('b'), 'a stamped print with no illustrator on file joins the one named');
  assert.equal(one.get('a'), one.get('c'), 'punctuation and case do not split an illustrator');
});

test('alternates groups join reprints that changed number', () => {
  const cards = [{ id: 'a', name: 'Suicune ex', number: '94/95', hp: 100 }, { id: 'b', name: 'Suicune ex', number: '010/034', hp: 100 }];
  assert.notEqual(artGroups(cards).get('a'), artGroups(cards).get('b'));
  const g = artGroups(cards, [['a', 'b']]);
  assert.equal(g.get('a'), g.get('b'));
  const viaCanon = artGroups(cards, [['c', 'a'], ['c', 'b']]);
  assert.equal(viaCanon.get('a'), viaCanon.get('b'), 'two members of a canonical that is not on the page');
});

test('the page Brian sent has one duplicate, at row 1 card 3', () => {
  const ids = ['1', '671234', '666533', 'p4', 'p5', 'p6', '178866', 'p8', 'p9'];
  const g = artGroups([...SUICUNE, POLIWAG, ...['p4', 'p5', 'p6', 'p8', 'p9'].map((id) => ({ id, name: id, number: id }))]);
  assert.deepEqual(duplicatePositions(ids, (id) => g.get(id) ?? id), [2]);
});

test('picking nine keeps the ranked order and skips a second print of a picture', () => {
  const ranked = [POLIWAG, ...SUICUNE];
  const g = artGroups(ranked);
  const { picked, skipped } = pickDistinctArt(ranked, 4, (id) => g.get(id)!);
  assert.deepEqual(picked.map((c) => c.id), ['1', '662229', '178866', '219271']);
  assert.deepEqual(skipped, ['666533', '670788', '671234', '276391']);
});

test('a fix keeps what is on the page: taken groups are not picked again', () => {
  const g = artGroups(SUICUNE);
  const { picked } = pickDistinctArt(SUICUNE, 1, (id) => g.get(id)!, [g.get('662229')!]);
  assert.deepEqual(picked.map((c) => c.id), ['178866']);
});
