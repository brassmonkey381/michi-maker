/**
 * THE PRINTED MAT'S BACKDROP (MIC-114), web: one picture per mat with the paper, the mat's picture
 * (whole, or this pocket's slice of a page-wide one, page art included) and the scrim under the
 * text, made on a canvas from the same numbers the screen uses (data/matPrint.ts). The words are
 * drawn in it too (owner, 2026-12-28, route 1): in the browser's own fonts, at the screen's measures
 * (ArtViewCard StockCard, in 300ths of the card's width), so the paper reads as the screen does.
 * The PDF adds only the hole to cut. A picture that cannot be read leaves the mat on its plain
 * paper, never a missing mat.
 */
import { nameFit, type Rect } from '@/data/artView';
import { createWebArtLoader, type LoadedArt } from '@/data/fillSheetArt';
import { MAT_UNIT_H, MAT_UNIT_W, SCRIM_FADE, matSlice, pictureRect, printPalettes, scrimTop, type MatSpot } from '@/data/matPrint';
import { artTone, drawnMat, withAlphaHex, type MatAlignment, type MatPalette, type MatStyle } from '@/data/matStyle';
import { cardThumbUrl } from 'tcgscan-browse';

import { loadArtPixels } from '@/lib/artToneLoader';
import { loadLuminanceSample } from '@/lib/luminanceLoader';

export interface PrintMatIn {
  spot: MatSpot;
  /** The hole, in card fractions (the card's own art window). */
  cut: Rect;
  cardId?: string;
  /** The words, as the PDF's mat has them (rows already without the page's shared facts). */
  text?: MatWords;
}

export interface MatWords {
  name: string;
  hp: string;
  rarity: string;
  rows: { label: string; value: string }[];
  dex: string;
}

export interface PrintMatOut {
  palette: MatPalette;
  /** Paper, picture, scrim and words for the whole card, or null when the canvas cannot be made. */
  backdrop: LoadedArt | null;
  /** The words are in the backdrop: the PDF draws only the hole. */
  textDrawn?: boolean;
}

const proxied = createWebArtLoader();
const bitmaps = new Map<string, Promise<ImageBitmap | null>>();

/** The picture as a bitmap: a CORS fetch, else through the fill-sheet loader (the art proxy). */
function bitmapOf(url: string): Promise<ImageBitmap | null> {
  let p = bitmaps.get(url);
  if (!p) {
    p = (async () => {
      try {
        const res = await fetch(url, { mode: 'cors' });
        if (res.ok) return await createImageBitmap(await res.blob());
      } catch {
        // CORS-blocked: the proxy below.
      }
      const art = await proxied(url);
      if (!art) return null;
      try {
        return await createImageBitmap(new Blob([art.bytes as BlobPart]));
      } catch {
        return null;
      }
    })();
    bitmaps.set(url, p);
  }
  return p;
}

/**
 * Every mat of one page, worn with one style: their colours (as the screen picks them) and their
 * backdrops. `preview` draws at half the pixels, as the preview's art does.
 */
export async function printMatsForPage(style: MatStyle | undefined, mats: readonly PrintMatIn[], preview = false): Promise<PrintMatOut[]> {
  const mat = drawnMat(style);
  const picture = mat?.picture;
  const slices = mats.map((m) => matSlice(style, m.spot));
  const [sample, bitmap, tones] = await Promise.all([
    picture && (mat?.adapt || mat?.autoInk) ? loadLuminanceSample(picture).catch(() => null) : Promise.resolve(null),
    picture ? bitmapOf(picture) : Promise.resolve(null),
    Promise.all(mats.map(async (m) => {
      if (!mat?.match || !m.cardId) return undefined;
      const px = await loadArtPixels(cardThumbUrl(m.cardId, 640), m.cut).catch(() => null);
      return px ? artTone(px) : undefined;
    })),
  ]);
  const palettes = printPalettes(style, sample, slices, tones);
  await fontsReady();
  return Promise.all(mats.map(async (m, i) => {
    const palette = palettes[i];
    const art = await backdrop(palette.picture ? bitmap : null, palette, slices[i], m.cut, preview, m.text, style?.align ?? {}).catch(() => null);
    return { palette, backdrop: art, textDrawn: !!art && !!m.text };
  }));
}

