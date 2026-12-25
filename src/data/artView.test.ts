import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  GALLERY_ASPECT,
  onceAspect,
  sharedLabels,
  ART_FULL_GAP_OVER_W,
  ART_FULL_H_OVER_W,
  ART_FULL_TRIM,
  ART_VIEWS,
  ART_WINDOW,
  ART_WINDOW_H_OVER_W,
  cardFrame,
  connectedCellAspect,
  connectedCut,
  FULL_CUT,
  fullArtPlacement,
  intersect,
  nameFit,
  NAME_MIN_SCALE,
  isFullArtCard,
  normalizeArtView,
  normalizeFrames,
  placement,
  rectAspect,
  releasedLabel, stockCardText,
  WINDOW_CUT,
  windowPlacement,
  type FrameTable,
} from './artView.ts';

test('the column is read as a view or nothing', () => {
  assert.equal(normalizeArtView('window'), 'window');
  assert.equal(normalizeArtView('connected'), 'connected');
  assert.equal(normalizeArtView(null), undefined);
  assert.equal(normalizeArtView('stretch'), undefined);
  assert.equal(normalizeArtView(3), undefined);
});

test('every view the picker offers is one the column accepts, plus the plain card', () => {
  assert.deepEqual(ART_VIEWS.map((v) => v.id), ['card', 'window', 'connected']);
  for (const v of ART_VIEWS) assert.ok(v.label && v.blurb, `${v.id} needs a label and a blurb`);
});

test('the window is inside the card and wider than it is tall', () => {
  assert.ok(ART_WINDOW.x0 > 0 && ART_WINDOW.x1 < 1 && ART_WINDOW.y0 > 0 && ART_WINDOW.y1 < 1);
  assert.ok(ART_WINDOW.x1 > ART_WINDOW.x0 && ART_WINDOW.y1 > ART_WINDOW.y0);
  // Measured: about 0.60. A number far from that means someone changed the window and not the test.
  assert.ok(ART_WINDOW_H_OVER_W > 0.55 && ART_WINDOW_H_OVER_W < 0.65, `got ${ART_WINDOW_H_OVER_W}`);
});

test('the placement puts the window exactly over the box', () => {
  const box = 200;
  const p = windowPlacement(box);
  // The window's left edge lands on the box's left edge, and its right edge on the box's right.
  assert.ok(Math.abs(p.left + ART_WINDOW.x0 * p.width) < 1e-9);
  assert.ok(Math.abs(p.left + ART_WINDOW.x1 * p.width - box) < 1e-9);
  // Same for the top: the window's top lands on the box's top, and its height is the aspect's.
  assert.ok(Math.abs(p.top + ART_WINDOW.y0 * p.height) < 1e-9);
  assert.ok(Math.abs(p.top + ART_WINDOW.y1 * p.height - box * ART_WINDOW_H_OVER_W) < 1e-9);
  // The picture itself keeps the card's own proportions: no rescaling in one direction only.
  assert.ok(Math.abs(p.height / p.width - 88 / 63) < 1e-9);
});

test('full art is the catalogue flag first, then the kind', () => {
  assert.equal(isFullArtCard({ fullArt: true, fullArtKind: '' }), true);
  assert.equal(isFullArtCard({ fullArtKind: 'illustration_rare' }), true);
  assert.equal(isFullArtCard({ fullArtKind: 'double_rare' }), true);
  assert.equal(isFullArtCard({ fullArtKind: 'scene_tagged' }), false);
  assert.equal(isFullArtCard({ fullArtKind: '' }), false);
  assert.equal(isFullArtCard(undefined), false);
});

