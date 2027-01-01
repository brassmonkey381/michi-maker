/**
 * MATCH A PICTURE (MIC-137), web: the picked file drawn on a white canvas, long edge at most 768 px,
 * and exported as a JPEG. Always re-encoded through the canvas, which also drops EXIF (location,
 * device). Quality steps 0.85, 0.7, 0.55 until the base64 fits the function's limit; past that the
 * picture is given up (null), as is a file the browser cannot decode (some HEIC).
 * Same canvas calls as cutArt (lib/pageArt). Nothing here leaves the device.
 */
import type { ShrunkPicture } from '@/lib/shrinkForMatch';

export type { ShrunkPicture } from '@/lib/shrinkForMatch';

export const MAX_JPEG_CHARS = 400_000;
const LONG_EDGE = 768;
const QUALITIES = [0.85, 0.7, 0.55];
const SMALL_W = 32;

/**
 * Open the device's picture chooser (on a phone: the photo library or the camera). Resolves with
 * the file, or null when the chooser is closed without one (browsers that fire `cancel`).
 */
export function pickPictureFile(): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') return resolve(null);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

type Drawable = { source: CanvasImageSource; width: number; height: number; done: () => void };

async function decode(file: Blob): Promise<Drawable | null> {
  try {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close?.() };
  } catch {
    // Some browsers decode through an <img> what createImageBitmap refuses.
  }
  const href = URL.createObjectURL(file);
  try {
    const img = new window.Image();
    await new Promise<void>((ok, no) => {
      img.onload = () => ok();
      img.onerror = () => no(new Error('decode'));
      img.src = href;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(href) };
  } catch {
    URL.revokeObjectURL(href);
    return null;
  }
}

function paint(d: Drawable, w: number, h: number): CanvasRenderingContext2D | null {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(d.source, 0, 0, w, h);
  return ctx;
}

export async function shrinkForMatch(file: Blob): Promise<ShrunkPicture | null> {
  if (typeof document === 'undefined') return null;
  const d = await decode(file);
  if (!d) return null;
  try {
    if (!d.width || !d.height) return null;
    const scale = Math.min(1, LONG_EDGE / Math.max(d.width, d.height));
    const w = Math.max(1, Math.round(d.width * scale));
    const h = Math.max(1, Math.round(d.height * scale));
    const big = paint(d, w, h);
    if (!big) return null;
    let thumbUrl = '';
    for (const q of QUALITIES) {
      const url = big.canvas.toDataURL('image/jpeg', q);
      const b64 = url.slice(url.indexOf(',') + 1);
      if (url.startsWith('data:image/jpeg') && b64.length <= MAX_JPEG_CHARS) {
        thumbUrl = url;
        break;
      }
    }
    if (!thumbUrl) return null;
    const sw = SMALL_W;
    const sh = Math.max(1, Math.round((SMALL_W * h) / w));
    const small = paint(d, sw, sh);
    if (!small) return null;
    const { data } = small.getImageData(0, 0, sw, sh);
    const rgb = new Uint8Array(sw * sh * 3);
    for (let i = 0, j = 0; i < data.length; i += 4, j += 3) rgb.set([data[i], data[i + 1], data[i + 2]], j);
    return { jpeg: thumbUrl.slice(thumbUrl.indexOf(',') + 1), thumbUrl, rgb };
  } catch {
    return null;
  } finally {
    d.done();
  }
}
