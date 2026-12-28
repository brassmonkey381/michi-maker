import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { CARD_ASPECT, POCKET_GAP_RATIO } from '../../data/binderLayout.ts';
import { extendPage } from '../../../supabase/functions/page-art/extend-pipeline.mjs';

type Art = { w: number; h: number; rgb: Uint8Array } | null;
type Engine = { renderExtend(plan: unknown, opts: { cols?: number; rows?: number; art: Art[]; mode: string }): { svg: string }; extendInk(art: Art[]): string; EXTEND: { PW: number; PH: number; G: number; INSET: number; ART: number } };
const { renderExtend, extendInk, EXTEND } = (globalThis as unknown as { PageArt: Engine }).PageArt;
const art: Art[] = Array.from({ length: 9 }, (_, i) => (i === 4 ? null : { w: 60, h: 36, rgb: new Uint8Array(60 * 36 * 3).map((_v, k) => (k * 37 + i * 20) % 255) }));
const cards = art.map((a, i) => (a ? { name: `Card ${i}`, data: 'AA', aspect: 0.6 } : null));
const shape = (d: string, fill = 'none') => ({ d, fill, c: '#777777', x: 20, y: -3, to: '', size: 0, turn: 0 });
const reply = (body: unknown, out = 2500) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(body) }], usage: { input_tokens: 900, output_tokens: out } });
const card = { hide: [], shapes: [shape('M-14 0L114 0L114 110L-14 110Z', 'rock'), shape('M20 0L40 0L50 60L10 60Z', 'tiles'), shape('10 40 9', 'bush'), shape('70 50 10 16', 'window')] };
const scene = { place: 'a town', sky: ['#88bbee', '#ffcc99'], back: [1, 2, 3].map((i) => shape(`${i * 80} 90 12`, 'bush')), front: [shape('M0 160L370 160', 'line')], joins: [] };

test('the app and the function draw with the same extender', () => {
  assert.equal(readFileSync(new URL('./extend.js', import.meta.url), 'utf8'), readFileSync(new URL('../../../supabase/functions/page-art/extend.js', import.meta.url), 'utf8'));
});

test('the extender measures the pocket the way the app draws it, so the edges meet', () => {
  const { PW, PH, G, INSET, ART } = EXTEND;
  assert.ok(Math.abs(PH / PW - CARD_ASPECT) < 0.001 && Math.abs(G / PW - POCKET_GAP_RATIO) < 0.001);
  // StockCard (ArtViewCard.tsx): a margin of 7% of the pocket, the art between the two margins. Measured in the app 2026-12-28.
  assert.ok(Math.abs(INSET / PW - 0.07) < 0.0005 && Math.abs(ART / PW - 0.86) < 0.0005);
});

test('both modes draw a full plan and a hostile one cleanly, with nothing blurred', async () => {
  const evil = { scene: { sky: ['url(x)', 3], back: [{ d: 'M0 0" onload="x' }, null, { fill: 'bush', d: '1e9 x' }], front: 'x' }, cards: [{ hide: 'x', grow: [{ d: 'M0 0L1 1Z', c: '"><script>', fill: 'tiles', size: 1e-9, x: 'a' }] }, null, { shapes: 7 }] };
  for (const mode of ['tiles', 'connected']) {
    const { plan, missing } = await extendPage({ mode, cards, call: async (p: { max_tokens: number }) => reply(p.max_tokens > 10000 ? scene : card) });
    assert.deepEqual(missing, []);
    for (const p of [plan, evil]) {
      const { svg } = renderExtend(p, { art, mode });
      assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>') && svg.length < 4e6);
      assert.doesNotMatch(svg, /<script|onload|href|<image|NaN|undefined|feGaussianBlur/);
    }
  }
  assert.match(extendInk(art), /^#[0-9a-f]{6}$/);
});

test('the spending limit is a ceiling, and a thin answer is asked for once more', async () => {
  const low = await extendPage({ mode: 'tiles', cards, maxUsd: 0.3, call: async () => reply(card) });
  assert.ok(low.usd <= 0.3 && low.missing.length > 0);
  let n = 0;
  const again = await extendPage({ mode: 'tiles', cards: cards.slice(0, 1), cols: 1, rows: 1, call: async () => reply(n++ ? card : { hide: [], shapes: [] }) });
  assert.equal(n, 2);
  assert.deepEqual(again.missing, []);
});
