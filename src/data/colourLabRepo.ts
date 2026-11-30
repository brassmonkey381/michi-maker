/**
 * THE COLOUR LAB'S READS (MIC-080 round 2). For one of Discover's eight swatches: which cards are
 * in the colour and by how much (the palette index, data/colourFamilies), the binders Discover
 * shows for it (data/discoverSearch.colourFamilyRows, the same call), and the binders that only
 * just missed, each with every public page scored the way the server scores it (data/colourLab).
 * READ ONLY: one read-only RPC and public selects. No analytics events.
 */
import { srgbToLab, type Lab } from 'tcgscan-browse';

import { hydrateRankedBinders, searchBinderPagesByShares, type RankedBinderRow } from '@/data/binderRepo';
import type { DemoBinder } from '@/data/binderTypes';
import {
  cardsInFamily,
  CARD_MIN_SHARE,
  PAGE_MATCH_BAR,
  PAGE_MATCH_MIN_CARDS,
  PAGE_SHARE_FLOOR,
  type ColourFamily,
} from '@/data/colourFamilies';
import { NEAR_FRACTION, publicPageNumbers, scorePage, type ScoredPage } from '@/data/colourLab';
import { colourFamilyRows, SWATCHES } from '@/data/discoverSearch';
import { colorIndexHolding, loadedColorIndexes, loadPokemonColorIndexes } from '@/lib/colorIndexes';

export interface ColourLabBinder {
  binder: DemoBinder;
  /** Discover shows it for this colour, and where (1-based), or null when it does not. */
  discoverRank: number | null;
  /** The page numbers the server matched (what Discover's "N pink pages" counts). */
  serverPages: number[];
  pages: { page: DemoBinder['pages'][number]; score: ScoredPage }[];
}

export interface ColourLab {
  family: ColourFamily;
  hex: string;
  bar: number;
  nearBar: number;
  minCards: number;
  floor: number;
  /** Cards in the index whose art is at least CARD_MIN_SHARE this colour. */
  cardCount: number;
  cardFloor: number;
  /** How many binders Discover shows. */
  discoverCount: number;
  binders: ColourLabBinder[];
  /** Every card's share of the colour (cards under the card floor are absent). */
  shareOf: Map<string, number>;
  ms: number;
}

const LIMIT = 40;

export async function runColourLab(family: ColourFamily): Promise<ColourLab> {
  const t0 = Date.now();
  const sw = SWATCHES.find((s) => s.name === family)!;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(sw.hex.slice(i, i + 2), 16));
  await loadPokemonColorIndexes();
  const indexes = loadedColorIndexes();
  if (!indexes.length) throw new Error('The palette index did not load.');
  const { ids, shares } = cardsInFamily(indexes, family, srgbToLab(r, g, b));
  const shareOf = new Map(ids.map((id, i) => [id, shares[i]]));
  const bar = PAGE_MATCH_BAR[family];
  const nearBar = Math.round(bar * NEAR_FRACTION * 1000) / 1000;

  // What Discover shows, and a wider net down to the near-miss bar.
  const [shown, wide] = await Promise.all([
    colourFamilyRows(family),
    searchBinderPagesByShares(ids, shares, { minShare: nearBar, minCards: PAGE_MATCH_MIN_CARDS, floor: PAGE_SHARE_FLOOR, limit: LIMIT }),
  ]);
  const rank = new Map((shown ?? []).map((row, i) => [row.binder_id, i + 1]));
  const serverPages = new Map((shown ?? []).map((row) => [row.binder_id, (row.match_pages ?? []).map(Number)]));
  // Discover's own first, in its order, then the near-only binders.
  const rows: RankedBinderRow[] = [...(shown ?? [])];
  for (const row of wide ?? []) if (!rank.has(row.binder_id)) rows.push(row);
  // Whole binders: without face_page_id the hydrate fetches every visible page.
  const whole = await hydrateRankedBinders(rows.slice(0, LIMIT).map((row) => ({ ...row, face_page_id: undefined })));

  const opts = { bar, minCards: PAGE_MATCH_MIN_CARDS, floor: PAGE_SHARE_FLOOR, nearFraction: NEAR_FRACTION };
  const binders: ColourLabBinder[] = whole.map((binder) => {
    const numbers = publicPageNumbers(binder.pages);
    const pages = binder.pages
      .filter((p) => numbers.has(p.id))
      .map((page) => ({
        page,
        score: scorePage(
          {
            id: page.id,
            pageNo: numbers.get(page.id)!,
            held: page.moderationHold === true,
            cardIds: page.slots.map((s) => s.cardId).filter((id): id is string => !!id),
          },
          shareOf,
          opts,
        ),
      }));
    return { binder, discoverRank: rank.get(binder.id) ?? null, serverPages: serverPages.get(binder.id) ?? [], pages };
  });
  return {
    family,
    hex: sw.hex,
    bar,
    nearBar,
    minCards: PAGE_MATCH_MIN_CARDS,
    floor: PAGE_SHARE_FLOOR,
    cardCount: ids.length,
    cardFloor: CARD_MIN_SHARE,
    discoverCount: shown?.length ?? 0,
    binders,
    shareOf,
    ms: Date.now() - t0,
  };
}

/** A card's three art colours with their weights, for the swatch strip. */
export function cardColours(cardId: string): Lab[] {
  return colorIndexHolding(cardId)?.colors(cardId, 'art') ?? [];
}
