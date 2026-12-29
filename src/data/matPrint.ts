/**
 * PRINTED MATS THAT MATCH THE SCREEN (MIC-114, owner 2026-12-28: "teach the print file to print
 * daylight, pictures, and page art, and any custom art window mats made").
 *
 * A printed mat is drawn in two layers. The BACKDROP is one picture per mat, made in the browser
 * (lib/matPrintArt): the paper, the mat's picture (the whole picture on this card, or this pocket's
 * slice of one picture across the page, page art included) and the scrim under the text. The
 * WORDS go over it as vectors in the colours the screen uses (matStyle.ts matPalette). This file is
 * the pure half: where the picture sits on a card, where the scrim starts, and which colours the
 * screen would pick, all from the same functions the stock card on screen calls.
 *
 * Two things cannot match, on purpose: the hole is the card's real art window (a paper mat is cut
 * where the card's art is, while the screen's "nine equal cards" grows the art a little taller),
 * and the page's shared facts line has no single place on separate mats, so every mat prints its
 * own rows.
 *
 * PURE: no react-native, so `node --test` reaches all of it.
 */
import { CARD_ASPECT, POCKET_GAP_RATIO } from './binderLayout.ts';
import { drawnMat, luminanceUnder, matPalette, pageFitFor, stockCardRects, type ArtTone, type LuminanceSample, type MatPalette, type MatStyle } from './matStyle.ts';

/** The card the screen lays a stock card out on, in screen units (stockCardRects): 300 wide. */
export const MAT_UNIT_W = 300;
export const MAT_UNIT_H = MAT_UNIT_W * CARD_ASPECT;

/** A rectangle in card units (0..MAT_UNIT_W across, 0..MAT_UNIT_H down); it may run past the card. */
export interface UnitRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where a mat sits on its page, for a picture across the page. Rows and columns from 0. */
export interface MatSpot {
  row: number;
  col: number;
  rows: number;
  cols: number;
}

/**
 * This pocket's slice of a page-wide picture, as the screen's spreadSlice has it: the whole grid
 * box, moved so this pocket sits at the origin. Undefined for a picture worn whole on each card.
 */
export function matSlice(style: MatStyle | undefined, spot: MatSpot): UnitRect | undefined {
  const mat = drawnMat(style);
  if (!mat?.picture || mat.spread !== 'page') return undefined;
  const gap = MAT_UNIT_W * POCKET_GAP_RATIO;
  return {
    left: spot.col ? -spot.col * (MAT_UNIT_W + gap) : 0,
    top: spot.row ? -spot.row * (MAT_UNIT_H + gap) : 0,
    width: MAT_UNIT_W * spot.cols + gap * (spot.cols - 1),
    height: MAT_UNIT_H * spot.rows + gap * (spot.rows - 1),
  };
}

/**
 * Where the picture is drawn, in card units: cover-fit into its box (this card, or the slice's grid
 * box), centred, as the screen's contentFit="cover" draws it. `imgW` and `imgH` are its pixels.
 */
export function pictureRect(imgW: number, imgH: number, slice: UnitRect | undefined): UnitRect {
  const box = slice ?? { left: 0, top: 0, width: MAT_UNIT_W, height: MAT_UNIT_H };
  if (!(imgW > 0) || !(imgH > 0)) return box;
  const scale = Math.max(box.width / imgW, box.height / imgH);
  const w = imgW * scale;
  const h = imgH * scale;
  return { left: box.left + (box.width - w) / 2, top: box.top + (box.height - h) / 2, width: w, height: h };
}

/**
 * The page's colours, worked out as the screen does for the same mats: one Auto scrim, outline and
 * watermark for the whole page (pageFitFor over every mat's slice), the ink under each mat's text
 * when it follows the picture, and each card's own paper for Match the art.
 * `slices[i]` is mat i's slice (matSlice), `tones[i]` its card's tone (artTone) or undefined.
 */
export function printPalettes(style: MatStyle | undefined, sample: LuminanceSample | null | undefined, slices: readonly (UnitRect | undefined)[], tones: readonly (ArtTone | undefined)[]): MatPalette[] {
  const mat = drawnMat(style);
  const n = Math.max(slices.length, tones.length);
  const fit = mat?.picture && mat.adapt && sample ? pageFitFor(mat, sample, slices, MAT_UNIT_W, MAT_UNIT_H) : undefined;
  const text = stockCardRects(MAT_UNIT_W, MAT_UNIT_H, mat?.align?.dex).text;
  return Array.from({ length: n }, (_, i) => {
    const sl = slices[i];
    const luminance = mat?.picture && mat.autoInk && sample
      ? luminanceUnder(sample, sl ? { width: sl.width, height: sl.height } : { width: MAT_UNIT_W, height: MAT_UNIT_H }, { ...text, left: (sl ? -sl.left : 0) + text.left, top: (sl ? -sl.top : 0) + text.top })
      : undefined;
    return matPalette(style, luminance, fit, tones[i]);
  });
}

/** The scrim's fade, in card units, as the stock card draws it (14 at a 300-wide card). */
export const SCRIM_FADE = 14;

/**
 * Where the scrim starts on a printed mat, in card units from the top: at the foot of the hole, so
 * the picture stays whole round the window and the text block below is tinted. `holeBottom` is the
 * hole's lower edge as a card fraction (the cut's y1).
 */
export function scrimTop(holeBottom: number): number {
  return Math.min(MAT_UNIT_H, Math.max(0, holeBottom * MAT_UNIT_H));
}

/** The PDF's standard face for a mat font: Times for serif, Courier for mono, Helvetica otherwise. */
export function printFace(font: MatPalette['font']): 'times' | 'courier' | 'helvetica' {
  return font === 'serif' ? 'times' : font === 'mono' ? 'courier' : 'helvetica';
}
