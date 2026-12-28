/**
 * PAGE ART, the device half (MIC-109): ask the page-art function for a drawing plan, draw it, and hand back one PNG for the
 * page's mat. Web only (a canvas makes the PNG). The picture covers the pocket grid exactly, so it is worn with spread 'page'.
 */
import { supabaseUrl } from '@/lib/env';
import { requireSupabase } from '@/lib/supabase';

import { rectAspect, type Rect } from '@/data/artView';

import './extend.js';
import './world.js';

export interface PageArtCard {
  name: string;
  url: string;
  /** The card's art window (data/artView.ts cardFrame); absent on a full-art card, which covers the picture. */
  rect?: Rect;
}
/**
 * tiles: every pocket carries on its own card's art. connected: one place across the page that every card's art runs into
 * (MIC-112, the card art extender). landmarks: things from the cards' backgrounds set behind them (MIC-109).
 */
export type PageArtMode = 'tiles' | 'connected' | 'landmarks';
export interface PageArtResult {
  picture: Blob;
  usd: number;
  seconds: number;
  /** Names are printed on the picture: cream on a dark world, near black on a bright one. */
  ink: string;
}
type ArtPixels = { w: number; h: number; rgb: Uint8Array };
type Line = { t: 'wait' } | { t: 'progress'; done: number; total: number } | { t: 'done'; plan: unknown; usd: number; seconds: number } | { t: 'error'; error: string };

const engine = () => (globalThis as unknown as { PageArt: { renderExtend(plan: unknown, opts: { cols: number; rows: number; seed: number; art: (ArtPixels | null)[]; mode: PageArtMode }): { svg: string }; extendInk(art: (ArtPixels | null)[]): string; cleanWorld(plan: unknown, cols: number, rows: number): { ink: string }; renderWorld(plan: unknown, opts: { cols: number; rows: number; seed: number; names: string[] }): string } }).PageArt;

const SAYS: Record<string, string> = {
  limit: 'That is today\u2019s limit for new page art. More tomorrow.',
  forbidden: 'Page art is not open to this account yet.',
  no_cards: 'Add some cards with an art window to this page first.',
};

