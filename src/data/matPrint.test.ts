import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MAT_UNIT_H, MAT_UNIT_W, matSlice, pictureRect, printFace, printPalettes, scrimTop } from './matPrint.ts';
import { LOOK_BLACK, LOOK_CREAM, MIDNIGHT_SCRIM, lookPatch, withMatStyle, type LuminanceSample, type MatStyle } from './matStyle.ts';
import { POCKET_GAP_RATIO } from './binderLayout.ts';

const PIC = 'https://x/sunset.jpg';
const look = (id: Parameters<typeof lookPatch>[0], picture?: string) => withMatStyle(undefined, lookPatch(id, undefined, picture));
/** A picture whose top half is `top` and bottom half `bottom` (0..255 grey). */
const halves = (top: number, bottom: number): LuminanceSample => {
  const lw = 8, lh = 8;
  const data = new Uint8Array(lw * lh).map((_, i) => (Math.floor(i / lw) < lh / 2 ? top : bottom));
  return { pw: 800, ph: 800, lw, lh, data };
};
const nine = Array.from({ length: 9 }, (_, i) => ({ row: Math.floor(i / 3), col: i % 3, rows: 3, cols: 3 }));

test('Plain prints cream paper and black text with no picture and no scrim', () => {
  const [p] = printPalettes(look('paper'), null, [undefined], [undefined]);
  assert.equal(p.paper, LOOK_CREAM);
  assert.equal(p.ink, LOOK_BLACK);
  assert.equal(p.picture, undefined);
  assert.equal(p.scrim, 0);
  assert.equal(matSlice(look('paper'), nine[4]), undefined);
});

test('Daylight across the page: each mat its own slice of one picture, one even scrim, black text', () => {
  const day = look('daylight', PIC);
  const slices = nine.map((s) => matSlice(day, s));
  const gap = MAT_UNIT_W * POCKET_GAP_RATIO;
  assert.deepEqual(slices[0], { left: 0, top: 0, width: MAT_UNIT_W * 3 + gap * 2, height: MAT_UNIT_H * 3 + gap * 2 });
  assert.equal(slices[5]!.left, -2 * (MAT_UNIT_W + gap));
  assert.equal(slices[5]!.top, -1 * (MAT_UNIT_H + gap));
  const pals = printPalettes(day, halves(230, 40), slices, []);
  assert.equal(pals.length, 9);
  assert.equal(new Set(pals.map((p) => p.scrim)).size, 1, 'one scrim for the whole page');
  assert.ok(pals[0].scrim >= 0.5);
  assert.ok(pals.every((p) => p.ink === LOOK_BLACK && p.picture === PIC));
});

test('Midnight prints white text over a dark scrim', () => {
  const [p] = printPalettes(look('midnight', PIC), halves(120, 120), [undefined], []);
  assert.equal(p.ink, LOOK_CREAM);
  assert.ok(p.scrim >= MIDNIGHT_SCRIM);
});

test('a picture worn on each card covers that card; one across the page covers the whole grid', () => {
  const each: MatStyle = { picture: PIC, paper: '#ffffff' };
  assert.equal(matSlice(each, nine[4]), undefined);
  // A wide picture on one card: as tall as the card, centred, overhanging both sides.
  const r = pictureRect(1600, 800, undefined);
  assert.ok(Math.abs(r.height - MAT_UNIT_H) < 1e-9);
  assert.ok(r.left < 0 && Math.abs(r.left + r.width / 2 - MAT_UNIT_W / 2) < 1e-9);
  // Page art is a picture worn across the page: the slice is the grid box, the picture covers it.
  const art: MatStyle = { picture: 'https://x/page-art.png', spread: 'page' };
  const sl = matSlice(art, nine[8])!;
  const g = pictureRect(sl.width, sl.height, sl);
  for (const k of ['left', 'top', 'width', 'height'] as const) assert.ok(Math.abs(g[k] - sl[k]) < 1e-9, 'a picture of the grid\u2019s own shape lies exactly on it');
});

test('a picture someone put away (Plain over a picture) prints no picture', () => {
  const plainOver = withMatStyle({ picture: PIC, spread: 'page', scrim: 0.5 }, lookPatch('paper', { picture: PIC }));
  assert.equal(matSlice(plainOver, nine[0]), undefined);
  const [p] = printPalettes(plainOver, halves(200, 200), [undefined], []);
  assert.equal(p.picture, undefined);
  assert.equal(p.scrim, 0);
});

test('Match the art gives each mat its own card\u2019s paper and ink', () => {
  const match = look('match');
  const pals = printPalettes(match, null, [undefined, undefined], [{ paper: '#f0c0a0', ink: '#111114' }, { paper: '#203040', ink: '#f6f3ea' }]);
  assert.deepEqual(pals.map((p) => [p.paper, p.ink]), [['#f0c0a0', '#111114'], ['#203040', '#f6f3ea']]);
});

test('a hand-made mat prints its own paper, ink, face, outline and scrim', () => {
  const mine: MatStyle = { paper: '#123456', ink: '#fedcba', font: 'mono', halo: 'wide', picture: PIC, scrim: 0.3 };
  const [p] = printPalettes(mine, null, [undefined], []);
  assert.equal(p.paper, '#123456');
  assert.equal(p.ink, '#fedcba');
  assert.equal(p.halo, 'wide');
  assert.equal(p.scrim, 0.3);
  assert.equal(printFace(p.font), 'courier');
  assert.equal(printFace('serif'), 'times');
  assert.equal(printFace('sans'), 'helvetica');
  assert.equal(printFace('rounded'), 'helvetica');
});

test('an ink that follows the picture reads each mat\u2019s own slice', () => {
  const follow: MatStyle = { picture: PIC, spread: 'page', autoInk: true };
  // Top row over a bright top half, bottom row over a dark bottom half.
  const slices = nine.map((s) => matSlice(follow, s));
  const pals = printPalettes(follow, halves(240, 20), slices, []);
  assert.notEqual(pals[0].ink, pals[8].ink);
});

test('the scrim starts at the foot of the hole', () => {
  assert.equal(scrimTop(0.5), MAT_UNIT_H / 2);
  assert.equal(scrimTop(2), MAT_UNIT_H);
});
