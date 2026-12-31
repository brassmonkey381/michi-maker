import { test } from 'node:test';
import assert from 'node:assert/strict';

import { keyboardBoxFrom } from './keyboardBox.ts';

test('keyboard box (MIC-134): the visible band when a keyboard covers the page, nothing otherwise', () => {
  // iPhone 390x844 layout viewport, keyboard + AutoFill bar leave 380 px, page scrolled 0.
  assert.deepEqual(keyboardBoxFrom(844, 0, 380), { top: 0, height: 380 });
  // Safari scrolled the visual viewport down to the focused field.
  assert.deepEqual(keyboardBoxFrom(844, 120.4, 380.6), { top: 120, height: 381 });
  // No keyboard, or only the toolbar sliding: no box.
  assert.equal(keyboardBoxFrom(844, 0, 844), null);
  assert.equal(keyboardBoxFrom(844, 0, 760), null);
  // A layout viewport that already shrank with the keyboard (interactive-widget=resizes-content): no box needed.
  assert.equal(keyboardBoxFrom(400, 0, 400), null);
  assert.equal(keyboardBoxFrom(0, 0, 0), null);
});
