import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ALL_MAT_FIELDS, MAT_LOOKS, artWindowStartMat, dexWatermark, drawnMat, lookOf, lookPatch, pageFit, scrimNeed, artTone, AUTO_INK_DARK, AUTO_INK_LIGHT, luminanceUnder, matName, matPalette, matShows, mix, normalizeMatStyle, resolveMatStyle, showsOnceFacts, spreadFits, spreadMinimum, spreadSoftNote, spreadSlice, withAlphaHex, withMatStyle, linesSummary, paperSummary, textSummary } from './matStyle.ts';

test('an empty or bad value is no style', () => {
  assert.equal(normalizeMatStyle(undefined), undefined);
  assert.equal(normalizeMatStyle(null), undefined);
  assert.equal(normalizeMatStyle('x'), undefined);
  assert.equal(normalizeMatStyle([]), undefined);
  assert.equal(normalizeMatStyle({}), undefined);
  assert.equal(normalizeMatStyle({ paper: 'red', ink: 12, font: 'comic', picture: 'ftp://x' }), undefined);
});

test('defaults said out loud are dropped; every field is not stored', () => {
  assert.equal(normalizeMatStyle({ paper: '#111114', ink: '#F2EFE6', font: 'serif', fields: [...ALL_MAT_FIELDS] }), undefined);
});

test('the name option: clean is kept, anything else is as printed, and cleaning uses the species rule', () => {
  assert.deepEqual(normalizeMatStyle({ name: 'clean' }), { name: 'clean' });
  assert.equal(normalizeMatStyle({ name: 'card' }), undefined);
  assert.equal(normalizeMatStyle({ name: 'shout' }), undefined);
  assert.equal(matName({ name: 'clean' }, 'Mega Charizard X ex'), 'Charizard');
  assert.equal(matName({ name: 'clean' }, 'Professor Oak'), 'Professor Oak', 'a trainer keeps its printed name');
  assert.deepEqual(normalizeMatStyle({ name: 'none' }), { name: 'none' });
  assert.equal(matName({ name: 'none' }, 'Mega Charizard X ex'), '', 'None leaves the name off');
  assert.equal(matName(undefined, 'Mega Charizard X ex'), 'Mega Charizard X ex');
  assert.equal(withMatStyle({ name: 'clean', font: 'sans' }, { name: null })?.name, undefined);
});

test('the dropped No. and type line is ignored in a stored style; HP and rarity are fields', () => {
  assert.deepEqual(normalizeMatStyle({ fields: ['sub', 'hp', 'rarity'] }), { fields: ['hp', 'rarity'] });
  assert.equal(ALL_MAT_FIELDS[0], 'hp');
  assert.equal(ALL_MAT_FIELDS[1], 'rarity');
});

test('a spread needs a picture, and clearing the picture clears the spread', () => {
  assert.deepEqual(normalizeMatStyle({ picture: 'https://x/y.png', spread: 'page' }), { picture: 'https://x/y.png', spread: 'page' });
  assert.equal(normalizeMatStyle({ spread: 'page' }), undefined);
  assert.equal(normalizeMatStyle({ picture: 'https://x/y.png', spread: 'binder' })?.spread, undefined);
  assert.equal(withMatStyle({ picture: 'https://x/y.png', spread: 'page' }, { picture: null }), undefined);
});

test('the spread minimum is 300 by 420 a pocket, and a slice is the pocket\'s window onto the grid', () => {
  assert.deepEqual(spreadMinimum(3, 3), { w: 900, h: 1260 });
  assert.equal(spreadFits(900, 1260, 3, 3), true);
  assert.equal(spreadFits(899, 1260, 3, 3), false);
  assert.equal(spreadFits(2000, 2000, 2, 2), true);
  assert.deepEqual(spreadSlice(1, 2, 110, 150, 320, 440), { left: -220, top: -150, width: 320, height: 440 });
  assert.deepEqual(spreadSlice(0, 0, 110, 150, 320, 440), { left: 0, top: 0, width: 320, height: 440 });
});

test('a usable style is kept, lower-cased, fields in the card order', () => {
  assert.deepEqual(normalizeMatStyle({ paper: '#FFFFFF', ink: '#102030', font: 'mono', picture: 'https://x/y.png', fields: ['released', 'set', 'bogus'] }), {
    paper: '#ffffff',
    ink: '#102030',
    font: 'mono',
    picture: 'https://x/y.png',
    fields: ['set', 'released'],
  });
});

