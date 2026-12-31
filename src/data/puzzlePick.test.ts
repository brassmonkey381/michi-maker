import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MIN_QUALIFYING, baseName, foilOnly, onePerPokemon, specialWeight } from './puzzlePick.ts';

test('baseName folds prints of one Pokemon together', () => {
  assert.equal(baseName('Teal Mask Ogerpon ex'), 'ogerpon');
  assert.equal(baseName('Hearthflame Mask Ogerpon ex'), 'ogerpon');
  assert.equal(baseName('Darkrai VSTAR'), 'darkrai');
  assert.equal(baseName('Darkrai V'), 'darkrai');
  assert.equal(baseName('Alolan Raichu'), 'raichu');
  assert.equal(baseName("Misty's Psyduck"), 'psyduck');
  assert.equal(baseName('Pikachu (Full Art)'), 'pikachu');
  assert.equal(baseName('Viridian Forest (Secret)'), 'viridian forest');
  assert.equal(baseName("Professor's Research [Professor Elm]"), "professor's research");
  assert.equal(baseName('Pheromosa & Buzzwole GX (192) (Alternate Full Art)'), 'pheromosa & buzzwole');
});

test('onePerPokemon keeps the first (best) card of each', () => {
  const cards = [{ name: 'Teal Mask Ogerpon ex' }, { name: 'Pachirisu' }, { name: 'Hearthflame Mask Ogerpon ex' }, { name: 'Teal Mask Ogerpon ex' }];
  assert.deepEqual(onePerPokemon(cards).map((c) => c.name), ['Teal Mask Ogerpon ex', 'Pachirisu']);
});

test('a holiday word counts only first of its kind and backed by the picture', () => {
  // The Ogerpon case: dancing third among action tags, no stage or festival in the scene.
  const ogerpon = ['object:mask', 'object:gems', 'action:standing', 'action:watching', 'action:dancing', 'mood:festive'];
  assert.equal(specialWeight(ogerpon, 'dancing', 'action'), 0);
  // First in place but nothing backs it.
  assert.equal(specialWeight(['action:dancing', 'object:mask'], 'dancing', 'action'), 0);
  // First and backed.
  assert.equal(specialWeight(['action:dancing', 'scene:festival', 'object:lanterns'], 'dancing', 'action'), 1);
  assert.equal(specialWeight(['mood:festive', 'object:confetti'], 'festive', 'mood'), 1);
  // A word with no backing list never counts.
  assert.equal(specialWeight(['mood:grand', 'scene:castle'], 'grand', 'mood'), 0);
});

test('foil sparkle on Scarlet & Violet ex cards does not count', () => {
  assert.equal(foilOnly('pk-sv-ex', 'sparkles'), true);
  assert.equal(foilOnly('pk-sm-pokemon', 'sparkles'), false);
  assert.equal(foilOnly('pk-sv-ex', 'fire'), false);
  assert.equal(foilOnly(null, 'sparkles'), false);
});

test('a pair needs a real margin', () => {
  assert.ok(MIN_QUALIFYING >= 9 + 5);
});
