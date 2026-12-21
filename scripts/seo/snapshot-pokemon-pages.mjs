/**
 * SNAPSHOT THE DATA FOR THE /pokemon PAGES (MIC-093): one page for every Pokemon, #0001 to #1025.
 *
 * Run by scripts/seo/refresh-pokemon-pages.mjs, which downloads prices and images first, or by hand:
 *   node scripts/seo/snapshot-pokemon-pages.mjs --catalog <en.json> --catalog-ja <ja.json> \
 *     --prices <prices-summary.json> --images <images.json> [--taken YYYY-MM-DD]
 * Writes scripts/seo/pokemon-pages.json (what the pages print) and api/_pokemon.json (the sitemap's
 * list: species with at least one card). The build reads these two files and needs no network.
 *
 * WHICH CARDS ARE A POKEMON'S. `speciesAllOf` and `speciesSet`'s rules in
 * src/data/collectorBinders.ts, imported and not copied, so a page lists what /collect puts in the
 * binder: standard-size cards only, and a tag team under every Pokemon it names.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { dexNumber, familyFromEvolvesFrom, POKEDEX, speciesAllOf, speciesKey } from '../../src/data/collectorBinders.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** A price older than this, against the newest one in the file, is not printed (as on /sets). */
const STALE_DAYS = 45;
const GEN_LAST = [151, 251, 386, 493, 649, 721, 809, 905, 1025];
export const genOf = (dex) => GEN_LAST.findIndex((last) => dex <= last) + 1;

/** 'Mr. Mime' -> 'mr-mime', "Farfetch'd" -> 'farfetchd', 'Nidoran♀' -> 'nidoran-f', 'Flabébé' -> 'flabebe'. */
export const pokemonSlug = (name) =>
  String(name)
    .replace(/♀/g, '-f')
    .replace(/♂/g, '-m')
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’.]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const tagsOf = (c) => {
  if (Array.isArray(c.scene_tags)) return c.scene_tags;
  if (typeof c.scene_tags !== 'string' || !c.scene_tags) return [];
  try {
    const t = JSON.parse(c.scene_tags);
    return Array.isArray(t) ? t : [];
  } catch {
    return [];
  }
};

