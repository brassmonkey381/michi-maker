/**
 * MATCH THE ART (MIC-108 step 4): a card's paper and ink, read once per card and window and
 * shared by every pocket that shows it. The colour arithmetic is matStyle.ts artTone (pure, tested).
 */
import { useEffect, useState } from 'react';

import type { Rect } from '@/data/artView';
import { artTone, type ArtTone } from '@/data/matStyle';
import { loadArtPixels } from '@/lib/artToneLoader';

const settled = new Map<string, ArtTone | null>();
const pending = new Map<string, Promise<ArtTone | null>>();

const keyOf = (uri: string, r: Rect) => `${uri}|${r.x0},${r.y0},${r.x1},${r.y1}`;

function toneFor(uri: string, rect: Rect): Promise<ArtTone | null> {
  const key = keyOf(uri, rect);
  let p = pending.get(key);
  if (!p) {
    p = loadArtPixels(uri, rect).then((px) => {
      const t = px ? artTone(px) ?? null : null;
      settled.set(key, t);
      return t;
    });
    pending.set(key, p);
  }
  return p;
}

/** The card's tone, null until read (or when it cannot be). Undefined uri reads nothing. */
export function useArtTone(uri: string | undefined, rect: Rect): ArtTone | null {
  const key = uri ? keyOf(uri, rect) : '';
  const [loaded, setLoaded] = useState<{ key: string; tone: ArtTone | null } | null>(null);
  useEffect(() => {
    if (!uri || settled.has(key)) return;
    let live = true;
    toneFor(uri, rect).then((tone) => {
      if (live) setLoaded({ key, tone });
    });
    return () => {
      live = false;
    };
    // rect is in the key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!uri) return null;
  const known = settled.get(key);
  if (known !== undefined) return known;
  return loaded && loaded.key === key ? loaded.tone : null;
}