/** What recent designs took, measured on the server. Null when there are none yet or the answer does not come. */
export async function pageArtEstimate(mode: PageArtMode): Promise<{ seconds: number; usd: number } | null> {
  const { data } = await requireSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;
  const res = await fetch(`${supabaseUrl}/functions/v1/page-art`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  type Runs = { runs: number; seconds: number; usd: number };
  const all = res?.ok ? ((await res.json().catch(() => null)) as { modes?: Partial<Record<PageArtMode, Runs>> } | null) : null;
  const e = all?.modes?.[mode];
  return e && e.runs > 0 ? { seconds: e.seconds, usd: e.usd } : null;
}

export async function makePageArt(args: { mode: PageArtMode; cols: number; rows: number; cards: (PageArtCard | null)[]; onProgress: (done: number, total: number) => void }): Promise<PageArtResult> {
  const { mode, cols, rows, cards, onProgress } = args;
  const { data } = await requireSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in to make page art.');
  const cuts = mode === 'landmarks' ? [] : await Promise.all(cards.map((c) => (c?.rect ? cutArt(c.url, c.rect) : null)));
  if (mode !== 'landmarks' && cards.some((c, i) => c?.rect && !cuts[i])) throw new Error('A card picture did not load, so nothing was drawn or paid for. Try again.');
  const sent = mode === 'landmarks' ? { cols, rows, cards: cards.map((c) => c && { name: c.name, url: c.url }), flip: Math.random() < 0.5 } : { mode, cols, rows, cards: cuts.map((c, i) => c && { name: cards[i]?.name ?? 'card', data: c.jpeg, aspect: c.aspect }) };
  const res = await fetch(`${supabaseUrl}/functions/v1/page-art`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(sent) });
  if (!res.ok || !res.body) {
    const why = ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? '';
    throw new Error(SAYS[why] ?? 'Page art did not start. Try again in a minute.');
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  for (;;) {
    const { value, done } = await reader.read();
    rest += decoder.decode(value, { stream: !done });
    const lines = rest.split('\n');
    rest = done ? '' : (lines.pop() ?? '');
    for (const raw of lines) {
      if (!raw.trim()) continue;
      const line = JSON.parse(raw) as Line;
      if (line.t === 'progress') onProgress(line.done, line.total);
      if (line.t === 'error') throw new Error('The picture did not finish. Try again.');
      if (line.t === 'done' && mode !== 'landmarks') {
        const art = cuts.map((c) => c && c.pixels);
        const { svg } = engine().renderExtend(line.plan, { cols, rows, seed: 1 + Math.floor(Math.random() * 1e6), art, mode });
        return { picture: await svgToPng(svg, 1.5), usd: line.usd, seconds: line.seconds, ink: engine().extendInk(art) };
      }
      if (line.t === 'done') {
        const svg = engine().renderWorld(line.plan, { cols, rows, seed: 1 + Math.floor(Math.random() * 1e6), names: cards.map((c) => c?.name ?? '') });
        return { picture: await svgToPng(svg, 1.5), usd: line.usd, seconds: line.seconds, ink: engine().cleanWorld(line.plan, cols, rows).ink };
      }
    }
    if (done) throw new Error('The connection dropped before the picture finished. Try again.');
  }
}

/**
 * One card's art window, twice: small pixels the engine measures edge colours on (none of them is ever drawn), and a JPEG for
 * Claude with a ruler round it, so it can say exactly where a roof or a cliff leaves the frame. Null when the picture fails.
 */
async function cutArt(url: string, rect: Rect): Promise<{ jpeg: string; aspect: number; pixels: ArtPixels } | null> {
  let bitmap: ImageBitmap | null = null;
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    bitmap = await createImageBitmap(await res.blob());
    const from = [rect.x0 * bitmap.width, rect.y0 * bitmap.height, (rect.x1 - rect.x0) * bitmap.width, (rect.y1 - rect.y0) * bitmap.height] as const;
    // The box the app draws it in is the card's own shape, whatever the scan's: rectAspect in data/artView.ts.
    const aspect = rectAspect(rect);
    const paint = (w: number, h: number, x: number, y: number, fullW: number, fullH: number) => {
      const canvas = document.createElement('canvas');
      canvas.width = fullW;
      canvas.height = fullH;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('no canvas');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, fullW, fullH);
      ctx.drawImage(bitmap as ImageBitmap, ...from, x, y, w, h);
      return ctx;
    };
    const sw = 200, sh = Math.round(sw * aspect);
    const { data } = paint(sw, sh, 0, 0, sw, sh).getImageData(0, 0, sw, sh);
    const rgb = new Uint8Array(sw * sh * 3);
    for (let i = 0, j = 0; i < data.length; i += 4, j += 3) rgb.set([data[i], data[i + 1], data[i + 2]], j);
    const w = 800, h = Math.round(w * aspect), side = 44, foot = 36;
    const ctx = paint(w, h, side, 4, w + side * 2, h + foot + 4);
    ctx.fillStyle = ctx.strokeStyle = '#000000';
    ctx.font = '15px sans-serif';
    ctx.textAlign = 'center';
    ctx.beginPath();
    for (let t = 0; t <= 100; t += 5) {
      const x = side + (t / 100) * w;
      ctx.moveTo(x, h + 4);
      ctx.lineTo(x, h + (t % 10 ? 9 : 14));
      if (t % 10 === 0) ctx.fillText(String(t), x, h + 30);
    }
    for (let t = 0; t <= aspect * 100; t += 5) {
      const y = 4 + h - (t / 100) * w;
      for (const [a, b, at] of [[side, side - (t % 10 ? 5 : 9), side - 24], [side + w, side + w + (t % 10 ? 5 : 9), side + w + 24]]) {
        ctx.moveTo(a, y);
        ctx.lineTo(b, y);
        if (t % 10 === 0) ctx.fillText(String(-t), at, Math.max(14, y + 5));
      }
    }
    ctx.stroke();
    return { jpeg: ctx.canvas.toDataURL('image/jpeg', 0.86).split(',')[1], aspect, pixels: { w: sw, h: sh, rgb } };
  } catch {
    return null;
  } finally {
    bitmap?.close?.();
  }
}

/** Draw an SVG of our own making on a canvas. It holds no outside links, so the canvas stays readable. */
async function svgToPng(svg: string, scale: number): Promise<Blob> {
  const href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new window.Image();
    await new Promise<void>((ok, no) => {
      img.onload = () => ok();
      img.onerror = () => no(new Error('The picture could not be drawn in this browser.'));
      img.src = href;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx || !canvas.width || !canvas.height) throw new Error('The picture could not be drawn in this browser.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be saved.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(href);
  }
}
