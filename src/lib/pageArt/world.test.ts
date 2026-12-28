import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import './world.js';

type World = { renderWorld(plan: unknown, opts?: object): string; cleanWorld(plan: unknown, cols?: number, rows?: number): { ink: string } };
const { renderWorld, cleanWorld } = (globalThis as unknown as { PageArt: World }).PageArt;

test('the app and the function draw with the same engine', () => {
  assert.equal(readFileSync(new URL('./world.js', import.meta.url), 'utf8'), readFileSync(new URL('../../../supabase/functions/page-art/world.js', import.meta.url), 'utf8'));
});

test('a hostile plan still draws a clean picture, the same one every time', () => {
  const plan = { landmarks: [{ slot: 'A', w: 60, h: 50, name: '<script>', shapes: [{ d: 'M0 0" onload="x' }, { d: 'M0 50L30 0L60 50Z', color: 1 }] }], palette: ['url(x)'] };
  const svg = renderWorld(plan, { names: ['<script>'], seed: 5 });
  assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
  assert.doesNotMatch(svg, /<script|onload|href|<image|NaN|undefined/);
  assert.equal(svg, renderWorld(plan, { names: ['<script>'], seed: 5 }));
  assert.match(cleanWorld(plan).ink, /^#[0-9a-f]{6}$/);
});
