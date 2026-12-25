import assert from 'node:assert/strict';
import { test } from 'node:test';

import { paletteDistance, pictureLab, rankBackgrounds, rgbToLab } from './suggestBackgrounds.ts';

const solid = (r: number, g: number, b: number, n = 20) => [...Array(n)].flatMap(() => [r, g, b]);

test('rgbToLab: white, black and a red land where CIELAB puts them', () => {
  assert.ok(Math.abs(rgbToLab(255, 255, 255).L - 100) < 0.5);
  assert.ok(Math.abs(rgbToLab(0, 0, 0).L) < 0.5);
  assert.ok(rgbToLab(220, 30, 30).a > 50);
});

test('pictureLab keeps the fullest colours with their shares', () => {
  const p = pictureLab([...solid(250, 120, 20, 30), ...solid(20, 60, 200, 10)]);
  assert.equal(p.length, 2);
  assert.ok(Math.abs(p[0].w - 0.75) < 1e-9 && p[0].a > 20, 'orange first, three quarters');
  assert.deepEqual(pictureLab([]), []);
});

test('suggested backgrounds: warm cards get the warm picture first, cool cards the cool one', () => {
  const sunset = { id: 'sunset', lab: pictureLab(solid(240, 110, 60)) };
  const ocean = { id: 'ocean', lab: pictureLab(solid(30, 90, 190)) };
  const forest = { id: 'forest', lab: pictureLab(solid(40, 130, 50)) };
  const warm = [pictureLab(solid(250, 130, 40)), pictureLab(solid(230, 80, 60))];
  const cool = [pictureLab(solid(40, 100, 210)), pictureLab(solid(60, 140, 220))];
  assert.equal(rankBackgrounds(warm, [ocean, forest, sunset])[0].id, 'sunset');
  assert.equal(rankBackgrounds(cool, [sunset, forest, ocean])[0].id, 'ocean');
  assert.equal(rankBackgrounds(warm, [sunset, ocean, forest], 2).length, 2);
  assert.deepEqual(rankBackgrounds([], [sunset]), [], 'no card colours, no suggestion');
  assert.equal(paletteDistance(sunset.lab, sunset.lab), 0);
});
