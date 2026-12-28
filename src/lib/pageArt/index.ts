/**
 * PAGE ART, the device half (MIC-109): ask the page-art function for a drawing plan, draw it, and hand back one PNG for the
 * page's mat. Web only (a canvas makes the PNG). The picture covers the pocket grid exactly, so it is worn with spread 'page'.
 */
import { supabaseUrl } from '@/lib/env';
import { requireSupabase } from '@/lib/supabase';

import './world.js';

export interface PageArtCard {
  name: string;
  url: string;
}
export interface PageArtResult {
  picture: Blob;
  usd: number;
  seconds: number;
  /** Names are printed on the picture: cream on a dark world, near black on a bright one. */
  ink: string;
}
type Line = { t: 'wait' } | { t: 'progress'; done: number; total: number } | { t: 'done'; plan: unknown; usd: number; seconds: number } | { t: 'error'; error: string };

const engine = () => (globalThis as unknown as { PageArt: { cleanWorld(plan: unknown, cols: number, rows: number): { ink: string }; renderWorld(plan: unknown, opts: { cols: number; rows: number; seed: number; names: string[] }): string } }).PageArt;

const SAYS: Record<string, string> = {
  limit: 'That is today\u2019s limit for new page art. More tomorrow.',
  forbidden: 'Page art is not open to this account yet.',
  no_cards: 'Add some cards to this page first.',
};

/** What recent designs took, measured on the server. Null when there are none yet or the answer does not come. */
export async function pageArtEstimate(): Promise<{ seconds: number; usd: number } | null> {
  const { data } = await requireSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;
  const res = await fetch(`${supabaseUrl}/functions/v1/page-art`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  const e = res?.ok ? ((await res.json().catch(() => null)) as { runs: number; seconds: number; usd: number } | null) : null;
  return e && e.runs > 0 ? { seconds: e.seconds, usd: e.usd } : null;
}

export async function makePageArt(args: { cols: number; rows: number; cards: (PageArtCard | null)[]; onProgress: (done: number, total: number) => void }): Promise<PageArtResult> {
  const { cols, rows, cards, onProgress } = args;
  const { data } = await requireSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in to make page art.');
  const res = await fetch(`${supabaseUrl}/functions/v1/page-art`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ cols, rows, cards, flip: Math.random() < 0.5 }) });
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
      if (line.t === 'done') {
        const svg = engine().renderWorld(line.plan, { cols, rows, seed: 1 + Math.floor(Math.random() * 1e6), names: cards.map((c) => c?.name ?? '') });
        return { picture: await svgToPng(svg, 1.5), usd: line.usd, seconds: line.seconds, ink: engine().cleanWorld(line.plan, cols, rows).ink };
      }
    }
    if (done) throw new Error('The connection dropped before the picture finished. Try again.');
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