test('an empty field list is the name alone and is kept', () => {
  assert.deepEqual(normalizeMatStyle({ fields: [] }), { fields: [] });
  assert.equal(matShows({ fields: [] }, 'set'), false);
  assert.equal(matShows(undefined, 'set'), true);
});

test('withMatStyle merges, null clears, clearing the last field is no style', () => {
  const a = withMatStyle(undefined, { paper: '#ffffff' });
  assert.deepEqual(a, { paper: '#ffffff' });
  const b = withMatStyle(a, { font: 'sans' });
  assert.deepEqual(b, { paper: '#ffffff', font: 'sans' });
  const c = withMatStyle(b, { paper: null, font: null });
  assert.equal(c, undefined);
});

test('a page style replaces the binder style whole', () => {
  assert.deepEqual(resolveMatStyle({ fields: [] }, { paper: '#ffffff' }), { fields: [] });
  assert.deepEqual(resolveMatStyle(null, { paper: '#ffffff' }), { paper: '#ffffff' });
  assert.equal(resolveMatStyle(null, undefined), undefined);
});

test('mix blends toward the paper and the palette follows the ink', () => {
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(mix('#000000', '#ffffff', 0), '#000000');
  assert.equal(mix('#000000', '#ffffff', 2), '#ffffff');
  const p = matPalette({ paper: '#ffffff', ink: '#000000' });
  assert.equal(p.paper, '#ffffff');
  assert.equal(p.ink, '#000000');
  assert.equal(p.font, 'serif');
  assert.equal(p.label, '#808080');
  assert.equal(matPalette(undefined).paper, '#111114');
});

test('the readability options: an outline, a scrim and a following ink; the last two need a picture', () => {
  assert.deepEqual(normalizeMatStyle({ halo: 'thin' }), { halo: 'thin' });
  assert.deepEqual(normalizeMatStyle({ halo: 'wide' }), { halo: 'wide' });
  assert.equal(normalizeMatStyle({ halo: 'glow' }), undefined);
  assert.equal(normalizeMatStyle({ scrim: 0.5, autoInk: true }), undefined, 'nothing to read without a picture');
  assert.deepEqual(normalizeMatStyle({ picture: 'https://x/y.png', scrim: 0.5, autoInk: true }), { picture: 'https://x/y.png', scrim: 0.5, autoInk: true });
  assert.equal(normalizeMatStyle({ picture: 'https://x/y.png', scrim: 0 })?.scrim, undefined, 'a zero scrim is no scrim');
  assert.equal(normalizeMatStyle({ picture: 'https://x/y.png', scrim: 7 })?.scrim, 1, 'clamped');
  assert.equal(normalizeMatStyle({ picture: 'https://x/y.png', scrim: 0.333 })?.scrim, 0.33);
  assert.equal(normalizeMatStyle({ picture: 'https://x/y.png', autoInk: 'yes' })?.autoInk, undefined);
  assert.equal(withMatStyle({ picture: 'https://x/y.png', scrim: 0.5, autoInk: true, halo: 'thin' }, { picture: null })?.scrim, undefined, 'clearing the picture clears the scrim');
  assert.deepEqual(withMatStyle({ picture: 'https://x/y.png', scrim: 0.5, autoInk: true, halo: 'thin' }, { picture: null }), { halo: 'thin' });
});

test('alignment: three sections, a known side each, the dex on the right being the default', () => {
  assert.deepEqual(normalizeMatStyle({ align: { name: 'center', rows: 'left', dex: 'left' } }), { align: { name: 'center', rows: 'left', dex: 'left' } });
  assert.equal(normalizeMatStyle({ align: { dex: 'right' } }), undefined);
  assert.equal(normalizeMatStyle({ align: { name: 'middle' } }), undefined);
  assert.equal(normalizeMatStyle({ align: 'center' }), undefined);
  const a = withMatStyle(undefined, { align: { name: 'center' } });
  assert.deepEqual(a, { align: { name: 'center' } });
  const b = withMatStyle(a, { align: { rows: 'right' } });
  assert.deepEqual(b, { align: { name: 'center', rows: 'right' } }, 'sections merge');
  const c = withMatStyle(b, { align: { name: null } });
  assert.deepEqual(c, { align: { rows: 'right' } });
  assert.equal(withMatStyle(c, { align: null }), undefined, 'the whole alignment cleared');
});

