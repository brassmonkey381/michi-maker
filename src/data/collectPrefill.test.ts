/** MIC-093: the /pokemon/<slug> pages' button opens /collect already filled in. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cameoQuery, MAX_SUBJECTS, parseCollectPrefill, pokemonSlug } from './collectPrefill.ts';
import { POKEDEX } from './collectorBinders.ts';

test('every Pokémon has a unique ascii kebab slug that maps back to its own name', () => {
  assert.equal(POKEDEX.length, 1025);
  assert.equal(new Set(POKEDEX.map(pokemonSlug)).size, 1025);
  for (const name of POKEDEX) {
    assert.match(pokemonSlug(name), /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.deepEqual(parseCollectPrefill({ kind: 'species', pokemon: pokemonSlug(name) })?.subjects, [name]);
  }
});

test('the awkward names follow the page slugs', () => {
  const want: Record<string, string> = {
    'Mr. Mime': 'mr-mime', "Farfetch'd": 'farfetchd', 'Type: Null': 'type-null', 'Nidoran♀': 'nidoran-f', 'Nidoran♂': 'nidoran-m',
    Flabébé: 'flabebe', 'Ho-Oh': 'ho-oh', 'Porygon-Z': 'porygon-z', Porygon2: 'porygon2', 'Mime Jr.': 'mime-jr',
  };
  for (const [name, slug] of Object.entries(want)) assert.equal(pokemonSlug(name), slug);
});

test('a cameo search is one slug, as the tags are', () => {
  for (const name of POKEDEX) assert.match(cameoQuery(name), /^cameo:[a-z0-9]+(-[a-z0-9]+)*$/);
  const want: Record<string, string> = { 'Mr. Mime': 'cameo:mr-mime', 'Iron Thorns': 'cameo:iron-thorns', "Farfetch'd": 'cameo:farfetchd', 'Nidoran♀': 'cameo:nidoran-f', Flabébé: 'cameo:flabebe', Pikachu: 'cameo:pikachu' };
  for (const [name, query] of Object.entries(want)) assert.equal(cameoQuery(name), query);
});

test('the page button link reads as kind, name, language and cameos', () => {
  assert.deepEqual(parseCollectPrefill({ kind: 'species', pokemon: 'pikachu', lang: 'both', cameos: '1' }), {
    kind: 'species', subjects: ['Pikachu'], lang: 'both', cameos: true, level: 'complete',
  });
  assert.deepEqual(parseCollectPrefill({ kind: 'line', pokemon: 'chimchar,turtwig', lang: 'ja' }), {
    kind: 'line', subjects: ['Chimchar', 'Turtwig'], lang: 'ja', cameos: false, level: 'complete',
  });
  // MIC-095: `level=master` asks for every print; the links already out there read as complete.
  assert.equal(parseCollectPrefill({ kind: 'species', pokemon: 'turtwig', level: 'master' })?.level, 'master');
  assert.equal(parseCollectPrefill({ kind: 'species', pokemon: 'turtwig', level: 'grand' })?.level, 'complete');
});

test('unknown names and repeats drop out, order is kept, and twelve is the most', () => {
  assert.deepEqual(parseCollectPrefill({ kind: 'species', pokemon: 'eevee,agumon, Pikachu ,eevee,' })?.subjects, ['Eevee', 'Pikachu']);
  assert.deepEqual(parseCollectPrefill({ kind: 'species', pokemon: ['eevee', 'mew,eevee'] })?.subjects, ['Eevee', 'Mew']);
  const many = parseCollectPrefill({ kind: 'species', pokemon: POKEDEX.slice(0, 20).map(pokemonSlug).join(',') });
  assert.deepEqual(many?.subjects, POKEDEX.slice(0, MAX_SUBJECTS));
});

test('nothing usable leaves the page as it opens today', () => {
  assert.equal(parseCollectPrefill({}), null);
  assert.equal(parseCollectPrefill({ pokemon: 'pikachu' }), null);
  assert.equal(parseCollectPrefill({ kind: 'complete', pokemon: 'pikachu' }), null);
  assert.equal(parseCollectPrefill({ kind: 'species', pokemon: 'agumon' }), null);
});

test('a kind with no Pokémon opens that kind, ready for a name', () => {
  assert.deepEqual(parseCollectPrefill({ kind: 'species' }), { kind: 'species', subjects: [], lang: null, cameos: false, level: 'complete' });
});

test('an unreadable language or cameo flag keeps the default', () => {
  const p = parseCollectPrefill({ kind: 'species', pokemon: 'mew', lang: 'fr', cameos: '0' });
  assert.equal(p?.lang, null);
  assert.equal(p?.cameos, false);
});
