import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { DemoBinder, DemoSlot } from './binderTypes.ts';
import { ART_FULL_RECT, ART_WINDOW } from './artView.ts';
import { type CardMeta, collectFillTiles, describeDownload, describeFiles, type MatTile } from './placeholderPdf.ts';

const META: Record<string, CardMeta> = {
  w1: { name: 'Wartortle', setName: 'Pokemon GO', number: '016/078', types: ['Water'], stage: 'Stage 1', seriesId: 'Sword & Shield', illustrator: 'kurumitsu', releaseDate: '2022-07-01', hp: 90, rarity: 'Uncommon' },
  w2: { name: 'Tentacool', setName: 'SV151', number: '072/165', types: ['Water'], stage: 'Basic', seriesId: 'Scarlet & Violet', illustrator: 'miki kudo', releaseDate: '2023-09-22' },
  full: { name: 'Oshawott', setName: 'Brilliant Stars', number: '105/086', types: ['Water'], stage: 'Basic', fullArt: true, fullArtKind: 'illustration_rare', releaseDate: '2022-02-25' },
  full2: { name: 'Sprigatito', setName: 'Promo', number: '001', types: ['Grass'], stage: 'Basic', fullArtKind: 'illustration_rare', releaseDate: '2023-01-01' },
};
const cards = { getCard: (id: string) => META[id] };

const slot = (id: string, row: number, col: number, extra: Partial<DemoSlot> = {}): DemoSlot => ({ id: `s-${id}-${row}${col}`, row, col, rowSpan: 1, colSpan: 1, type: 'card', cardId: id, ...extra });

function binder(pages: DemoBinder['pages']): DemoBinder {
  return { id: 'b', title: 'Mats', layoutStyle: 'freeform', isExample: false, pages };
}

test('mats are off unless asked for, and print nothing for a page in the card view', () => {
  const b = binder([
    { id: 'p1', rows: 3, cols: 3, artView: 'window', slots: [slot('w1', 0, 0), slot('w2', 0, 1)] },
    { id: 'p2', rows: 3, cols: 3, slots: [slot('w1', 0, 0)] },
  ]);
  assert.equal(collectFillTiles(b, cards).counts.mats, 0);
  assert.equal(collectFillTiles(b, cards).counts.matColor, undefined);
  const { tiles, counts } = collectFillTiles(b, cards, undefined, 'black');
  assert.equal(counts.mats, 2, 'only the window page gets mats');
  assert.equal(counts.matColor, 'black');
  assert.equal(counts.cards, 3, 'the placeholders still print for every pocket');
  const mats = tiles.filter((t): t is MatTile => t.kind === 'mat');
  assert.deepEqual(mats.map((m) => [m.page, m.row, m.col, m.cut, m.color]), [[1, 1, 1, ART_WINDOW, 'black'], [1, 1, 2, ART_WINDOW, 'black']]);
  assert.equal(mats[0].name, 'Wartortle');
  assert.equal(mats[0].hp, '90 HP');
  assert.equal(mats[0].rarity, 'Uncommon');
  assert.equal(mats[0].dex, '008');
  assert.deepEqual(mats[0].rows.map((r) => r.label), ['Series', 'Set', 'Number', 'Illustrator', 'Released']);
  assert.equal(mats[0].rows[4].value, 'Jul 2022');
});

test('a full-art card on a window page keeps no mat; a jumbo gets none; an unknown card gets a plain mat', () => {
  const b = binder([
    { id: 'p1', rows: 3, cols: 3, artView: 'window', slots: [slot('full', 0, 0), slot('w1', 0, 1, { rowSpan: 2, colSpan: 2 }), slot('zzz', 2, 0)] },
  ]);
  const { tiles, counts } = collectFillTiles(b, cards, undefined, 'white');
  assert.equal(counts.mats, 1);
  const [m] = tiles.filter((t): t is MatTile => t.kind === 'mat');
  assert.equal(m.name, 'Unknown card');
  assert.equal(m.color, 'white');
});

test('a connected page is cut as the sheet is: inside the border when every card is full art, else the window', () => {
  const full = binder([{ id: 'p1', rows: 3, cols: 3, artView: 'connected', slots: [slot('full', 0, 0), slot('full2', 0, 1)] }]);
  const mixed = binder([{ id: 'p1', rows: 3, cols: 3, artView: 'connected', slots: [slot('full', 0, 0), slot('w1', 0, 1)] }]);
  const cutsOf = (b: DemoBinder) => collectFillTiles(b, cards, undefined, 'black').tiles.filter((t): t is MatTile => t.kind === 'mat').map((m) => m.cut);
  assert.deepEqual(cutsOf(full), [ART_FULL_RECT, ART_FULL_RECT]);
  assert.deepEqual(cutsOf(mixed), [ART_WINDOW, ART_WINDOW]);
});