test('the palette: the wide outline sets the small lines in full ink; a following ink reads the brightness', () => {
  const wide = matPalette({ paper: '#ffffff', ink: '#000000', halo: 'wide' });
  assert.equal(wide.label, '#000000');
  assert.equal(wide.rule, '#000000');
  assert.equal(wide.halo, 'wide');
  assert.equal(wide.ground, '#ffffff');
  assert.equal(matPalette({ paper: '#ffffff', ink: '#000000', halo: 'thin' }).label, '#808080', 'the thin outline keeps the cuts');
  const auto = { picture: 'https://x/y.png', autoInk: true as const, ink: '#ff0000' };
  assert.equal(matPalette(auto).ink, '#ff0000', 'no reading yet: the chosen ink');
  assert.equal(matPalette(auto, 0.8).ink, AUTO_INK_DARK, 'a bright slice takes dark ink');
  assert.equal(matPalette(auto, 0.8).ground, AUTO_INK_LIGHT);
  assert.equal(matPalette(auto, 0.2).ink, AUTO_INK_LIGHT, 'a dark slice takes light ink');
  assert.equal(matPalette(auto, 0.2).ground, AUTO_INK_DARK);
  assert.equal(matPalette({ ink: '#ff0000' }, 0.8).ink, '#ff0000', 'without the option the reading is ignored');
  assert.equal(matPalette({ picture: 'https://x/y.png', scrim: 0.5 }).scrim, 0.5);
  assert.equal(matPalette(undefined).scrim, 0);
  assert.equal(withAlphaHex('#ffffff', 0.5), '#ffffff80');
  assert.equal(withAlphaHex('#ffffff', 0), '#ffffff00');
});

test('luminanceUnder reads the picture where the text is, through the cover fit', () => {
  // A 4 by 2 picture, black on the left half, white on the right, as a 4 by 2 grid.
  const sample = { pw: 400, ph: 200, lw: 4, lh: 2, data: [0, 0, 255, 255, 0, 0, 255, 255] };
  // Cover-fitted into a 200 by 200 box: scaled to 400 by 200 and centred, so the box sees the middle.
  assert.equal(luminanceUnder(sample, { width: 200, height: 200 }, { left: 0, top: 0, width: 100, height: 200 }), 0, 'the left of the box is the dark half');
  assert.equal(luminanceUnder(sample, { width: 200, height: 200 }, { left: 100, top: 0, width: 100, height: 200 }), 1, 'the right of the box is the light half');
  assert.equal(luminanceUnder(sample, { width: 200, height: 200 }, { left: 0, top: 0, width: 200, height: 200 }), 0.5);
  // A page-wide spread: the box is the grid and the rect is one pocket's text block.
  assert.equal(luminanceUnder(sample, { width: 400, height: 200 }, { left: 300, top: 100, width: 100, height: 100 }), 1);
  assert.equal(luminanceUnder(sample, { width: 400, height: 200 }, { left: 900, top: 0, width: 10, height: 10 }), 0.5, 'off the picture reads as middle grey');
  assert.equal(luminanceUnder({ pw: 0, ph: 0, lw: 0, lh: 0, data: [] }, { width: 1, height: 1 }, { left: 0, top: 0, width: 1, height: 1 }), 0.5);
});

test('MIC-092: a small picture may stretch to fill, with a soft note instead of a refusal', () => {
  assert.equal(spreadSoftNote(1200, 1260, 3, 4), null);
  assert.equal(spreadSoftNote(0, 0, 3, 4), null);
  assert.equal(spreadSoftNote(1024, 1536, 3, 4), 'This picture is 1024\u00d71536. A 3\u00d74 page looks sharpest at 1200\u00d71260 or more, so stretched to fill it may look a little soft.');
  assert.doesNotMatch(spreadSoftNote(1024, 1536, 3, 4) ?? '', /\u2014/);
});

