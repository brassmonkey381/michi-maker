/**
 * MATCH A PICTURE (MIC-137), the ranking: what is in the picture (theme), how it is drawn (style)
 * and its colours, blended into one list of cards. Pure and node-tested: the caller
 * (findPictureMatches in src/lib/artMatch.ts) fetches the three lists and the colour distances and
 * passes them in; nothing here touches the kit, the network or the catalog.
 */

/** A colour in CIELAB with its weight (share of the picture). Same shape as suggestBackgrounds' WeightedLab. */
export type Lab = { L: number; a: number; b: number; w: number };

/** Every weight and threshold of the blend, in one place for tuning. */
export const MATCH_WEIGHTS = { theme: 0.45, style: 0.20, colour: 0.35, agree2: 0.10, agree3: 0.05, sir: 1.12, nfa: 1.06, snapDE: 25, colourScale: 60 };

const dE = (p: Lab, q: Lab) => Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);

const topThree = (xs: Lab[]): Lab[] => {
  const top = [...xs].sort((p, q) => q.w - p.w).slice(0, 3);
  const sum = top.reduce((s, x) => s + (x.w > 0 ? x.w : 0), 0);
  return top.map((x) => ({ L: x.L, a: x.a, b: x.b, w: sum > 0 ? Math.max(0, x.w) / sum : 1 / top.length }));
};

/**
 * Claude picks the colours, the pixels fix the shade. Each Claude colour within dE snapDE of a
 * measured one takes the measured Lab with Claude's share; otherwise it stays, at half share.
 * Colours that land on the same measured one merge. Top 3, weights summing to 1.
 * Claude gave none: the measured top 3. Pixel read failed: Claude's colours as they are.
 */
export function snapPalette(claude: Lab[], measured: Lab[] | null): Lab[] {
  if (!claude.length) return measured?.length ? topThree(measured) : [];
  if (!measured?.length) return topThree(claude);
  const merged: Lab[] = [];
  for (const c of claude) {
    let near: Lab | null = null;
    let best = Infinity;
    for (const m of measured) {
      const d = dE(c, m);
      if (d <= MATCH_WEIGHTS.snapDE && d < best) { best = d; near = m; }
    }
    const next: Lab = near ? { L: near.L, a: near.a, b: near.b, w: c.w } : { L: c.L, a: c.a, b: c.b, w: c.w / 2 };
    const same = merged.find((x) => x.L === next.L && x.a === next.a && x.b === next.b);
    if (same) same.w += next.w;
    else merged.push(next);
  }
  return topThree(merged);
}

export type ScoredRow = { id: string; name: string; score: number };

export type BlendInput = {
  theme: ScoredRow[];
  style: ScoredRow[];
  colour: { id: string; name: string; distance: number | null }[];
  artKind: (id: string) => 'sir' | 'ir' | 'nfa' | null;
  limit?: number;
};

/** First 24 places: at most 2 printings of one name. */
const SPREAD_TOP = 24;
const SPREAD_MAX = 2;

const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((p, q) => p - q);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * One score per card over the union of the three lists:
 * t and s are each list's score over its best; c = max(0, 1 - distance / colourScale), with the
 * median c for a card the colour index does not hold (null or missing distance);
 * score = (0.45 t + 0.20 s + 0.35 c + agreement) x art bonus. Cards with any theme or style score
 * sort above every colour-only card; within each tier, at most 2 printings of a name in the first 24
 * (the rest of that name waits at the end of its tier). Sliced to `limit` (120).
 */
export function blendMatches(input: BlendInput): { id: string; t: number; s: number; c: number; score: number }[] {
  const W = MATCH_WEIGHTS;
  const limit = input.limit ?? 120;
  const order: string[] = [];
  const names = new Map<string, string>();
  const see = (id: string, name: string) => {
    if (!names.has(id)) { order.push(id); names.set(id, name); }
    else if (!names.get(id) && name) names.set(id, name);
  };

  const relative = (rows: ScoredRow[]) => {
    const raw = new Map<string, number>();
    for (const r of rows) {
      see(r.id, r.name);
      const v = Number.isFinite(r.score) ? r.score : 0;
      raw.set(r.id, Math.max(raw.get(r.id) ?? 0, v));
    }
    const best = Math.max(0, ...raw.values());
    const out = new Map<string, number>();
    for (const [id, v] of raw) out.set(id, best > 0 ? Math.max(0, v) / best : 0);
    return out;
  };
  const T = relative(input.theme);
  const S = relative(input.style);

  const C = new Map<string, number>();
  for (const r of input.colour) {
    see(r.id, r.name);
    if (r.distance != null && Number.isFinite(r.distance)) C.set(r.id, Math.max(0, 1 - r.distance / W.colourScale));
  }
  const cMedian = median([...C.values()]);

  const scored = order.map((id, i) => {
    const t = T.get(id) ?? 0;
    const s = S.get(id) ?? 0;
    const c = C.get(id) ?? cMedian;
    let score = W.theme * t + W.style * s + W.colour * c;
    const agree = (t > 0.3 ? 1 : 0) + (s > 0.3 ? 1 : 0) + (c > 0.6 ? 1 : 0);
    if (agree >= 2) score += W.agree2;
    if (agree === 3) score += W.agree3;
    const kind = input.artKind(id);
    if (kind === 'sir' || kind === 'ir') score *= W.sir;
    else if (kind === 'nfa') score *= W.nfa;
    return { id, t, s, c, score, i, tier: t > 0 || s > 0 ? 0 : 1 };
  });
  scored.sort((p, q) => p.tier - q.tier || q.score - p.score || p.i - q.i);

  const out: typeof scored = [];
  const perName = new Map<string, number>();
  for (const tier of [0, 1]) {
    const waiting: typeof scored = [];
    for (const x of scored) {
      if (x.tier !== tier) continue;
      const key = (names.get(x.id) ?? '').trim().toLowerCase();
      if (out.length < SPREAD_TOP && key) {
        const n = perName.get(key) ?? 0;
        if (n >= SPREAD_MAX) { waiting.push(x); continue; }
        perName.set(key, n + 1);
        out.push(x);
      } else if (out.length >= SPREAD_TOP && waiting.length) {
        // Past the first 24: the held-back printings rejoin in score order.
        waiting.push(x);
      } else {
        out.push(x);
      }
    }
    waiting.sort((p, q) => q.score - p.score || p.i - q.i);
    out.push(...waiting);
  }

  return out.slice(0, limit).map(({ id, t, s, c, score }) => ({ id, t, s, c, score }));
}