async function fontsReady() {
  try {
    await (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready;
  } catch {
    // No font API: the stacks below still resolve to what the page uses.
  }
}

/** The CSS variable behind each face (constants/theme.ts Fonts, web). */
const FACE_VAR: Record<MatPalette['font'], string> = { sans: '--font-display', serif: '--font-serif', rounded: '--font-rounded', mono: '--font-mono' };
const FALLBACK: Record<MatPalette['font'], string> = { sans: 'sans-serif', serif: 'serif', rounded: 'sans-serif', mono: 'monospace' };

/** The face's font stack, read off the page so the canvas draws what the screen draws. */
function familyOf(face: MatPalette['font']): string {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(FACE_VAR[face]).trim();
    if (v) return v.replace(/\s+/g, ' ');
  } catch {
    // Fall through.
  }
  return FALLBACK[face];
}

/** ~300 dpi on a 2.5 inch card; half for a preview. */
const PX_W = 750;

async function backdrop(bitmap: ImageBitmap | null, pal: MatPalette, slice: ReturnType<typeof matSlice>, cut: Rect, preview: boolean, words: MatWords | undefined, align: MatAlignment): Promise<LoadedArt | null> {
  const w = preview ? PX_W / 2 : PX_W;
  const h = Math.round((w * MAT_UNIT_H) / MAT_UNIT_W);
  const k = w / MAT_UNIT_W;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = pal.paper;
  ctx.fillRect(0, 0, w, h);
  if (bitmap) {
    const r = pictureRect(bitmap.width, bitmap.height, slice);
    ctx.drawImage(bitmap, r.left * k, r.top * k, r.width * k, r.height * k);
  }
  if (bitmap && pal.scrim > 0) {
    const top = scrimTop(cut.y1) * k;
    const fade = SCRIM_FADE * k;
    const g = ctx.createLinearGradient(0, top, 0, top + fade);
    g.addColorStop(0, withAlphaHex(pal.ground, 0));
    g.addColorStop(1, withAlphaHex(pal.ground, pal.scrim));
    ctx.fillStyle = g;
    ctx.fillRect(0, top, w, fade);
    ctx.fillStyle = withAlphaHex(pal.ground, pal.scrim);
    ctx.fillRect(0, top + fade, w, h - top - fade);
  }
  if (words) drawWords(ctx, k, h / k, pal, cut, words, align);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', preview ? 0.8 : 0.92));
  if (!blob) return null;
  return { bytes: new Uint8Array(await blob.arrayBuffer()), kind: 'jpg', width: w, height: h };
}

type Ctx = CanvasRenderingContext2D & { letterSpacing?: string };

/**
 * THE WORDS, as StockCard sets them (ArtViewCard.tsx), in card units (300 = the card's width):
 * the name at 27, HP at 13.75 over the rarity at 9, a rule, rows 24 high (label 9, value 12.5),
 * the dex at 56 in the corner; a halo is one blurred shadow in the ground colour. The text block
 * sits under the printed hole (the real art window) between the hole's edges.
 */
