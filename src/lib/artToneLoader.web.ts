/**
 * A card's art window reduced to a few hundred pixels, for Match the art (matStyle.ts artTone) —
 * web. Same path as luminanceLoader.web.ts: fetched with CORS, shrunk on a canvas, read back.
 * Any failure is null, and the pocket keeps the look's plain paper.
 */
import type { Rect } from '@/data/artView';

const GRID_W = 32;

export async function loadArtPixels(uri: string, rect: Rect): Promise<Uint8Array | null> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return null;
  let bitmap: ImageBitmap | null = null;
  try {
    const res = await fetch(uri, { mode: 'cors' });
    if (!res.ok) return null;
    bitmap = await createImageBitmap(await res.blob());
    const sx = rect.x0 * bitmap.width;
    const sy = rect.y0 * bitmap.height;
    const sw = (rect.x1 - rect.x0) * bitmap.width;
    const sh = (rect.y1 - rect.y0) * bitmap.height;
    if (!(sw > 0 && sh > 0)) return null;
    const lw = GRID_W;
    const lh = Math.max(1, Math.round((lw * sh) / sw));
    const canvas = document.createElement('canvas');
    canvas.width = lw;
    canvas.height = lh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, lw, lh);
    const { data } = ctx.getImageData(0, 0, lw, lh);
    const rgb = new Uint8Array(lw * lh * 3);
    for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
      rgb[j] = data[i];
      rgb[j + 1] = data[i + 1];
      rgb[j + 2] = data[i + 2];
    }
    return rgb;
  } catch {
    return null;
  } finally {
    bitmap?.close?.();
  }
}
