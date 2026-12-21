/**
 * MIC-037 phase B: the /sets pilot (SEO plan action 9). Every set page is built from the committed
 * snapshot (scripts/seo/set-pages.json), carries its own canonical, is in the sitemap, says
 * set-specific things, and links into the binder wizard with the set picked (guests can use it). Static HTML with no script:
 * a person and a crawler read the same page.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { applyCorrections, checkSet, countsOf, loadCorrections } from '../../scripts/seo/setCorrections.mjs';
import { esc, pagePlan, renderHub, renderSetPage, setFacts } from '../../scripts/seo/setPage.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const snapshot = JSON.parse(readFileSync(path.join(ROOT, 'scripts/seo/set-pages.json'), 'utf8'));
const index = require('../../api/_sets.json');
const { STATIC } = require('../../api/sitemap.js');

type Set = { id: number; slug: string; name: string; printed: number; patterns: number; cards: unknown[]; notable: { name: string }[] };
const sets = snapshot.sets as Set[];
const bySlug = (slug: string) => sets.find((s) => s.slug === slug)!;

test('the pilot is 20 to 30 sets with unique slugs, and the sitemap index matches it', () => {
  assert.ok(sets.length >= 20 && sets.length <= 30, `${sets.length} sets`);
  assert.equal(new Set(sets.map((s) => s.slug)).size, sets.length);
  assert.deepEqual(index.sets.map((s: { slug: string }) => s.slug), sets.map((s) => s.slug));
  for (const s of sets) assert.match(s.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test('every set page and the hub are in the sitemap', () => {
  const paths = new Set(STATIC.map((s: { path: string }) => s.path));
  assert.ok(paths.has('/sets'));
  for (const s of sets) assert.ok(paths.has(`/sets/${s.slug}`), `/sets/${s.slug} in the sitemap`);
});

test('each set page has its own canonical, title, h1, start link and checklist, and nothing else runs', () => {
  for (const s of sets) {
    const html = renderSetPage(s, { taken: snapshot.taken });
    assert.equal((html.match(/<link rel="canonical"/g) ?? []).length, 1, s.slug);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://michi-maker\\.com/sets/${s.slug}">`));
    assert.equal((html.match(/<title>/g) ?? []).length, 1);
    assert.ok(html.includes(`<h1>${esc(s.name)} binder planner</h1>`), `${s.slug} h1`);
    assert.ok(html.includes(`href="https://michi-maker.com/new-binder?kind=set&amp;set=${s.id}"`), `${s.slug} start link opens the wizard on the set`);
    // The page's own links (the shared site menu around it links Set Binders like every page).
    const main = html.slice(html.indexOf('<main>'), html.indexOf('</main>'));
    assert.ok(main.length > 1000 && !main.includes('/collect'), 'no link a guest cannot use');
    assert.doesNotMatch(html, /with an account/);
    assert.doesNotMatch(html, /<script/i, 'static: no script, so no difference between a reader and a crawler');
    assert.doesNotMatch(html, /noindex/);
    // MIC-093 restyle: the app's own frame (menu, footer), and no brown.
    assert.ok(html.includes('<nav class="rail"') && html.includes('<footer>'), `${s.slug} wears the site frame`);
    assert.doesNotMatch(html, /#8A5A00|#EFECE4|fonts\.googleapis/i, `${s.slug}: old colours and font host gone`);
    const text = html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(text, /—/, `${s.slug}: no em dashes`);
    assert.doesNotMatch(text, /\bPRO\b|\bVIP\b/, `${s.slug}: no plan names`);
    // Set-specific: every card's row is there, and the most valuable card is named.
    assert.equal((html.match(/<td class="num">\d+<\/td><\/tr>/g) ?? []).length >= s.cards.length, true, `${s.slug} checklist rows`);
    if (s.notable[0]) assert.ok(text.includes(esc(s.notable[0].name)), `${s.slug} names its top card`);
  }
});

test('the counts are right for a set whose numbers are known: Scarlet & Violet 151', () => {
  const f = setFacts(bySlug('scarlet-violet-151'));
  assert.equal(f.complete, 207); // 165 + 42 secret rares
  assert.equal(f.secrets.length, 42);
  const nine = f.sizes.find((x) => x.pockets === 9)!;
  assert.deepEqual([nine.pages, nine.sheets], [23, 12]);
  const twelve = f.sizes.find((x) => x.pockets === 12)!;
  assert.deepEqual([twelve.pages, twelve.sheets], [18, 9]);
  assert.ok(f.master > f.complete, 'a master set adds the reverse holos');
});

test('pattern variants count toward the master set, not the checklist (Prismatic Evolutions)', () => {
  const s = bySlug('prismatic-evolutions');
  const f = setFacts(s);
  assert.equal(f.complete, s.cards.length);
  assert.ok(s.patterns > 0);
  assert.equal(f.master, f.complete + f.reverses + s.patterns);
  assert.ok(f.cards.every((c: { name: string }) => !/\((Poke|Master) Ball Pattern\)/.test(c.name)), 'no pattern printing in the checklist');
});

test('the page plan puts nine cards on a page, in number order', () => {
  const cards = setFacts(bySlug('base-set')).cards;
  const plan = pagePlan(cards, 9);
  assert.equal(plan.length, Math.ceil(cards.length / 9));
  assert.equal(plan[0].first.number, cards[0].number);
  assert.equal(plan[0].last.number, cards[8].number);
  assert.equal(plan.reduce((n, p) => n + p.count, 0), cards.length);
});

test('a gap in the card list is said on the page, not hidden', () => {
  const s = bySlug('base-set');
  const gappy = { ...s, cards: s.cards.filter((c) => (c as string[])[0] !== '008/102'), missing: [8] };
  assert.match(renderSetPage(gappy, { taken: snapshot.taken }), /no entry for number 8,/);
});

// MIC-089: the counts six live pages got wrong, from public master-set trackers (2026-12-06 review).
// Kept here as plain numbers, not read from set-corrections.json, so editing that file cannot
// quietly move them.
const KNOWN: Record<string, { cards: number; reverse: number; patterns: number; master: number }> = {
  'ascended-heroes': { cards: 295, reverse: 38, patterns: 280, master: 613 },
  'prismatic-evolutions': { cards: 180, reverse: 100, patterns: 167, master: 447 },
  'crown-zenith': { cards: 230, reverse: 112, patterns: 0, master: 342 },
  'shrouded-fable': { cards: 99, reverse: 55, patterns: 0, master: 154 },
  'black-bolt': { cards: 172, reverse: 80, patterns: 152, master: 404 },
  'base-set': { cards: 102, reverse: 0, patterns: 0, master: 102 },
  'white-flare': { cards: 173, reverse: 80, patterns: 152, master: 405 },
};

test('the six corrected sets print the right card and master-set counts (MIC-089)', () => {
  for (const [slug, want] of Object.entries(KNOWN)) {
    const s = bySlug(slug);
    assert.deepEqual(countsOf(s), want, slug);
    const f = setFacts(s);
    assert.equal(f.complete, want.cards, `${slug} complete`);
    assert.equal(f.master, want.master, `${slug} master`);
    const html = renderSetPage(s, { taken: snapshot.taken });
    assert.ok(html.includes(`<div class="fact"><b>${want.master}</b>`), `${slug} prints ${want.master}`);
    assert.ok(html.includes(`<div class="fact"><b>${want.cards}</b>`), `${slug} prints ${want.cards}`);
  }
});

test('the build guard passes every set in the snapshot (MIC-089)', () => {
  const fixes = loadCorrections();
  for (const s of sets) assert.deepEqual(checkSet(s, fixes[s.slug]), [], s.slug);
});

test('the build guard fails a gap, a row with no set number, a repeated number and a count that moved', () => {
  const s = bySlug('jungle') as Set & { missing: number[] };
  const rows = s.cards as string[][];
  assert.match(checkSet({ ...s, cards: rows.slice(1), missing: [1] }).join(), /no card for number 1/);
  assert.match(checkSet({ ...s, cards: [...rows, ['9', 'Basic Grass Energy', 'Common', null, 1]] }).join(), /no set number: 9/);
  assert.match(checkSet({ ...s, cards: [...rows, rows[0]] }).join(), /listed twice/);
  const want = { ...countsOf(s), master: countsOf(s).master + 1 };
  assert.match(checkSet(s, { expect: want }).join(), /master is \d+, expected/);
});

test('the fixes are idempotent and never touch a price', () => {
  const fixes = loadCorrections();
  for (const slug of Object.keys(fixes)) {
    const s = bySlug(slug);
    const again = applyCorrections(s, fixes[slug]);
    assert.deepEqual(again.cards, s.cards, `${slug}: applying twice changes nothing`);
    assert.equal(again.patterns, s.patterns);
  }
  // A card the fixes add carries no price; nothing else's price moves.
  const base = bySlug('base-set');
  const machamp = (base.cards as unknown[][]).find((c) => c[0] === '008/102')!;
  assert.deepEqual(machamp, ['008/102', 'Machamp', 'Holo Rare', null, 0]);
});

test('Crown Zenith counts its Galarian Gallery and does not rank cards with no price', () => {
  const html = renderSetPage(bySlug('crown-zenith'), { taken: snapshot.taken });
  assert.match(html, /<strong>70 Galarian Gallery cards<\/strong>/);
  assert.doesNotMatch(html, /most valuable card is/);
  assert.match(html, /70 cards have no market price here yet and are not ranked/);
});

test('pattern variants are named from the data, never guessed', () => {
  const ah = renderSetPage(bySlug('ascended-heroes'), { taken: snapshot.taken });
  assert.match(ah, /280 pattern variants \(Energy symbol, Poké Ball, Dusk Ball, Love Ball, Friend Ball, Quick Ball and Team Rocket\)/);
  assert.doesNotMatch(ah, /such as Poké Ball and Master Ball/);
});

test('the hub links every set and has its own canonical', () => {
  const html = renderHub(sets, { taken: snapshot.taken });
  assert.match(html, /<link rel="canonical" href="https:\/\/michi-maker\.com\/sets">/);
  for (const s of sets) assert.ok(html.includes(`href="https://michi-maker.com/sets/${s.slug}"`), s.slug);
  assert.doesNotMatch(html, /<script/i);
});