function drawWords(c: Ctx, k: number, H: number, pal: MatPalette, cut: Rect, t: MatWords, align: MatAlignment) {
  const family = familyOf(pal.font);
  const W = MAT_UNIT_W;
  const left = cut.x0 * W;
  const right = cut.x1 * W;
  const w = right - left;
  const top = cut.y1 * H + 10;
  c.save();
  c.scale(k, k);
  c.textBaseline = 'middle';
  if (pal.halo) {
    c.shadowColor = pal.ground;
    c.shadowBlur = Math.max(1, pal.halo === 'wide' ? 3 : 1.5) * k;
  }
  const font = (size: number, bold = false) => `${bold ? '700 ' : ''}${size}px ${family}`;
  const spacing = (px: number) => {
    if ('letterSpacing' in c) c.letterSpacing = `${px}px`;
  };
  const width = (str: string, size: number, bold = false, ls = 0) => {
    c.font = font(size, bold);
    spacing(ls);
    return c.measureText(str).width;
  };
  /** One line, cut with an ellipsis when it runs past `max` (numberOfLines 1). */
  const fitted = (str: string, size: number, max: number, bold = false, ls = 0) => {
    if (width(str, size, bold, ls) <= max) return str;
    let s = str;
    while (s.length > 1 && width(s + '\u2026', size, bold, ls) > max) s = s.slice(0, -1);
    return s + '\u2026';
  };
  const draw = (str: string, x: number, mid: number, size: number, color: string, o: { bold?: boolean; ls?: number; anchor?: 'left' | 'right' | 'center' } = {}) => {
    if (!str) return;
    c.font = font(size, o.bold);
    spacing(o.ls ?? 0);
    c.fillStyle = color;
    c.textAlign = o.anchor ?? 'left';
    c.fillText(str, x, mid);
  };
  const sideX = (side: 'left' | 'center' | 'right', itemW: number) => (side === 'left' ? left : side === 'center' ? left + (w - itemW) / 2 : right - itemW);

  if (t.dex) {
    const size = 56;
    const dexW = width(t.dex, size);
    const side = align.dex ?? 'right';
    draw(t.dex, sideX(side, dexW), H - 6 - size / 2, size, pal.watermark);
  }

  const nameSize = 27;
  const rowSize = 12.5;
  const labelSize = 9;
  const hpSize = rowSize * 1.1;
  const rarity = t.rarity.toUpperCase();
  const hpW = t.hp ? width(t.hp, hpSize, true) : 0;
  const rarW = rarity ? width(rarity, labelSize, false, 1.2) : 0;
  const hasCorner = !!(t.hp || t.rarity);
  const cornerW = hasCorner ? Math.min(w * 0.45, Math.max(hpW, rarW)) : 0;
  const nameW = t.name ? width(t.name, nameSize, true) : 0;
  const fit = nameFit(nameW, cornerW, w, 6);
  const nameScaled = nameSize * (align.name || fit.stacked || !hasCorner ? fit.scale : 1);
  const tight = fit.stacked && !align.name;
  let y = top;
  if (align.name || fit.stacked) {
    const side = align.name ?? 'left';
    const lh = nameScaled * (tight ? 1.05 : 1.15);
    const name = fitted(t.name, nameScaled, w, true);
    draw(name, sideX(side, width(name, nameScaled, true)), y + lh / 2, nameScaled, pal.ink, { bold: true });
    y += lh;
    if (hasCorner) {
      const lh2 = rowSize * (tight ? 1.15 : 1.3);
      const gap = t.hp && rarity ? 6 : 0;
      const start = sideX(side, Math.min(w, hpW + gap + rarW));
      draw(t.hp, start, y + lh2 / 2, hpSize, pal.ink, { bold: true });
      if (rarity) draw(fitted(rarity, labelSize, right - (start + hpW + gap), false, 1.2), start + hpW + gap, y + lh2 / 2 + 1, labelSize, pal.sub, { ls: 1.2 });
      y += lh2;
    }
  } else {
    const lh = nameScaled * 1.15;
    const name = fitted(t.name, nameScaled, w - (hasCorner ? cornerW + 6 : 0), true);
    draw(name, left, y + lh / 2, nameScaled, pal.ink, { bold: true });
    let cy = y;
    if (t.hp) {
      const lh2 = rowSize * 1.3;
      draw(t.hp, right, cy + lh2 / 2, hpSize, pal.ink, { bold: true, anchor: 'right' });
      cy += lh2;
    }
    if (rarity) {
      const lh3 = labelSize * 1.3;
      // Right-set with its trailing letter space, as the screen's text box ends.
      draw(fitted(rarity, labelSize, w * 0.45, false, 1.2), right + 1.2, cy + lh3 / 2, labelSize, pal.sub, { ls: 1.2, anchor: 'right' });
      cy += lh3;
    }
    y = Math.max(y + lh, cy);
  }

  const rowH = 24;
  const spare = H - cut.y1 * H - (38 + 18 + 14) - 24;
  const rows = t.rows.slice(0, Math.max(0, Math.floor(spare / rowH)));
  if (rows.length) {
    y += tight ? 6 : 10;
    c.shadowBlur = 0;
    c.fillStyle = pal.rule;
    c.fillRect(left, y, w, 1);
    y += 1;
    if (pal.halo) c.shadowBlur = Math.max(1, pal.halo === 'wide' ? 3 : 1.5) * k;
    for (const r of rows) {
      const mid = y + (rowH - 1) / 2;
      const lab = r.label.toUpperCase();
      const labW = width(lab, labelSize, false, 1.4);
      if (align.rows) {
        const val = fitted(r.value, rowSize, w - labW - 8);
        const pair = labW + 8 + width(val, rowSize);
        const start = sideX(align.rows, Math.min(w, pair));
        draw(lab, start, mid, labelSize, pal.label, { ls: 1.4 });
        draw(val, start + labW + 8, mid, rowSize, pal.value);
      } else {
        draw(lab, left, mid, labelSize, pal.label, { ls: 1.4 });
        draw(fitted(r.value, rowSize, w - labW - 6), right, mid, rowSize, pal.value, { anchor: 'right' });
      }
      y += rowH;
      const blur = c.shadowBlur;
      c.shadowBlur = 0;
      c.fillStyle = pal.rule;
      c.fillRect(left, y - 1, w, 1);
      c.shadowBlur = blur;
    }
  }
  c.restore();
}
