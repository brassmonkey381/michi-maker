/**
 * SUGGESTED BACKGROUNDS for a mat (MIC-108 step 4): the scene presets and the artists shelf,
 * ranked by colour against the cards it would sit behind (data/suggestBackgrounds.ts). Cards
 * (their art windows) and pictures (their thumbnails) are read the same way, once each, so both
 * sides are measured alike. Web only: a phone app shows no suggestions. Off until `enabled`.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { cardThumbUrl } from 'tcgscan-browse';

import { ART_WINDOW, type Rect } from '@/data/artView';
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

const WHOLE: Rect = { x0: 0, y0: 0, x1: 1, y1: 1 };
const palettes = new Map<string, WeightedLab[]>();
const reading = new Set<string>();

export function useSuggestedBackgrounds(cardIds: readonly string[], artists: readonly ShelfPiece[], enabled: boolean): Suggestion[] {
  const candidates = useMemo<Suggestion[]>(
    () => [
      // Scenes only: paper, foil and marble are no answer to "what goes with these cards".
      ...presetsOf('theme').map((p) => ({ id: `preset-${p.id}`, url: p.url, thumb: p.thumb, label: p.label })),
      ...artists.map((a) => ({ id: `artist-${a.id}`, url: a.url, thumb: a.url, label: a.title })),
    ],
    [artists],
  );
  // Keyed on the ids themselves: a caller builds a new array every render, and an effect re-run
  // per render would drop every finished read's refresh.
  const idsKey = cardIds.join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cardUris = useMemo(() => cardIds.map((id) => cardThumbUrl(id, 640)), [idsKey]);
  const [tick, setTick] = useState(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const read = (uri: string, rect: Rect) => {
      if (palettes.has(uri) || reading.has(uri)) return;
      reading.add(uri);
      void loadArtPixels(uri, rect).then((px) => {
        palettes.set(uri, px ? pictureLab(px) : []);
        if (mounted.current) setTick((t) => t + 1);
      });
    };
    for (const c of candidates) read(c.thumb, WHOLE);
    for (const u of cardUris) read(u, ART_WINDOW);
  }, [enabled, candidates, cardUris]);
  return useMemo(() => {
    // Wait for every card, so the row does not reshuffle as they arrive.
    if (!enabled || cardUris.some((u) => !palettes.has(u))) return [];
    const cards = cardUris.map((u) => palettes.get(u) ?? []);
    return rankBackgrounds(cards, candidates.map((c) => ({ ...c, lab: palettes.get(c.thumb) ?? [] })));
    // tick: a palette arrived
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, cardUris, candidates, tick]);
}
