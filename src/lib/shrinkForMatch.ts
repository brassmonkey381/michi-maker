/**
 * MATCH A PICTURE (MIC-137): the picture, made small on the device before anything is sent.
 * The work is web only (shrinkForMatch.web.ts, a canvas); native has no file picker and `?dev=1`
 * is always off there, so this stub answers null and the doors never show.
 */

/** A picked picture, ready to send: JPEG base64 (no data: prefix), a data URL to show, and a 32 px wide copy's pixels. */
export type ShrunkPicture = {
  /** JPEG, base64, no `data:` prefix, at most MAX_JPEG_CHARS long. */
  jpeg: string;
  /** The same JPEG as a data URL, for the thumbnail. */
  thumbUrl: string;
  /** A 32 px wide copy, three bytes a pixel (for pictureLab). */
  rgb: Uint8Array;
};

/** The longest base64 string the art-match function accepts (its own check is the same number). */
export const MAX_JPEG_CHARS = 400_000;

/** Open the device's picture chooser. Native: null. */
export async function pickPictureFile(): Promise<Blob | null> {
  return null;
}

/** Draw, shrink and re-encode a picture. Native: null. */
export async function shrinkForMatch(_file: Blob): Promise<ShrunkPicture | null> {
  return null;
}