test('the closed groups say what they are set to (MIC-092)', () => {
  assert.equal(paperSummary(undefined), 'Black');
  assert.equal(paperSummary({ paper: '#224466' }), '#224466');
  assert.equal(paperSummary({ picture: 'https://x/y.jpg', spread: 'page' }, 'Rainbow'), 'Rainbow, whole page');
  assert.equal(paperSummary({ picture: 'https://x/y.jpg' }), 'Your picture, each card');
  assert.equal(textSummary(undefined), 'Serif, as printed');
  assert.equal(textSummary({ font: 'mono', name: 'clean' }), 'Mono, species only');
  assert.equal(linesSummary(undefined), '8 of 8, stock layout');
  assert.equal(linesSummary({ fields: [], align: { rows: 'left' } }), '0 of 8, own layout');
  // The name's side is a Text setting, so it does not change what Lines says.
  assert.equal(linesSummary({ align: { name: 'left' } }), '8 of 8, stock layout');
});

// ── MIC-108: looks, the scrim per pocket, the readable dex ──────────────────────────────────
const withMat = withMatStyle;
const palette = matPalette;

const PIC = 'https://example.com/sunset.jpg';
const SUN = 'https://example.com/preset-sunset.jpg';

test('Daylight and Midnight: one picture across the page, shared facts once; they read back as themselves', () => {
  const day = withMat({ picture: PIC }, lookPatch('daylight', { picture: PIC }));
  assert.deepEqual(day, { picture: PIC, spread: 'page', paper: '#f6f3ea', ink: '#111114', scrim: 0.5, adapt: true, legible: true, onceFacts: true });
  assert.equal(lookOf(day), 'daylight');
  const night = withMat(day, lookPatch('midnight', day));
  assert.equal(night?.paper, undefined, 'the stock black paper is not stored');
  assert.equal(night?.ink, '#f6f3ea');
  assert.equal(lookOf(night), 'midnight');
});

test('a look with no picture yet uses the preset it is handed; one with a picture keeps it', () => {
  assert.equal(withMat(undefined, lookPatch('daylight', undefined, SUN))?.picture, SUN);
  assert.equal(withMat({ picture: PIC }, lookPatch('midnight', { picture: PIC }, SUN))?.picture, PIC);
});

test('Paper puts the picture away without losing it, and Daylight brings it back', () => {
  const paper = withMat({ picture: PIC, spread: 'page', scrim: 0.5 }, lookPatch('paper', { picture: PIC }));
  assert.equal(paper?.picture, PIC);
  assert.equal(paper?.pictureOff, true);
  assert.equal(lookOf(paper), 'paper');
  assert.equal(drawnMat(paper)?.picture, undefined, 'nothing pictured is drawn');
  assert.equal(palette(paper).picture, undefined);
  assert.equal(palette(paper).scrim, 0);
  const back = withMat(paper, lookPatch('daylight', paper));
  assert.equal(back?.picture, PIC);
  assert.equal(back?.pictureOff, undefined);
});

test('a page saved with the removed Gallery look opens as the stock layout, its other settings kept', () => {
  assert.deepEqual(normalizeMatStyle({ picture: PIC, ink: '#123456', fields: ['set', 'number'], compact: true, legible: true }), { picture: PIC, ink: '#123456', fields: ['set', 'number'], legible: true });
  assert.equal(MAT_LOOKS.some((l) => l.label === 'Gallery'), false);
});

test('saved pages keep their look: no adapt, the one scrim and the faint watermark', () => {
  const saved = { picture: PIC, scrim: 0.5, paper: '#f6f3ea', ink: '#111114' };
  const p = palette(saved, 0.1, pageFit({ ...saved, adapt: true }, [0.05], [0.9]));
  assert.equal(p.scrim, 0.5);
  assert.equal(lookOf(saved), undefined);
});

test('one scrim for the whole page, from the hardest pocket, capped so the picture shows (owner 2026-12-25)', () => {
  const day = { paper: '#f6f3ea', ink: '#111114', picture: PIC, scrim: 0.5, spread: 'page' as const, adapt: true as const };
  assert.deepEqual(pageFit(day, [0.9, 0.95], [0.9]).scrim, 0.5, 'light patches keep the look strength');
  const f = pageFit({ ...day, scrim: 0.2 }, [0.9, 0.05, 0.6], [0.5]);
  assert.equal(f.scrim, 0.35, 'never more than the lift over the look');
  assert.equal(f.halo, 'thin', 'and every pocket is outlined instead');
  const mid = pageFit({ ...day, scrim: 0.3 }, [0.9, 0.25], [0.5]);
  assert.ok(mid.scrim > 0.3 && mid.scrim <= 0.45 && !mid.halo, `enough scrim, no outline: ${mid.scrim}`);
  assert.equal(scrimNeed(0.1, '#f6f3ea', '#111114'), 0, 'white ink on a dark patch needs nothing');
});