test('the stock card text leaves out what the catalogue does not know', () => {
  const t = stockCardText({
    name: 'Leavanny', seriesId: 'Sun & Moon', setName: 'Unified Minds',
    number: '9/236', illustrator: 'Kagemaru Himeno', releaseDate: '2019-08-02', hp: 140, rarity: 'Rare',
  });
  assert.equal(t.name, 'Leavanny');
  assert.equal(t.hp, '140 HP');
  assert.equal(t.rarity, 'Rare');
  assert.equal(t.dex, '542');
  assert.deepEqual(t.rows.map((r) => `${r.label}=${r.value}`), [
    'Series=Sun & Moon', 'Set=Unified Minds', 'Number=9/236', 'Illustrator=Kagemaru Himeno', 'Released=Aug 2019',
  ]);
  const bare = stockCardText({ name: 'Whismur', seriesId: '', setName: 'Nintendo Promos', number: '019', illustrator: '', releaseDate: '' });
  assert.equal(bare.dex, '293');
  assert.equal(bare.hp, '', 'no HP in the catalogue is no HP line');
  const trainer = stockCardText({ name: 'Professor Oak', seriesId: '', setName: 'Base', number: '88', illustrator: '', releaseDate: '2024-03' });
  assert.equal(trainer.dex, '');
  assert.equal(trainer.rows.find((r) => r.label === 'Released')?.value, 'Mar 2024');
  assert.equal(releasedLabel('2001'), '2001');
  assert.equal(releasedLabel(undefined), '');
  assert.deepEqual(bare.rows.map((r) => r.label), ['Set', 'Number']);
  assert.equal(stockCardText(undefined, 'Unknown').name, 'Unknown');
});

test('the full-art cut takes the border and keeps the card proportions', () => {
  const box = 200;
  const p = fullArtPlacement(box);
  assert.ok(Math.abs(p.left + ART_FULL_TRIM.left * p.width) < 1e-9);
  assert.ok(Math.abs(p.left + (1 - ART_FULL_TRIM.right) * p.width - box) < 1e-9);
  assert.ok(Math.abs(p.top + ART_FULL_TRIM.top * p.height) < 1e-9);
  assert.ok(Math.abs(p.top + (1 - ART_FULL_TRIM.bottom) * p.height - box * ART_FULL_H_OVER_W) < 1e-9);
  assert.ok(Math.abs(p.height / p.width - 88 / 63) < 1e-9);
  // Nearly the card's own shape: the band is a few percent each side.
  assert.ok(ART_FULL_H_OVER_W > 1.38 && ART_FULL_H_OVER_W < 1.48, `got ${ART_FULL_H_OVER_W}`);
  // An art plus its gap is exactly one whole card: the sheet is the cards butted together.
  assert.ok(Math.abs(box * (1 + ART_FULL_GAP_OVER_W) - p.width) < 1e-9);
});

test('without a frame table a connected page cuts whole only when every card it knows is full art', () => {
  const full = { fullArt: true, fullArtKind: 'scene_tagged' };
  const windowed = { fullArt: false, fullArtKind: '' };
  assert.deepEqual(connectedCut([full, full, undefined]), FULL_CUT);
  assert.deepEqual(connectedCut([full, windowed]), WINDOW_CUT, 'a windowed card on the page: the windows, where the full card\'s art also is');
  assert.deepEqual(connectedCut([undefined, undefined]), WINDOW_CUT);
  assert.deepEqual(connectedCut([]), WINDOW_CUT);
  assert.equal(connectedCellAspect(FULL_CUT), ART_FULL_H_OVER_W);
  assert.equal(connectedCellAspect(WINDOW_CUT), ART_WINDOW_H_OVER_W);
  assert.ok(Math.abs(FULL_CUT.gapOverW - ART_FULL_GAP_OVER_W) < 1e-12);
  assert.equal(WINDOW_CUT.gapOverW, 0, 'only a full-art sheet keeps the bands\' space');
});

// The shape of frames.json (docs/ART-FRAMES-HANDOFF.md), with the kinds the table has.
const FRAMES: FrameTable = normalizeFrames({
  'pk-sv-pokemon': { kind: 'window', orientation: 'portrait', x0: 0.069, y0: 0.09, x1: 0.931, y1: 0.48 },
  'pk-sv-trainer': { kind: 'window', orientation: 'portrait', x0: 0.069, y0: 0.09, x1: 0.931, y1: 0.43 },
  'pk-sv-ex': { kind: 'bleed', orientation: 'portrait', x0: 0, y0: 0, x1: 1, y1: 0.89 },
  'pk-full': { kind: 'full', orientation: 'portrait', x0: 0.047, y0: 0.033, x1: 0.958, y1: 0.967 },
  'pk-break': { kind: 'full', orientation: 'landscape', x0: 0.056, y0: 0.033, x1: 0.945, y1: 0.964 },
  'bad-kind': { kind: 'oval', orientation: 'portrait', x0: 0, y0: 0, x1: 1, y1: 1 },
  'bad-rect': { kind: 'window', orientation: 'portrait', x0: 0.5, y0: 0, x1: 0.4, y1: 1 },
  'bad-range': { kind: 'window', orientation: 'portrait', x0: -1, y0: 0, x1: 2, y1: 1 },
  'bad-row': 7,
});