/** A jumbo or a V-UNION piece has no pocket. The JP file has no jumbo flag set; its names say it. */
const isStandard = (c, vunion) =>
  !c.jumbo && !vunion.has(String(c.id)) && !/\b(oversized?|jumbo) card\b|\((jumbo|oversized?)\b/i.test(c.name) && !/\b(jumbo|oversized?)\b/i.test(c.print_variant || '');

// The data's own keys ('nidoran-f', and three misspelled tags) that are not a Pokemon's plain name.
const KEY_ALIAS = { 'nidoran-f': 'Nidoran♀', 'nidoran-m': 'Nidoran♂', amoongus: 'Amoonguss', eelekross: 'Eelektross', rotomi: 'Rotom' };
const dexOfKey = (key) => dexNumber(KEY_ALIAS[key] || key);

/** 'Nidoran' alone does not say which one; the Japanese export's own dex number does. */
export const ownDex = (c) => {
  const named = speciesAllOf(c.name).map(dexNumber).filter(Boolean);
  if (named.length || !/^Nidoran\b/.test(c.name)) return named;
  return [c.dex].flat().filter((d) => d === 29 || d === 32);
};

/** The data chains these two, but Phione does not evolve into Manaphy. */
const NO_LINE = new Set([489, 490]);

/**
 * Which finish a price belongs to, when a reader could not guess it: the card has several priced
 * finishes (`cur` is the dearest), or its only one is not the plain or holo print. '' otherwise.
 */
export const finishOf = (p) => {
  const priced = Object.entries(p.variants || {}).filter(([, v]) => typeof v === 'number');
  const name = priced.find(([, v]) => Math.round(v * 100) === Math.round(p.cur * 100))?.[0] || '';
  return priced.length > 1 || !['Normal', 'Holofoil'].includes(name) ? name.toLowerCase() : '';
};

const byRelease = (a, b) =>
  (a.release_date || '9999').localeCompare(b.release_date || '9999') ||
  a.lang.localeCompare(b.lang) ||
  a.set_id - b.set_id ||
  String(a.number).localeCompare(String(b.number), 'en', { numeric: true }) ||
  Number(a.id) - Number(b.id);

export function buildSnapshot({ en, ja, prices, images, taken, hiddenGroups = [] }) {
  if (images.schema !== 2) throw new Error(`image manifest schema ${images.schema}, expected 2`);
  const hidden = new Set(hiddenGroups.map(String));
  const all = [];
  const seen = new Set();
  for (const [lang, cat] of [['en', en], ['ja', ja]]) {
    const vunion = new Set(Object.values(cat.vunionGroups || {}).flatMap((g) => (Array.isArray(g) ? g : Object.values(g))).flat(3).map(String));
    for (const c of Object.values(cat.cards)) {
      if (seen.has(String(c.id)) || hidden.has(String(c.set_id)) || !isStandard(c, vunion)) continue;
      seen.add(String(c.id));
      all.push({ ...c, id: String(c.id), lang });
    }
  }
  all.sort(byRelease);

  const cardsOf = POKEDEX.map(() => []);
  const cameosOf = POKEDEX.map(() => []);
  const unknownTags = new Set();
  const lineOf = new Map();
  const forGraph = [];
  for (const c of all) {
    const own = ownDex(c);
    for (const dex of own) cardsOf[dex - 1].push(c.id);
    for (const tag of tagsOf(c)) {
      if (!String(tag).startsWith('cameo:')) continue;
      const dex = dexOfKey(String(tag).slice(6));
      if (!dex) unknownTags.add(tag);
      else if (!own.includes(dex) && !cameosOf[dex - 1].includes(c.id)) cameosOf[dex - 1].push(c.id);
    }
    if (own.length === 1) {
      forGraph.push({ id: c.id, name: c.name, evolvesFrom: c.evolves_from || '', evolutionLine: [] });
      const line = [...new Set((c.evolution_line || []).map(dexOfKey).filter(Boolean))];
      if (line.length > 1 && line.includes(own[0])) {
        const votes = lineOf.get(own[0]) || lineOf.set(own[0], new Map()).get(own[0]);
        votes.set(line.join(), (votes.get(line.join()) || 0) + 1);
      }
    }
  }

  const slugs = POKEDEX.map(pokemonSlug);
  if (new Set(slugs).size !== slugs.length) throw new Error('two Pokemon share a slug');
  const lineFor = (dex) => {
    if (NO_LINE.has(dex)) return [];
    // The commonest evolution_line on the Pokemon's own cards; without one, the "evolves from" graph.
    const votes = lineOf.get(dex);
    const line = votes
      ? [...votes.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0].split(',').map(Number)
      : familyFromEvolvesFrom(forGraph, speciesKey(POKEDEX[dex - 1])).map(dexNumber).filter(Boolean);
    return line.length > 1 && line.includes(dex) ? line.map((d) => slugs[d - 1]) : [];
  };
  const species = POKEDEX.map((name, i) => ({ dex: i + 1, slug: slugs[i], name, gen: genOf(i + 1), line: lineFor(i + 1), cards: cardsOf[i], cameos: cameosOf[i] }));

  const used = new Set(species.flatMap((s) => [...s.cards, ...s.cameos]));
  const newest = [...used].map((id) => (prices[id] && prices[id].date) || '').reduce((a, b) => (a > b ? a : b), '');
  const priceOf = (id) => {
    const p = prices[id];
    if (!p || typeof p.cur !== 'number' || !p.date || Date.parse(newest) - Date.parse(p.date) > STALE_DAYS * 86400e3) return null;
    return Math.round(p.cur * 100) / 100 || null;
  };
  const cards = {};
  const sets = {};
  for (const c of all) {
    if (!used.has(c.id)) continue;
    const row = images.cards[c.id];
    const price = priceOf(c.id);
    const finish = price == null ? '' : finishOf(prices[c.id]);
    const note = [...new Set([c.print_variant, c.stamp].map((s) => String(s || '').trim()).filter(Boolean))].join(', ');
    cards[c.id] = [c.name, c.number || '', ['None', 'Unconfirmed'].includes(c.rarity) ? '' : c.rarity || '', c.set_id, price, row && row[0] === c.lang && row[2] ? row[2] : null, note, ...(finish ? [finish] : [])];
    const day = String(c.release_date || '').slice(0, 10);
    const s = sets[c.set_id];
    if (!s) sets[c.set_id] = [c.set_name, c.set_code || '', c.lang, day];
    else if (day && (!s[3] || day < s[3])) s[3] = day;
  }
  // Separate listings the export describes in the same words: number them, so they do not read as
  // one card printed twice. What differs is not in the data, so it is not guessed.
  const alike = new Map();
  for (const c of all) {
    if (!cards[c.id]) continue;
    const [name, number, rarity, setId, , , note] = cards[c.id];
    const key = JSON.stringify([name, number, rarity, setId, note]);
    if (alike.has(key)) alike.get(key).push(c.id);
    else alike.set(key, [c.id]);
  }
  for (const ids of alike.values()) {
    if (ids.length > 1) ids.forEach((id, i) => (cards[id][6] = [cards[id][6], `version ${i + 1} of ${ids.length}`].filter(Boolean).join(', ')));
  }
  const small = (lang) => (images.base[lang] && images.base[lang].image_small) || null;
  return { snapshot: { taken, pricesAsOf: newest || null, imageBase: { en: small('en'), ja: small('ja') }, sets, cards, species }, unknownTags };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const arg = (k, optional) => {
    const i = process.argv.indexOf(`--${k}`);
    if (i > 0 && process.argv[i + 1]) return process.argv[i + 1];
    if (optional) return null;
    throw new Error(`missing --${k}`);
  };
  const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
  // Sets the scraper reports as listed but not yet on sale; normally none. Files are optional.
  const hiddenGroups = ['presale_hidden.json', 'presale_hidden_jp.json'].flatMap((f) => {
    const p = path.join(path.dirname(arg('catalog')), f);
    return fs.existsSync(p) ? (read(p).groups || []).map((g) => g.group_id ?? g.groupId ?? g.id) : [];
  });
  const { snapshot, unknownTags } = buildSnapshot({
    en: read(arg('catalog')),
    ja: read(arg('catalog-ja')),
    prices: read(arg('prices')),
    images: read(arg('images')),
    taken: arg('taken', true) || new Date().toLocaleDateString('en-CA'),
    hiddenGroups,
  });
  const out = path.join(ROOT, 'scripts/seo/pokemon-pages.json');
  fs.writeFileSync(out, JSON.stringify(snapshot) + '\n');
  const listed = snapshot.species.filter((s) => s.cards.length);
  fs.writeFileSync(path.join(ROOT, 'api/_pokemon.json'), JSON.stringify({ taken: snapshot.taken, pokemon: listed.map(({ slug, name }) => ({ slug, name })) }) + '\n');
  const all = Object.values(snapshot.cards);
  console.log(`${snapshot.species.length} Pokemon, ${listed.length} with cards; ${all.length} cards in ${Object.keys(snapshot.sets).length} sets; ${(fs.statSync(out).size / 1e6).toFixed(2)} MB`);
  console.log(`listings: ${snapshot.species.reduce((n, s) => n + s.cards.length, 0)} own, ${snapshot.species.reduce((n, s) => n + s.cameos.length, 0)} cameo (${snapshot.species.filter((s) => s.cameos.length).length} Pokemon)`);
  console.log(`priced ${all.filter((c) => c[4] != null).length} as of ${snapshot.pricesAsOf}; no image ${all.filter((c) => !c[5]).length}; no evolution line ${snapshot.species.filter((s) => !s.line.length).length}`);
  console.log(`no cards: ${snapshot.species.filter((s) => !s.cards.length).map((s) => s.name).join(', ') || 'none'}`);
  if (unknownTags.size) console.log(`cameo tags with no Pokemon: ${[...unknownTags].join(', ')}`);
}