test('mats pack nine a sheet in their own file and count toward the total', () => {
  const slots: DemoSlot[] = [];
  for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) slots.push(slot(c % 2 ? 'w1' : 'w2', r, c));
  const b = binder([
    { id: 'p1', rows: 3, cols: 3, artView: 'window', slots },
    { id: 'p2', rows: 3, cols: 3, artView: 'window', slots: slots.slice(0, 3) },
  ]);
  const { counts } = collectFillTiles(b, cards, undefined, 'black');
  assert.equal(counts.mats, 12);
  assert.equal(counts.art, 0);
  assert.equal(counts.artSheets, 0, 'no art, so no art file');
  // Twelve mats: four rows of three, three rows to a sheet.
  assert.equal(counts.matSheets, 2);
  assert.equal(counts.placeholderSheets, 2);
  assert.equal(counts.sheets, 4);
});

test('the mats are their own PDF, after the art and before the instructions', async () => {
  const { buildFillSheetPdfs } = await import('./placeholderPdf.ts');
  const b = binder([{ id: 'p1', rows: 3, cols: 3, artView: 'window', slots: [slot('w1', 0, 0), slot('w2', 0, 1)] }]);
  const files = await buildFillSheetPdfs(b, cards, { mats: 'white' });
  assert.deepEqual(files.map((f) => f.section), ['placeholders', 'mats', 'instructions']);
  assert.equal(files[1].pieces, 2);
  assert.equal(files[1].sheets, 1);
});

test('the download is described file by file from the counts, and the read-me comes last', () => {
  const art = slot('art', 1, 0, { type: 'artwork', cardId: undefined, imageUrl: 'https://x/a.png' });
  const b = binder([{ id: 'p1', rows: 3, cols: 3, artView: 'window', slots: [slot('w1', 0, 0), slot('w2', 0, 1), art] }]);
  const files = describeFiles(collectFillTiles(b, cards, undefined, 'black').counts);
  assert.deepEqual(files.map((f) => f.section), ['placeholders', 'art', 'mats', 'instructions']);
  assert.equal(files[2].paper, 'matte photo paper');
  assert.equal(files[3].size, '1 page');
  assert.equal(describeDownload(files), '4 PDFs in one zip: placeholders, art, mats and a read-me');
  const noMats = describeFiles(collectFillTiles(b, cards).counts);
  assert.deepEqual(noMats.map((f) => f.section), ['placeholders', 'art', 'instructions']);
  assert.equal(describeFiles(collectFillTiles(binder([]), cards).counts).length, 0);
  assert.equal(describeDownload([]), 'Nothing to print');
});

test('mats follow the art view at every level: the binder, a page saying card, a pocket saying window or card', () => {
  const windowed = { ...binder([
    { id: 'p1', rows: 3, cols: 3, slots: [slot('w1', 0, 0), slot('w2', 0, 1)] },
    { id: 'p2', rows: 3, cols: 3, artView: 'card', slots: [slot('w1', 0, 0)] },
  ]), pageStyle: { artView: 'window' as const } };
  const { tiles, counts } = collectFillTiles(windowed, cards, undefined, 'black');
  assert.equal(counts.mats, 2, 'the binder-wide window mats every pocket of the plain page; the page that says card gets none');
  assert.deepEqual(tiles.filter((t): t is MatTile => t.kind === 'mat').map((m) => m.page), [1, 1]);
  const pockets = binder([
    { id: 'p1', rows: 3, cols: 3, slots: [slot('w1', 0, 0, { artView: 'window' }), slot('w2', 0, 1)] },
    { id: 'p2', rows: 3, cols: 3, artView: 'window', slots: [slot('w1', 0, 0, { artView: 'card' }), slot('w2', 0, 1)] },
  ]);
  const mats = collectFillTiles(pockets, cards, undefined, 'white').tiles.filter((t): t is MatTile => t.kind === 'mat');
  assert.deepEqual(mats.map((m) => [m.page, m.col]), [[1, 1], [2, 2]], 'one windowed pocket on a plain page, one whole card kept on a windowed page');
});

test('a mat prints the lines its page shows', () => {
  const b = binder([{ id: 'p1', rows: 3, cols: 3, artView: 'window', mat: { fields: ['set', 'number'] }, slots: [slot('w1', 0, 0)] }]);
  const [m] = collectFillTiles(b, cards, undefined, 'white').tiles.filter((t): t is MatTile => t.kind === 'mat');
  assert.equal(m.name, 'Wartortle');
  assert.deepEqual([m.hp, m.rarity, m.dex, m.rows.map((r) => r.label)], ['', '', '', ['Set', 'Number']]);
  const some = binder([{ id: 'p1', rows: 3, cols: 3, artView: 'window', mat: { fields: ['hp', 'set'] }, slots: [slot('w1', 0, 0)] }]);
  const [n] = collectFillTiles(some, cards, undefined, 'white').tiles.filter((t): t is MatTile => t.kind === 'mat');
  assert.deepEqual([n.hp, n.rarity, n.rows.map((r) => r.label)], ['90 HP', '', ['Set']]);
});

