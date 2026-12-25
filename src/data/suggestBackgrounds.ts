/**
 * SUGGESTED BACKGROUNDS (MIC-108 step 4; owner 2026-12-25): the mat pictures Michi already has
 * (the presets and the artists shelf), ranked by how close their colours sit to the cards on the
 * page. No picture is made and nothing is paid for: the cards' colours come from the colour index
 * the browser already uses, and each picture is read once from its thumbnail. Pure, tested.
 */

/** A colour in CIELAB with a weight (the share of the picture or card it covers). */
export interface WeightedLab {
  L: number;
  a: number;
  b: number;
  w: number;
}

const dE = (p: WeightedLab, q: WeightedLab) => Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);

/** sRGB bytes to CIELAB (D65), the kit's formula. */
export function rgbToLab(r: number, g: number, b: number): { L: number; a: number; b: number } {
  const lin = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const R = lin(r), G = lin(g), B = lin(b);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return { L: 116 * y - 16, a: 500 * (x - y), b: 200 * (y - z) };
}

/**
 * A picture's palette from its pixels (three bytes each): pixels grouped into a 4x4x4 colour cube,
 * the three fullest boxes averaged, each weighted by its share.
 */
export function pictureLab(rgb: ArrayLike<number>, k = 3): WeightedLab[] {
  const boxes = new Map<number, { r: number; g: number; b: number; n: number }>();
  let total = 0;
  for (let i = 0; i + 2 < rgb.length; i += 3) {
    const key = ((rgb[i] >> 6) << 4) | ((rgb[i + 1] >> 6) << 2) | (rgb[i + 2] >> 6);
    const box = boxes.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
    box.r += rgb[i]; box.g += rgb[i + 1]; box.b += rgb[i + 2]; box.n += 1;
    boxes.set(key, box);
    total += 1;
  }
  if (!total) return [];
  // COLOURFUL FIRST (Triage, 2026-12-25: paper, snow and foil for a page of cards was "worse
  // than no suggestion"): a box counts by its share times how colourful it is, so a card's white
  // border light and grey shadows do not decide its match.
  const vivid = [...boxes.values()].map((x) => {
    const lab = rgbToLab(x.r / x.n, x.g / x.n, x.b / x.n);
    return { lab, score: x.n * (0.15 + Math.min(1, Math.hypot(lab.a, lab.b) / 40)) };
  });
  const top = vivid.sort((p, q) => q.score - p.score).slice(0, k);
  const sum = top.reduce((s, x) => s + x.score, 0);
  return top.map((x) => ({ ...x.lab, w: x.score / sum }));
}

/** The symmetric weighted colour-set distance the colour search uses (smaller is closer). */
export function paletteDistance(A: readonly WeightedLab[], B: readonly WeightedLab[]): number {
  if (!A.length || !B.length) return Infinity;
  let ab = 0, ba = 0;
  for (const p of A) ab += p.w * Math.min(...B.map((q) => dE(p, q)));
  for (const q of B) ba += q.w * Math.min(...A.map((p) => dE(p, q)));
  return 0.5 * (ab + ba);
}

/**
 * The candidates nearest the cards, best first: each picture's mean distance to every card's
 * palette, only those within `max` (no close match shows no row). Cards or pictures with no
 * colours are left out; at most `limit`.
 */
/**
 * The farthest a picture may sit from the page's pooled colours and still be suggested. Read in
 * the app on three test pages (2026-12-25): the nearest scene sits at 19 to 20, the middle of the
 * list at 24 to 25, so 20 keeps one or two clear matches and shows no row otherwise. The paper and
 * foil textures are not offered at all.
 */
export const SUGGEST_MAX = 20;

/**
 * The candidates nearest the cards, best first. The page's colours are pooled (every card's
 * palette, each card an equal share), so a picture matches the page as a whole: a sky for a page
 * of blue skies, blossom for a page of pinks. Only pictures within `max` are kept, so a page with
 * no close match shows no row. At most `limit`.
 */
export function rankBackgrounds<T extends { id: string }>(cards: readonly (readonly WeightedLab[])[], candidates: readonly (T & { lab: readonly WeightedLab[] })[], limit = 4, max = SUGGEST_MAX): T[] {
  const known = cards.filter((c) => c.length);
  if (!known.length) return [];
  const pool = known.flatMap((c) => c.map((x) => ({ ...x, w: x.w / known.length })));
  return candidates
    .filter((c) => c.lab.length)
    .map((c) => ({ c, d: paletteDistance(pool, c.lab) }))
    .filter((x) => x.d <= max)
    .sort((p, q) => p.d - q.d)
    .slice(0, limit)
    .map((x) => x.c);
}
