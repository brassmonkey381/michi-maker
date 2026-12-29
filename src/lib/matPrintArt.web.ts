/**
 * THE PRINTED MAT'S BACKDROP (MIC-114), web: one picture per mat with the paper, the mat's picture
 * (whole, or this pocket's slice of a page-wide one, page art included) and the scrim under the
 * text, made on a canvas from the same numbers the screen uses (data/matPrint.ts). The words are
 * not in it: the PDF sets them as vectors on top. A picture that cannot be read leaves the mat on
 * its plain paper, never a missing mat.
 */
import type { Rect } from '@/data/artView';
import { createWebArtLoader, type LoadedArt } from '@/data/fillSheetArt';
import { MAT_UNIT_H, MAT_UNIT_W, SCRIM_FADE, matSlice, pictureRect, printPalettes, scrimTop, type MatSpot } from '@/data/matPrint';
import { artTone, drawnMat, withAlphaHex, type MatPalette, type MatStyle } from '@/data/matStyle';
import { cardThumbUrl } from 'tcgscan-browse';

import { loadArtPixels } from '@/lib/artToneLoader';
import { loadLuminanceSample } from '@/lib/luminanceLoader';

export interface PrintMatIn {
  spot: MatSpot;
  /** The hole, in card fractions (the card's own art window). */
  cut: Rect;
  cardId?: string;
}

export interface PrintMatOut {
  palette: MatPalette;
  /** Paper, picture and scrim for the whole card, or null for a plain paper the PDF fills itself. */
  backdrop: LoadedArt | null;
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
  return Promise.all(mats.map(async (m, i) => {
    const palette = palettes[i];
    if (!bitmap || !palette.picture) return { palette, backdrop: null };
    return { palette, backdrop: await backdrop(bitmap, palette, slices[i], m.cut, preview) };
  }));
}

/** ~300 dpi on a 2.5 inch card; half for a preview. */
const PX_W = 750;

async function backdrop(bitmap: ImageBitmap, pal: MatPalette, slice: ReturnType<typeof matSlice>, cut: Rect, preview: boolean): Promise<LoadedArt | null> {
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
  const r = pictureRect(bitmap.width, bitmap.height, slice);
  ctx.drawImage(bitmap, r.left * k, r.top * k, r.width * k, r.height * k);
  if (pal.scrim > 0) {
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
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', preview ? 0.8 : 0.92));
  if (!blob) return null;
  return { bytes: new Uint8Array(await blob.arrayBuffer()), kind: 'jpg', width: w, height: h };
}
