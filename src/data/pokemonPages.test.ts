/**
 * MIC-093: a public page for every Pokemon. Built from the committed snapshot
 * (scripts/seo/pokemon-pages.json) into static files, like /sets. These tests hold the snapshot to
 * its contract, the sitemap to the snapshot, and every rendered page to its own title, canonical,
 * full card list and the link into the collector.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkSnapshot } from '../../scripts/build-pokemon-pages.mjs';
import { renderPokemonIndex } from '../../scripts/seo/pokemonIndex.mjs';
import { renderPokemonPage, speciesFacts } from '../../scripts/seo/pokemonPage.mjs';
import { esc } from '../../scripts/seo/pokemonShell.mjs';
import { finishOf } from '../../scripts/seo/snapshot-pokemon-pages.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file: string) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));

type Species = { dex: number; slug: string; name: string; gen: number; line: string[]; cards: string[]; cameos: string[] };
type Card = [string, string, string, string, number | null, string | null, string, string?];
type Snapshot = { taken: string; pricesAsOf: string | null; imageBase: { en: string | null; ja: string | null }; sets: Record<string, [string, string, string, string]>; cards: Record<string, Card>; species: Species[] };

const snapshot = read('scripts/seo/pokemon-pages.json') as Snapshot;
const index = require('../../api/_pokemon.json') as { taken: string; pokemon: { slug: string; name: string }[] };
const { STATIC } = require('../../api/sitemap.js') as { STATIC: { path: string; priority: string; changefreq: string; lastmod?: string }[] };
const vercel = read('vercel.json');
const { species, cards } = snapshot;
const bySlug = (slug: string) => species.find((s) => s.slug === slug)!;
const textOf = (html: string) => html.replace(/<(style|script)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ');

const PLAN_WORDS = /\bPRO\b|\bVIP\b|\bpaid plan|\bfree plan|\bupgrade\b|\bsubscri/;

test('the snapshot passes the build guard and is in Pokedex order', () => {
  assert.deepEqual(checkSnapshot(snapshot, index), []);
  species.forEach((s, i) => assert.equal(s.dex, i + 1, s.slug));
  for (const s of species) {
    assert.ok(s.gen >= 1 && s.gen <= 9, `${s.slug} gen ${s.gen}`);
    assert.ok(s.line.length === 0 || s.line.includes(s.slug), `${s.slug} is in its own line`);
  }
  for (const [id, set] of Object.entries(snapshot.sets)) assert.ok(set[2] === 'en' || set[2] === 'ja', `set ${id} language`);
});

test('the names that need care have the agreed slugs', () => {
  for (const slug of ['mr-mime', 'farfetchd', 'type-null', 'nidoran-f', 'nidoran-m', 'flabebe', 'ho-oh', 'porygon-z']) {
    assert.ok(bySlug(slug), slug);
  }
});

test('the build guard fails each kind of bad snapshot', () => {
  const change = (fn: (s: Snapshot) => Partial<Snapshot>) => checkSnapshot({ ...snapshot, ...fn(snapshot) }).join('\n');
  const first = species[0];
  const edit = (part: Partial<Species>) => change(() => ({ species: [{ ...first, ...part }, ...species.slice(1)] }));
  assert.match(edit({ slug: species[1].slug }), /duplicate slug/);
  assert.match(change(() => ({ species: species.slice(0, -1) })), /1024 species, expected 1025/);
  assert.match(edit({ cards: [...first.cards, 'no-such-card'] }), /card no-such-card is not in the snapshot/);
  assert.match(edit({ cards: [...first.cards, first.cards[0]] }), /listed twice/);
  assert.match(change(() => ({ sets: {} })), /which the snapshot does not hold/);
  assert.match(change(() => ({ species: species.map((s, i) => (i < 26 ? { ...s, cards: [] } : s)) })), /species have cards, expected at least 1000/);
  // A source file cut short, or one that lost a column.
  const cardsAs = (fn: (c: Card) => Card) => change((s) => ({ cards: Object.fromEntries(Object.entries(s.cards).map(([id, c]) => [id, fn(c)])) }));
  const card = (at: number, value: unknown) => change((s) => ({ cards: { ...s.cards, [first.cards[0]]: s.cards[first.cards[0]].map((v, i) => (i === at ? value : v)) as Card } }));
  assert.match(change(() => ({ species: species.map((s) => ({ ...s, cards: s.cards.slice(0, 1) })) })), /cards on a page, expected at least 45000/);
  assert.match(change((s) => ({ cards: Object.fromEntries(Object.entries(s.cards).slice(0, 30000)) })), /30000 cards, expected at least 45000/);
  assert.match(change(() => ({ species: species.map((s) => ({ ...s, cameos: [] })) })), /0 cameo listings/);
  assert.match(cardsAs((c) => c.with(4, null) as Card), /0 cards with a price/);
  assert.match(cardsAs((c) => c.with(5, null) as Card), /0 cards with a picture/);
  assert.match(change(() => ({ imageBase: { en: null, ja: null } })), /imageBase\.ja is not an https address/);
  assert.match(change((s) => ({ sets: Object.fromEntries(Object.entries(s.sets).map(([id, x]) => [id, x.with(2, 'fr') as typeof x])) })), /has language fr[\s\S]*0 en cards/);
  // Values that would print as nonsense.
  for (const bad of ['', null]) assert.match(card(0, bad), /has no name/);
  for (const bad of ['abc', -5, 0]) assert.match(card(4, bad), /has price/);
  assert.match(edit({ name: '' }), /has no name/);
  assert.match(edit({ dex: 99 }), /has number 99, expected 1/);
  assert.match(edit({ gen: undefined }), /has generation undefined/);
  assert.match(edit({ cameos: undefined }), /must be lists/);
  assert.match(change(() => ({ taken: '2026-99-99' })), /taken is not a date/);
  assert.match(change(() => ({ pricesAsOf: '2026-02-31' })), /pricesAsOf is not a date/);
  const og = read('api/_pokemonOg.json');
  assert.deepEqual(checkSnapshot(snapshot, index, og), []);
  assert.match(checkSnapshot(snapshot, index, { ...og, bulbasaur: ['Bulbasaur', 1, [], 'both'] }).join(), /_pokemonOg\.json does not match/);
  assert.match(checkSnapshot(snapshot, { ...index, pokemon: index.pokemon.slice(1) }).join(), /does not list the species with cards/);
});

test('what the data calls by one name is told apart, and a price names its finish', () => {
  assert.deepEqual([bySlug('phione').line, bySlug('manaphy').line], [[], []]);
  for (const id of ['603300', '603685', '611499']) assert.ok(bySlug('nidoran-f').cards.includes(id), id);
  for (const id of ['611494', '613658']) assert.ok(bySlug('nidoran-m').cards.includes(id), id);
  assert.equal(Object.values(cards).filter((c) => c[2] === 'Unconfirmed').length, 0);
  const seen = new Set<string>();
  const twins = Object.values(cards).filter(([name, number, rarity, set, , , note]) => {
    const key = JSON.stringify([name, number, rarity, set, note]);
    return seen.size === seen.add(key).size;
  });
  assert.equal(twins.length, 0, twins[0]?.join());
  assert.equal(finishOf({ cur: 1574.99, variants: { Normal: 7.29, 'Reverse Holofoil': 1574.99 } }), 'reverse holofoil');
  assert.equal(finishOf({ cur: 2, variants: { Holofoil: 2 } }), '');
  assert.equal(cards['88075'][7], 'reverse holofoil');
  assert.match(textOf(renderPokemonPage(snapshot, bySlug('pikachu'))), /\(reverse holofoil\)/);
});

test('/pokemon and every Pokemon with cards are in the sitemap, and no other', () => {
  const rows = STATIC.filter((r) => r.path === '/pokemon' || r.path.startsWith('/pokemon/'));
  const want = ['/pokemon', ...species.filter((s) => s.cards.length).map((s) => `/pokemon/${s.slug}`)];
  assert.equal(rows.length, want.length);
  const off = rows.findIndex((r, i) => r.path !== want[i]);
  assert.equal(off, -1, `${rows[off]?.path} where ${want[off]} should be`);
  for (const r of rows) assert.equal(r.lastmod, snapshot.taken, r.path);
  for (const r of rows.slice(1)) assert.deepEqual([r.priority, r.changefreq], ['0.6', 'monthly'], r.path);
});

test('the share pictures cover the same Pokemon with the same card counts', () => {
  const og = read('api/_pokemonOg.json') as Record<string, [string, number]>;
  // Named, not deepEqual: a diff of a thousand rows takes minutes to print.
  const wrong = species.filter((s) => (og[s.slug]?.[1] ?? 0) !== s.cards.length).map((s) => s.slug);
  assert.equal(wrong.length, 0, `run scripts/seo/build-pokemon-og-data.mjs: ${wrong.length} differ, first ${wrong.slice(0, 5).join(', ')}`);
  assert.equal(Object.keys(og).length, species.filter((s) => s.cards.length).length);
});

test('every page has its own title, canonical, h1, link, full card list and valid JSON-LD', () => {
  const titles = new Map<string, string>();
  const descriptions = new Map<string, string>();
  for (const s of species) {
    const html = renderPokemonPage(snapshot, s) as string;
    const url = `https://michi-maker.com/pokemon/${s.slug}`;
    assert.deepEqual(html.match(/<link rel="canonical"[^>]*>/g), [`<link rel="canonical" href="${url}">`], s.slug);

    const title = /<title>([^<]+)<\/title>/.exec(html)?.[1] ?? '';
    assert.ok(title.includes(esc(s.name)), `${s.slug} title: ${title}`);
    assert.ok(!titles.has(title), `${s.slug} and ${titles.get(title)} share a title`);
    titles.set(title, s.slug);
    const description = /<meta name="description" content="([^"]+)"/.exec(html)?.[1] ?? '';
    assert.ok(description, `${s.slug} description`);
    assert.ok(!descriptions.has(description), `${s.slug} and ${descriptions.get(description)} share a description`);
    descriptions.set(description, s.slug);

    const h1 = html.match(/<h1[^>]*>[\s\S]*?<\/h1>/g) ?? [];
    assert.equal(h1.length, 1, `${s.slug} h1`);
    assert.ok(h1[0].includes(esc(s.name)), `${s.slug} h1 names it`);

    const link = `https://michi-maker.com/collect?kind=species&amp;pokemon=${s.slug}&amp;lang=both`;
    if (s.cards.length) assert.ok(html.includes(`href="${link}${s.cameos.length ? '&amp;cameos=1' : ''}"`), `${s.slug} link into the collector`);
    assert.ok(html.includes(`/api/og-pokemon?slug=${s.slug}"`), `${s.slug} share picture`);
    assert.equal(/<meta name="robots"[^>]*noindex/.test(html), s.cards.length === 0, `${s.slug}: only a page with no cards is noindex`);

    const text = textOf(html);
    assert.ok(!/—|&mdash;/.test(html), `${s.slug}: no em dash`);
    assert.doesNotMatch(text, PLAN_WORDS, `${s.slug}: no plan words`);
    assert.doesNotMatch(text, /\bundefined\b|\bNaN\b|\[object/, `${s.slug}: no broken value`);

    const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.ok(ld.length > 0, `${s.slug} JSON-LD`);
    for (const m of ld) assert.doesNotThrow(() => JSON.parse(m[1]), `${s.slug} JSON-LD parses`);

    // Every card's own name and number is in the page, as HTML rather than something a script adds.
    for (const id of [...s.cards, ...s.cameos]) {
      assert.ok(html.includes(esc(cards[id][0])), `${s.slug} lists ${cards[id][0]}`);
      if (cards[id][1]) assert.ok(html.includes(esc(cards[id][1])), `${s.slug} lists number ${cards[id][1]}`);
    }
  }
});

test('a tag team card is on the page of every Pokemon it names', () => {
  const team = Object.keys(cards).filter((id) => /^Blastoise (&|and) Piplup/i.test(cards[id][0]));
  assert.ok(team.length > 0, 'the snapshot holds Blastoise & Piplup GX');
  for (const slug of ['blastoise', 'piplup']) {
    const s = bySlug(slug);
    for (const id of team) assert.ok(s.cards.includes(id), `${slug} lists ${id}`);
    assert.ok((renderPokemonPage(snapshot, s) as string).includes(esc(cards[team[0]][0])), `${slug} page shows it`);
  }
});

test('the facts add up', () => {
  for (const s of species) {
    const f = speciesFacts(snapshot, s);
    assert.equal(f.total, s.cards.length, `${s.slug} total`);
    assert.equal(f.en + f.ja, f.total, `${s.slug} languages`);
    assert.equal(f.cameos, s.cameos.length, `${s.slug} cameos`);
    const prices = f.top.map((id: string) => cards[id][4] as number);
    assert.deepEqual(prices, [...prices].sort((a, b) => b - a), `${s.slug} top cards by price`);
  }
});

test('the index links every Pokemon with cards and has its own canonical', () => {
  const html = renderPokemonIndex(snapshot) as string;
  assert.deepEqual(html.match(/<link rel="canonical"[^>]*>/g), ['<link rel="canonical" href="https://michi-maker.com/pokemon">']);
  const linked = new Set([...html.matchAll(/href="(?:https:\/\/michi-maker\.com)?\/pokemon\/([a-z0-9-]+)"/g)].map((m) => m[1]));
  for (const s of species) if (s.cards.length) assert.ok(linked.has(s.slug), s.slug);
  assert.ok(!/—|&mdash;/.test(html), 'no em dash');
  assert.doesNotMatch(textOf(html), PLAN_WORDS);
});

test('Vercel serves the index, builds the pages, and accepts the build command', () => {
  const plain = vercel.rewrites.filter((r: { has?: unknown }) => !r.has).map((r: { source: string }) => r.source);
  assert.ok(plain.includes('/pokemon') && plain.indexOf('/pokemon') < plain.indexOf('/:path*'));
  assert.ok(vercel.functions['api/og-pokemon.js']);
  // Vercel refuses a buildCommand over 256 characters, so it calls build:web and the steps live there.
  assert.ok(vercel.buildCommand.length <= 256, `${vercel.buildCommand.length} characters`);
  assert.match(vercel.buildCommand, /npm run build:web$/);
  const steps = read('package.json').scripts['build:web'] as string;
  for (const step of ['inject-meta', 'build-seo-data', 'build-home', 'build-set-pages', 'build-pokemon-pages']) {
    assert.ok(steps.includes(`node scripts/${step}.mjs`), step);
  }
});
