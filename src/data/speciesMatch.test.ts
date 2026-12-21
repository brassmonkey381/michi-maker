import assert from 'node:assert/strict';
import { test } from 'node:test';

import { POKEDEX, speciesAllOf, speciesOf } from './collectorBinders.ts';

const one = (name: string, species: string) => assert.deepEqual(speciesAllOf(name), species ? [species] : [], name);

test('every species matches its own name, plain and with each mechanic', () => {
  for (const sp of POKEDEX) {
    for (const name of [sp, `${sp} ex`, `${sp}-GX`, `${sp} V`, `${sp} VMAX`, `${sp} Star`, `${sp} LV.X`, `Mega ${sp} ex`, `Team Rocket's ${sp}`, `${sp} (Full Art)`]) one(name, sp);
  }
});

test('names that end like a mechanic stay whole', () => {
  one('Toxapex', 'Toxapex');
  one('Toxapex GX (Secret)', 'Toxapex');
  one('Calyrex', 'Calyrex');
  one('Dark Omastar', 'Omastar');
  one('Smoliv', 'Smoliv');
  one('Dolliv (Mirror Holo)', 'Dolliv');
});

test('both Nidoran, however the name writes the sign', () => {
  for (const n of ['Nidoran F', 'Nidoran (F)', 'NidoranF', 'Nidoran f', 'Nidoran♀', 'Nidoran Female', "Team Rocket's Nidoran F", 'Nidoran F (Delta Species)']) one(n, 'Nidoran♀');
  for (const n of ['Nidoran M', 'Nidoran (M)', 'NidoranM', 'Nidoran m', 'Nidoran♂', 'Nidoran Male', "Giovanni's Nidoran M"]) one(n, 'Nidoran♂');
  one('Nidoran', '');
});

test('form, mask and costume words before the species do not hide it', () => {
  one('Teal Mask Ogerpon ex - 025/167', 'Ogerpon');
  one('Bloodmoon Ursaluna', 'Ursaluna');
  one('Ice Rider Calyrex VMAX', 'Calyrex');
  one('Dusk Mane Necrozma GX', 'Necrozma');
  one('Ash-Greninja EX', 'Greninja');
  one('Primal Kyogre EX (Alpha', 'Kyogre');
  one('Poncho-wearing Pikachu', 'Pikachu');
  one('Pretend Gyarados Pikachu', 'Pikachu');
  one("______'s Pikachu", 'Pikachu');
});

test('a card naming several Pokémon belongs to each', () => {
  assert.deepEqual(speciesAllOf('Raikou, Entei & Suicune'), ['Raikou', 'Entei', 'Suicune']);
  assert.deepEqual(speciesAllOf('Articuno, Moltres, and Zapdos (Jumbo)'), ['Articuno', 'Moltres', 'Zapdos']);
  assert.equal(speciesOf('Latias and Latios (Jumbo)'), 'Latias');
});

test('trainers, items and energies match nothing', () => {
  for (const n of ['Hypnotoxic Laser', "Team Rocket's Hypnotizer", 'Parasol Lady', 'Clefairy Doll', 'Charizard Spirit Link', 'Rotom Dex Poke Finder Mode', 'Rotom Phone', 'Rotom Bike', 'Drone Rotom', 'Mega Rayquaza Cap', 'Helix Fossil Omanyte', 'Old Amber Aerodactyl', 'Buried Fossil', 'Ange Floette', "Pikachu's Summer Vacation (Jumbo)", 'Heat R Energy', 'N', '']) one(n, '');
});

test('the answer is the caller\'s to change', () => {
  speciesAllOf('Pikachu').push('Raichu');
  one('Pikachu', 'Pikachu');
});