test('frames.json is kept only where every field is sane', () => {
  assert.deepEqual(Object.keys(FRAMES).sort(), ['pk-break', 'pk-full', 'pk-sv-ex', 'pk-sv-pokemon', 'pk-sv-trainer']);
  assert.deepEqual(normalizeFrames(null), {});
  assert.deepEqual(normalizeFrames('nope'), {});
  assert.equal(FRAMES['pk-sv-ex'].kind, 'bleed');
});

test('a card cuts to its own class, else the measured border when full art, else the window', () => {
  assert.deepEqual(cardFrame({ frame: 'pk-sv-trainer' }, FRAMES), FRAMES['pk-sv-trainer']);
  assert.deepEqual(cardFrame({ frame: 'pk-sv-ex', fullArt: true }, FRAMES), FRAMES['pk-sv-ex'], 'the class wins over the flag');
  assert.equal(cardFrame({ frame: 'pk-none', fullArt: true }, FRAMES).kind, 'full', 'an unknown class falls back to the flag');
  assert.deepEqual(cardFrame({ frame: 'pk-sv-pokemon' }, null), { kind: 'window', orientation: 'portrait', ...ART_WINDOW }, 'no table yet: the window');
  assert.deepEqual(cardFrame(undefined, FRAMES), { kind: 'window', orientation: 'portrait', ...ART_WINDOW });
  assert.equal(cardFrame({ frame: 'pk-break' }, FRAMES).orientation, 'landscape');
});

test('a connected sheet cuts one class exactly, several to their intersection, and leaves landscape out', () => {
  const pokemon = { frame: 'pk-sv-pokemon' };
  const trainer = { frame: 'pk-sv-trainer' };
  const one = connectedCut([pokemon, pokemon, undefined], FRAMES);
  assert.deepEqual(one.rect, { x0: 0.069, y0: 0.09, x1: 0.931, y1: 0.48 });
  assert.equal(one.kind, 'window');
  assert.equal(one.gapOverW, 0);
  const mixed = connectedCut([pokemon, trainer], FRAMES);
  assert.deepEqual(mixed.rect, { x0: 0.069, y0: 0.09, x1: 0.931, y1: 0.43 }, 'the shorter window, so no text box shows');
  assert.ok(Math.abs(mixed.aspect - rectAspect(mixed.rect)) < 1e-12);
  const bleed = connectedCut([{ frame: 'pk-sv-ex' }, { frame: 'pk-sv-ex' }], FRAMES);
  assert.equal(bleed.kind, 'bleed');
  assert.equal(bleed.rect.y1, 0.89, 'cut at the weakness bar, where the art ends');
  const fulls = connectedCut([{ frame: 'pk-full' }, { frame: 'pk-full' }], FRAMES);
  assert.equal(fulls.kind, 'full');
  assert.ok(fulls.gapOverW > 0.09 && fulls.gapOverW < 0.1, 'spaced by the bands the class measured');
  const withBleed = connectedCut([{ frame: 'pk-full' }, { frame: 'pk-sv-ex' }], FRAMES);
  assert.equal(withBleed.kind, 'window', 'a full and a bleed card: not a full sheet');
  assert.equal(withBleed.rect.y1, 0.89);
  assert.deepEqual(connectedCut([{ frame: 'pk-break' }, pokemon], FRAMES).rect, one.rect, 'the landscape card does not shape the sheet');
  assert.deepEqual(connectedCut([{ frame: 'pk-break' }], FRAMES), WINDOW_CUT, 'a page of only landscape cards falls back');
  assert.deepEqual(intersect([{ x0: 0, y0: 0.1, x1: 0.9, y1: 1 }, { x0: 0.1, y0: 0, x1: 1, y1: 0.9 }]), { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.9 });
});

test('placement puts any rectangle exactly over the box and keeps the card proportions', () => {
  const r = FRAMES['pk-sv-ex'];
  const p = placement(300, r);
  assert.ok(Math.abs(p.left + r.x0 * p.width) < 1e-9);
  assert.ok(Math.abs(p.left + r.x1 * p.width - 300) < 1e-9);
  assert.ok(Math.abs(p.top + r.y0 * p.height) < 1e-9);
  assert.ok(Math.abs(p.top + r.y1 * p.height - 300 * rectAspect(r)) < 1e-9);
  assert.ok(Math.abs(p.height / p.width - 88 / 63) < 1e-9);
  assert.deepEqual(windowPlacement(300), placement(300, ART_WINDOW));
});

