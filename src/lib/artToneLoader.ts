/**
 * A card's art window as pixels, for Match the art — native. No canvas to read, so a phone app
 * shows Match the art on the look's plain paper; the web and the share picture read the art.
 */
import type { Rect } from '@/data/artView';

export async function loadArtPixels(_uri: string, _rect: Rect): Promise<Uint8Array | null> {
  return null;
}