test('every pocket gets the same palette from one page fit', () => {
  const day = { paper: '#f6f3ea', ink: '#111114', picture: PIC, scrim: 0.2, spread: 'page' as const, adapt: true as const };
  const fit = pageFit(day, [0.05, 0.95], [0.5, 0.9]);
  assert.deepEqual(palette(day, 0.05, fit), palette(day, 0.95, fit));
  assert.equal(palette({ ...day, halo: 'wide' }, 0.05, fit).halo, 'wide', 'a chosen outline wins');
});

test('the dex watermark stands out on a pale patch and stays faint where it already shows', () => {
  const pale = dexWatermark('#111114', '#f6f3ea', 0.95);
  const usual = '#' + [0x11, 0x11, 0x14].map((v, i) => Math.round(v + ([0xf6, 0xf3, 0xea][i] - v) * 0.94).toString(16).padStart(2, '0')).join('');
  assert.notEqual(pale, usual);
  assert.equal(dexWatermark('#111114', '#f6f3ea', 0.3), usual);
});

test('Match the art: the paper follows the art, colourful pixels first, and the ink reads on it (MIC-108)', () => {
  const lum = (h: string) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  // Half bright orange, half grey sky: the paper leans orange.
  const px = [...Array(50)].flatMap(() => [240, 120, 30]).concat([...Array(50)].flatMap(() => [128, 128, 128]));
  const t = artTone(px)!;
  assert.ok(parseInt(t.paper.slice(1, 3), 16) > parseInt(t.paper.slice(5, 7), 16) + 30, `orange paper: ${t.paper}`);
  for (const c of [[240, 120, 30], [20, 30, 90], [250, 250, 245], [10, 10, 10], [60, 160, 60]]) {
    const tone = artTone([...Array(10)].flatMap(() => c))!;
    assert.ok(ratio(tone.paper, tone.ink) >= 7, `${c} ${tone.paper} on ${tone.ink}: ${ratio(tone.paper, tone.ink).toFixed(1)}`);
  }
  assert.equal(artTone([]), undefined);
  const m = withMat({ picture: PIC }, lookPatch('match', { picture: PIC }));
  assert.equal(lookOf(m), 'match');
  assert.equal(palette(m, undefined, undefined, t).paper, t.paper);
});

// MIC-115 (MIC-113 before it): turning the art window on starts on Plain only when no mat was chosen yet.
test('the art window starts on Plain when nothing is chosen yet', () => {
  for (const none of [undefined, null, {}]) {
    const mat = artWindowStartMat(none);
    assert.equal(lookOf(mat), 'paper');
    assert.equal(mat?.picture, undefined);
  }
});

test('a look or a setting already chosen is never overwritten by the art window start', () => {
  // A page that got Daylight from MIC-113's start keeps it.
  const daylight = withMatStyle(undefined, lookPatch('daylight', undefined, 'https://x/sunset.jpg'));
  assert.equal(artWindowStartMat(daylight), undefined);
  assert.equal(artWindowStartMat(withMatStyle(undefined, lookPatch('midnight', undefined, 'https://x/p.jpg'))), undefined);
  assert.equal(artWindowStartMat(withMatStyle(undefined, lookPatch('match', undefined))), undefined);
  assert.equal(artWindowStartMat({ paper: '#ff0000' }), undefined);
});

test('Match the art shows the shared facts once, like Daylight, Midnight and Plain (MIC-124)', () => {
  for (const look of ['match', 'paper', 'daylight', 'midnight'] as const) {
    assert.equal(showsOnceFacts(withMatStyle(undefined, lookPatch(look, { picture: PIC }))), true, look);
  }
  // A page saved with Match the art before MIC-124 carries no onceFacts flag, and shows them once too.
  assert.equal(showsOnceFacts({ match: true }), true);
  assert.equal(showsOnceFacts({ paper: '#ff0000' }), false);
  assert.equal(showsOnceFacts(undefined), false);
});