// MIC-114: mats drawn as the screen draws them.
test('look mats carry the page style, where each pocket sits, and its card', () => {
  const day = { picture: 'https://x/p.jpg', spread: 'page' as const, adapt: true as const, scrim: 0.5 };
  const b = binder([{ id: 'p1', rows: 3, cols: 3, artView: 'window', mat: day, slots: [slot('w1', 0, 0), slot('w2', 1, 2)] }]);
  const mats = collectFillTiles(b, cards, undefined, 'look').tiles.filter((t): t is MatTile => t.kind === 'mat');
  assert.equal(mats.length, 2);
  assert.deepEqual(mats.map((m) => m.spot), [{ row: 0, col: 0, rows: 3, cols: 3 }, { row: 1, col: 2, rows: 3, cols: 3 }]);
  assert.deepEqual(mats.map((m) => m.cardId), ['w1', 'w2']);
  assert.equal(mats[0].style, day);
  assert.equal(describeFiles(collectFillTiles(b, cards, undefined, 'look').counts).find((f) => f.section === 'mats')?.paper, 'matte photo paper');
});

test('look mats ask for their pictures page by page and embed what comes back', async () => {
  const { buildFillSheetPdfs } = await import('./placeholderPdf.ts');
  const { matPalette } = await import('./matStyle.ts');
  const day = { picture: 'https://x/p.jpg', spread: 'page' as const };
  const plain = { paper: '#f6f3ea', ink: '#111114' };
  const b = binder([
    { id: 'p1', rows: 3, cols: 3, artView: 'window', mat: day, slots: [slot('w1', 0, 0), slot('w2', 0, 1)] },
    { id: 'p2', rows: 2, cols: 2, artView: 'window', mat: plain, slots: [slot('w1', 1, 1)] },
  ]);
  // A 1x1 white JPEG stands in for the browser's backdrop.
  const jpg = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=', 'base64'));
  const calls: { style: unknown; spots: unknown[] }[] = [];
  const files = await buildFillSheetPdfs(b, cards, {
    mats: 'look',
    matArt: async (style, mats) => {
      calls.push({ style, spots: mats.map((m) => m.spot) });
      return mats.map(() => ({ palette: matPalette(style), backdrop: style === day ? { bytes: jpg, kind: 'jpg' as const, width: 1, height: 1 } : null }));
    },
  });
  assert.equal(calls.length, 2, 'one call a page');
  assert.equal(calls[0].style, day);
  assert.deepEqual(calls[1].spots, [{ row: 1, col: 1, rows: 2, cols: 2 }]);
  const matsFile = files.find((f) => f.section === 'mats')!;
  assert.equal(matsFile.pieces, 3);
  assert.ok(Buffer.from(matsFile.bytes).toString('latin1').includes('/DCTDecode'), 'the picture is in the file');
  // Without a picture maker (a phone, a test) the file still builds, in the look's colours.
  const flat = await buildFillSheetPdfs(b, cards, { mats: 'look' });
  assert.ok(!Buffer.from(flat.find((f) => f.section === 'mats')!.bytes).toString('latin1').includes('/DCTDecode'));
});

test('a page that shows its shared facts once prints each mat without them, and the line once', () => {
  const META2 = { ...META, w3: { ...META.w1, name: 'Squirtle', number: '015/078', hp: 60 } };
  const c2 = { getCard: (id: string) => META2[id as keyof typeof META2] };
  const once = { paper: '#f6f3ea', ink: '#111114', onceFacts: true as const };
  const b = binder([{ id: 'p1', rows: 3, cols: 3, artView: 'window', mat: once, slots: [slot('w1', 0, 0), slot('w3', 0, 1)] }]);
  const mats = collectFillTiles(b, c2, undefined, 'look').tiles.filter((t): t is MatTile => t.kind === 'mat');
  const labels = mats[0].rows.map((r) => r.label.toLowerCase());
  assert.ok(!labels.some((l) => l.includes('set')), 'the shared set row is off the mat');
  assert.ok(labels.some((l) => l.includes('number')), 'the card\u2019s own number stays');
  assert.match(mats[0].pageLine ?? '', /Pokemon GO/);
  // The plain mats of 2026-10-26 keep every row.
  const plain = collectFillTiles(b, c2, undefined, 'black').tiles.filter((t): t is MatTile => t.kind === 'mat');
  assert.ok(plain[0].rows.length > mats[0].rows.length);
});

test('every page with a title, description or shared facts gets a label for the tape-in sheet (MIC-125)', () => {
  const META2 = { ...META, w3: { ...META.w1, name: 'Squirtle', number: '015/078', hp: 60 } };
  const c2 = { getCard: (id: string) => META2[id as keyof typeof META2] };
  const once = { paper: '#f6f3ea', ink: '#111114', onceFacts: true as const };
  const b = binder([
    { id: 'p1', rows: 3, cols: 3, artView: 'window', mat: once, title: 'Tide pools', description: 'Water types at the beach.', slots: [slot('w1', 0, 0), slot('w3', 0, 1)] },
    { id: 'p2', rows: 3, cols: 3, slots: [slot('w1', 0, 0)] },
  ]);
  const { labels } = collectFillTiles(b, c2);
  assert.equal(labels.length, 1, 'a page with nothing to say gets no rectangle');
  assert.equal(labels[0].title, 'Tide pools');
  assert.equal(labels[0].description, 'Water types at the beach.');
  assert.match(labels[0].facts, /Pokemon GO/);
});