test('the art view resolves pocket over page over binder, and a stored card is the full card said out loud', async () => {
  const { resolveArtView, normalizeArtViewSetting, normalizePocketArtView, PAGE_ART_VIEWS, POCKET_ART_VIEWS } = await import('./artView.ts');
  assert.equal(resolveArtView(undefined, undefined, 'window'), 'window', 'the binder alone');
  assert.equal(resolveArtView(undefined, 'card', 'window'), undefined, 'a plain page inside a windowed binder');
  assert.equal(resolveArtView('window', 'card', undefined), 'window', 'a windowed pocket on a plain page');
  assert.equal(resolveArtView('card', 'window', 'window'), undefined, 'a whole card on a windowed page');
  assert.equal(resolveArtView(null, null, 'connected'), 'connected');
  assert.equal(resolveArtView(), undefined);
  assert.equal(normalizeArtViewSetting('card'), 'card');
  assert.equal(normalizeArtViewSetting('nope'), undefined);
  assert.equal(normalizePocketArtView('connected'), undefined, 'connected is a page shape, never a pocket choice');
  assert.deepEqual(PAGE_ART_VIEWS.map((v) => v.id), ['inherit', 'card', 'window', 'connected']);
  assert.deepEqual(POCKET_ART_VIEWS.map((v) => v.id), ['inherit', 'card', 'window']);
});

test('a name that fits beside HP and rarity stays there (MIC-107)', () => {
  assert.deepEqual(nameFit(120, 50, 250, 6), { stacked: false, scale: 1 });
  assert.deepEqual(nameFit(186, 50, 250, 6), { stacked: false, scale: 1 });
});

test('a name that does not fit beside them takes the whole line, HP and rarity under it', () => {
  assert.deepEqual(nameFit(188, 50, 250, 6), { stacked: true, scale: 1 });
  assert.deepEqual(nameFit(240, 50, 250, 6), { stacked: true, scale: 1 });
});

test('a name too long for the whole line shrinks, down to the floor, before it is cut', () => {
  const r = nameFit(300, 50, 250, 6);
  assert.equal(r.stacked, true);
  assert.ok(Math.abs(r.scale - (250 / 300) * 0.97) < 1e-9);
  assert.deepEqual(nameFit(1000, 50, 250, 6), { stacked: true, scale: NAME_MIN_SCALE });
});

test('no corner (no HP and no rarity, or a small pocket): the name only shrinks', () => {
  assert.deepEqual(nameFit(200, 0, 250, 6), { stacked: false, scale: 1 });
  assert.ok(Math.abs(nameFit(275, 0, 250, 6).scale - (250 / 275) * 0.97) < 1e-9);
});

test('nothing measured yet: today\'s layout', () => {
  assert.deepEqual(nameFit(0, 50, 250, 6), { stacked: false, scale: 1 });
  assert.deepEqual(nameFit(200, 50, 0, 6), { stacked: false, scale: 1 });
});

test('shared facts: the labels every card has with the same value (MIC-108 step 3)', () => {
  const a = [{ label: 'Series', value: 'SV' }, { label: 'Set', value: 'Surging Sparks' }, { label: 'Number', value: '1/191' }];
  const b = [{ label: 'Series', value: 'SV' }, { label: 'Set', value: 'Surging Sparks' }, { label: 'Number', value: '2/191' }];
  const c = [{ label: 'Series', value: 'SV' }, { label: 'Set', value: 'Paldea Evolved' }, { label: 'Number', value: '2/191' }];
  assert.deepEqual([...sharedLabels([a, b])], ['Series', 'Set']);
  assert.deepEqual([...sharedLabels([a, b, c])], ['Series']);
  assert.equal(sharedLabels([a]).size, 0, 'one card shares nothing');
});

test('the shared-facts art box grows with the rows it frees, up to Gallery', () => {
  const w = 300, h = 419;
  assert.equal(onceAspect(ART_WINDOW, w, h, 8), rectAspect(ART_WINDOW), 'never shorter than the window');
  assert.ok(onceAspect(ART_WINDOW, w, h, 3) > onceAspect(ART_WINDOW, w, h, 4));
  assert.equal(onceAspect(ART_WINDOW, w, h, 1), GALLERY_ASPECT);
});
