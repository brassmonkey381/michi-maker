/**
 * /pokemon AND /pokemon/<slug> (MIC-093). Runs last in `npm run build:web`, which is what
 * vercel.json's `buildCommand` calls.
 *
 * Renders scripts/seo/pokemon-pages.json (committed) into static files the CDN serves before any
 * rewrite:
 *   dist/pokemon/index.html     the index           -> /pokemon
 *   dist/pokemon/<slug>.html    one per Pokemon     -> /pokemon/<slug> (cleanUrls)
 * No network, no function. The sitemap lists the ones with cards from api/_pokemon.json.
 *
 * GUARD: checkSnapshot (below) fails the build, before anything is written, on a snapshot that is
 * short, holds a blank or impossible value, points at a card or set it does not hold, or lists something twice.
 */
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SPECIES = 1025;
export const MIN_WITH_CARDS = 1000;
/** Floors, a little under the December 2026 snapshot (46,385 cards): a cut-off source file fails here. */
export const FLOORS = { cards: 45000, perLanguage: 20000, priced: 0.8, pictured: 0.9, cameos: 3000 };

const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
const isText = (s) => typeof s === 'string' && s.trim() !== '';

/** Every problem in the snapshot (and its sitemap index and share picture list, when given), as text. [] when it is good. */
export function checkSnapshot(snapshot, index, og) {
  const problems = [];
  const { cards, sets, species } = snapshot;
  if (!isDay(snapshot.taken)) problems.push(`taken is not a date: ${snapshot.taken}`);
  if (!isDay(snapshot.pricesAsOf)) problems.push(`pricesAsOf is not a date: ${snapshot.pricesAsOf}`);
  for (const lang of ['en', 'ja']) {
    if (!/^https:\/\//.test(snapshot.imageBase?.[lang] || '')) problems.push(`imageBase.${lang} is not an https address`);
  }
  for (const [id, set] of Object.entries(sets)) {
    if (!isText(set[0])) problems.push(`set ${id} has no name`);
    if (set[2] !== 'en' && set[2] !== 'ja') problems.push(`set ${id} has language ${set[2]}`);
  }
  if (species.length !== SPECIES) problems.push(`${species.length} species, expected ${SPECIES}`);

  for (const [id, card] of Object.entries(cards)) {
    if (!Object.hasOwn(sets, card[3])) problems.push(`card ${id} is in set ${card[3]}, which the snapshot does not hold`);
    if (!isText(card[0])) problems.push(`card ${id} has no name`);
    if (card[4] !== null && !(Number.isFinite(card[4]) && card[4] > 0)) problems.push(`card ${id} has price ${card[4]}`);
  }
  const rows = Object.values(cards);
  const floor = (what, n, min) => n < min && problems.push(`${n} ${what}, expected at least ${Math.ceil(min)}`);
  floor('cards', rows.length, FLOORS.cards);
  for (const lang of ['en', 'ja']) floor(`${lang} cards`, rows.filter((c) => sets[c[3]]?.[2] === lang).length, FLOORS.perLanguage);
  floor('cards with a price', rows.filter((c) => c[4] != null).length, rows.length * FLOORS.priced);
  floor('cards with a picture', rows.filter((c) => c[5]).length, rows.length * FLOORS.pictured);

  const slugs = new Set();
  const listed = new Set();
  let cameos = 0;
  for (const [i, s] of species.entries()) {
    if (![s.cards, s.cameos, s.line].every(Array.isArray)) {
      problems.push(`${s.slug}: cards, cameos and line must be lists`);
      continue;
    }
    if (!isText(s.name)) problems.push(`${s.slug} has no name`);
    if (s.dex !== i + 1) problems.push(`${s.slug} has number ${s.dex}, expected ${i + 1}`);
    if (!(Number.isInteger(s.gen) && s.gen >= 1 && s.gen <= 9)) problems.push(`${s.slug} has generation ${s.gen}`);
    cameos += s.cameos.length;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s.slug)) problems.push(`bad slug: ${s.slug}`);
    if (slugs.has(s.slug)) problems.push(`duplicate slug: ${s.slug}`);
    slugs.add(s.slug);
    const seen = new Set();
    for (const id of [...s.cards, ...s.cameos]) {
      if (!Object.hasOwn(cards, id)) problems.push(`${s.slug}: card ${id} is not in the snapshot`);
      if (seen.has(id)) problems.push(`${s.slug}: card ${id} is listed twice`);
      seen.add(id);
      listed.add(id);
    }
  }
  floor('cards on a page', listed.size, FLOORS.cards);
  floor('cameo listings', cameos, FLOORS.cameos);
  for (const s of species) {
    for (const other of s.line || []) if (!slugs.has(other)) problems.push(`${s.slug}: evolution line names ${other}, which has no page`);
  }

  const withCards = species.filter((s) => s.cards?.length);
  if (withCards.length < MIN_WITH_CARDS) problems.push(`${withCards.length} species have cards, expected at least ${MIN_WITH_CARDS}`);
  if (index) {
    const want = withCards.map((s) => s.slug).join();
    if (index.pokemon.map((p) => p.slug).join() !== want) problems.push('api/_pokemon.json does not list the species with cards; take the snapshot again');
    if (index.taken !== snapshot.taken) problems.push(`api/_pokemon.json was taken ${index.taken}, the snapshot ${snapshot.taken}`);
  }
  if (og) {
    const wrong = species.filter((s) => (og[s.slug]?.[1] ?? 0) !== (s.cards?.length ?? 0) || (og[s.slug] && og[s.slug][0] !== s.name));
    if (wrong.length || Object.keys(og).length !== withCards.length) problems.push(`api/_pokemonOg.json does not match the snapshot (${wrong.length} Pokemon differ); run scripts/seo/build-pokemon-og-data.mjs`);
  }
  return problems;
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const snapshot = read('scripts/seo/pokemon-pages.json');
  const problems = checkSnapshot(snapshot, read('api/_pokemon.json'), read('api/_pokemonOg.json'));
  if (problems.length) {
    const shown = problems.slice(0, 40);
    const more = problems.length > shown.length ? `\n  and ${problems.length - shown.length} more` : '';
    console.error(`build-pokemon-pages FAILED: ${problems.length} data problem(s), nothing written:\n  ${shown.join('\n  ')}${more}`);
    process.exitCode = 1;
    return;
  }
  const { renderPokemonPage } = await import('./seo/pokemonPage.mjs');
  const { renderPokemonIndex } = await import('./seo/pokemonIndex.mjs');
  const out = path.join(root, 'dist/pokemon');
  fs.mkdirSync(out, { recursive: true });
  let bytes = 0;
  const write = (file, html) => {
    bytes += Buffer.byteLength(html);
    fs.writeFileSync(path.join(out, file), html);
  };
  write('index.html', renderPokemonIndex(snapshot));
  for (const s of snapshot.species) write(`${s.slug}.html`, renderPokemonPage(snapshot, s));
  console.log(`build-pokemon-pages: /pokemon and ${snapshot.species.length} Pokemon pages (${(bytes / 1048576).toFixed(1)} MB) -> dist/pokemon/`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
