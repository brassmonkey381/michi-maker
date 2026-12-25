/**
 * SUGGESTED BACKGROUNDS for a mat (MIC-108 step 4): the presets and the artists shelf, ranked by
 * colour against the cards it would sit behind (data/suggestBackgrounds.ts). The cards' palettes
 * come from the colour index the browser already loads for colour search; each picture is read
 * once from its thumbnail (web; a phone app shows no suggestions). Off until `enabled`.
 */
import { useEffect, useMemo, useState } from 'react';
import { useColorIndex } from 'tcgscan-browse';

import type { ShelfPiece } from '@/data/artists';
import { presetsOf } from '@/data/presetBackdrops';
import { pictureLab, rankBackgrounds, type WeightedLab } from '@/data/suggestBackgrounds';
import { loadArtPixels } from '@/lib/artToneLoader';

export interface Suggestion {
  id: string;
  url: string;
  thumb: string;
  label: string;
}

const WHOLE = { x0: 0, y0: 0, x1: 1, y1: 1 };
const palettes = new Map<string, WeightedLab[]>();
const reading = new Set<string>();

export function useSuggestedBackgrounds(cardIds: readonly string[], artists: readonly ShelfPiece[], enabled: boolean): Suggestion[] {
  const index = useColorIndex(enabled && cardIds.length > 0);
  const candidates = useMemo<Suggestion[]>(
    () => [
      ...[...presetsOf('texture'), ...presetsOf('theme')].map((p) => ({ id: `preset-${p.id}`, url: p.url, thumb: p.thumb, label: p.label })),
      ...artists.map((a) => ({ id: `artist-${a.id}`, url: a.url, thumb: a.url, label: a.title })),
    ],
    [artists],
  );
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    for (const c of candidates) {
      if (palettes.has(c.thumb) || reading.has(c.thumb)) continue;
      reading.add(c.thumb);
      void loadArtPixels(c.thumb, WHOLE).then((px) => {
        palettes.set(c.thumb, px ? pictureLab(px) : []);
        if (live) setTick((t) => t + 1);
      });
    }
    return () => {
      live = false;
    };
  }, [enabled, candidates]);
  return useMemo(() => {
    if (!enabled || !index?.ready) return [];
    const cards = cardIds.map((id) => index.colors(id, 'art'));
    return rankBackgrounds(cards, candidates.map((c) => ({ ...c, lab: palettes.get(c.thumb) ?? [] })));
    // tick: a picture's palette arrived
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, index, cardIds, candidates, tick]);
}
