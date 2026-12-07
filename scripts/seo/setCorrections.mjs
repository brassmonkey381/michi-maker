/**
 * SET COUNT FIXES AND THE BUILD GUARD (MIC-089).
 *
 * The /sets snapshot is built from TCGplayer's product list, which is not a checklist: it can miss
 * a card (Base Set 008/102 Machamp), list cards outside the set (Shrouded Fable's unnumbered Basic
 * Energy), keep part of a set in another group (Crown Zenith's Galarian Gallery), or flag reverse
 * holos wrongly (Prismatic Evolutions, Black Bolt, Ascended Heroes). Six live pages printed wrong
 * counts that way. Two parts:
 *
 *   applyCorrections(set, fix)  the fixes in set-corrections.json, run by the snapshot after every
 *                               refresh so a refresh never brings a wrong count back. Idempotent.
 *   checkSet(set, fix)          the guard build-set-pages.mjs runs: any problem fails the build,
 *                               so a gap in the data is never printed as a fact.
 *
 * Neither reads nor writes a price.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CORRECTIONS_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'set-corrections.json');
export const loadCorrections = () => JSON.parse(fs.readFileSync(CORRECTIONS_PATH, 'utf8')).sets;

const numParts = (n) => {
  const m = /^(\d+)\/(\d+)$/.exec(String(n || ''));
  return m ? { at: Number(m[1]), of: Number(m[2]) } : null;
};
/** "093" matches "093/131"; a full "055/102" matches only itself. */
const matches = (key, number) => (String(key).includes('/') ? number === key : String(number).split('/')[0] === key);

/** Set-number order: numbered cards first by number, then lettered ones (GG01/GG70) by their number. */
export function byNumber(a, b) {
  const x = numParts(a[0]);
  const y = numParts(b[0]);
  if (x && y) return x.at - y.at;
  if (x || y) return x ? -1 : 1;
  return String(a[0]).localeCompare(String(b[0]), 'en', { numeric: true });
}

/** A set's printed rows plus the fixes. Returns a new set; never touches a price. */
export function applyCorrections(set, fix) {
  if (!fix) return set;
  let cards = set.cards.map((c) => [...c]);
  if (fix.drop_unnumbered) cards = cards.filter((c) => /\//.test(c[0]));
  for (const [number, name, rarity] of fix.add_cards || []) {
    if (!cards.some((c) => c[0] === number)) cards.push([number, name, rarity, null, 0]);
  }
  for (const [key, name] of Object.entries(fix.rename || {})) for (const c of cards) if (matches(key, c[0])) c[1] = name;
  for (const key of fix.set_reverse || []) for (const c of cards) if (matches(key, c[0])) c[4] = 1;
  for (const key of fix.clear_reverse || []) for (const c of cards) if (matches(key, c[0])) c[4] = 0;
  if (fix.reverse_rule) {
    const { from, to, rarities } = fix.reverse_rule;
    for (const c of cards) {
      const at = numParts(c[0])?.at;
      c[4] = at != null && at >= from && at <= to && rarities.includes(c[2]) ? 1 : 0;
    }
  }
  cards.sort(byNumber);
  const out = { ...set, cards };
  if (fix.pattern_parts) {
    out.patterns = fix.pattern_parts.reduce((n, [, k]) => n + k, 0);
    out.patternNames = fix.pattern_parts.map(([name]) => name);
  } else if (typeof fix.patterns === 'number') out.patterns = fix.patterns;
  if (fix.subset) out.subset = fix.subset;
  // The gap list is recomputed from the fixed rows: a card added above is no longer missing.
  const have = new Set(cards.map((c) => numParts(c[0])?.at).filter(Boolean));
  out.missing = [];
  for (let i = 1; i <= set.printed; i++) if (!have.has(i)) out.missing.push(i);
  return out;
}

/** The counts a page prints, from the rows alone (the same arithmetic as setPage.mjs setFacts). */
export function countsOf(set) {
  const cards = set.cards.length;
  const reverse = set.cards.filter((c) => c[4]).length;
  return { cards, reverse, patterns: set.patterns, master: cards + reverse + set.patterns };
}

/** Everything wrong with a set's data. Empty means the page may print its counts. */
export function checkSet(set, fix) {
  const problems = [];
  if (set.missing && set.missing.length) problems.push(`no card for number ${set.missing.join(', ')} of ${set.printed}`);
  const loose = set.cards.filter((c) => !/\//.test(c[0])).map((c) => c[0]);
  if (loose.length) problems.push(`rows with no set number: ${loose.slice(0, 5).join(', ')}${loose.length > 5 ? '…' : ''}`);
  const seen = new Set();
  const dupes = set.cards.map((c) => c[0]).filter((n) => (seen.has(n) ? true : (seen.add(n), false)));
  if (dupes.length) problems.push(`number listed twice: ${dupes.slice(0, 5).join(', ')}`);
  if (fix && fix.expect) {
    const got = countsOf(set);
    for (const k of ['cards', 'reverse', 'patterns', 'master']) {
      if (got[k] !== fix.expect[k]) problems.push(`${k} is ${got[k]}, expected ${fix.expect[k]}`);
    }
  }
  return problems;
}
