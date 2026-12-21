/**
 * Writes api/_pokemonOg.json, the only thing api/og-pokemon.js reads:
 *   { [slug]: [name, total, [image url, up to 5], 'both' | 'en' | 'ja'] }
 * Species with no cards of their own are left out (the function answers with the site picture).
 *
 *   node scripts/seo/build-pokemon-og-data.mjs [snapshot.json] [out.json]
 *
 * Run it after every refresh of scripts/seo/pokemon-pages.json and commit both.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const local = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const input = process.argv[2] || local('./pokemon-pages.json');
const output = process.argv[3] || local('../../api/_pokemonOg.json');

const MAX = 5;
const snapshot = JSON.parse(readFileSync(input, 'utf8'));

const langOf = (id) => (snapshot.sets[snapshot.cards[id][3]] || [])[2] === 'ja' ? 'ja' : 'en';

function imageUrl(id) {
  const suffix = snapshot.cards[id][5];
  const base = snapshot.imageBase && snapshot.imageBase[langOf(id)];
  if (suffix && base) return `${base}/${suffix}`;
  return `https://tcgplayer-cdn.tcgplayer.com/product/${id}_in_200x200.jpg`;
}

/**
 * The five to show: English first, a hosted picture before a small fallback one, then by price.
 * One per set, so a card and its reprint or pattern copy do not sit side by side; short lists
 * are topped up without that rule.
 */
function pick(ids) {
  const ranked = ids
    .filter((id) => snapshot.cards[id])
    .sort((a, b) => {
      const [x, y] = [snapshot.cards[a], snapshot.cards[b]];
      return (
        Number(Boolean(y[5])) - Number(Boolean(x[5])) ||
        Number(langOf(b) === 'en') - Number(langOf(a) === 'en') ||
        (y[4] || 0) - (x[4] || 0) ||
        Number(b) - Number(a)
      );
    });
  const chosen = []; // picture urls: two printings can share one picture, and it is shown once
  const sets = new Set();
  for (const id of ranked) {
    if (chosen.length === MAX) break;
    if (sets.has(snapshot.cards[id][3])) continue;
    if (chosen.includes(imageUrl(id))) continue;
    sets.add(snapshot.cards[id][3]);
    chosen.push(imageUrl(id));
  }
  for (const id of ranked) {
    if (chosen.length === MAX) break;
    if (!chosen.includes(imageUrl(id))) chosen.push(imageUrl(id));
  }
  return chosen;
}

const out = {};
for (const s of snapshot.species) {
  const ids = s.cards.filter((id) => snapshot.cards[id]);
  if (!ids.length) continue;
  const langs = new Set(ids.map(langOf));
  out[s.slug] = [s.name, ids.length, pick(ids), langs.size > 1 ? 'both' : [...langs][0]];
}

const json = JSON.stringify(out);
writeFileSync(output, `${json}\n`);
console.log(`${Object.keys(out).length} Pokemon, ${Math.round(json.length / 1024)} KB -> ${output}`);
