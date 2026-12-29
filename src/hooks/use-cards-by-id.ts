/**
 * A FEW CARDS BY ID, FOR A READER WITH NO CATALOGUE (MIC-118, QA finding art-looks-d-01).
 *
 * A signed-out visitor never loads the full catalogue (use-catalog's tier gate), so a public binder
 * shown in an art window drew the window over a blank: no name, no HP, no dex number. The Daily
 * Puzzle already answers this by asking the data server for its nine cards by id, the same public
 * call every cold-mode surface makes. This hook does the same for one page: it fetches the page's
 * cards and hands back a small catalogue built from them (data/stubCatalog), so every reader of
 * `catalog` on the page works unchanged.
 *
 * Asks nothing while `want` is false or the real catalogue is loaded. Fails soft: on an error the
 * page draws as before and waits for the catalogue.
 */
import { useEffect, useMemo, useState } from 'react';
import { fetchCardsByIds, type Catalog, type CatalogCard } from 'tcgscan-browse';

import { catalogFromCards } from '@/data/stubCatalog';

const CHUNK = 150;

export function useCardsById(want: boolean, catalog: Catalog | null, ids: readonly string[]): Catalog | null {
  const key = want && !catalog ? [...new Set(ids)].sort().join(',') : '';
  const [got, setGot] = useState<{ key: string; cards: CatalogCard[] } | null>(null);
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const all = key.split(',');
    // In pieces, so a whole binder's ids never make one over-long address.
    const pieces: string[][] = [];
    for (let i = 0; i < all.length; i += CHUNK) pieces.push(all.slice(i, i + CHUNK));
    Promise.all(pieces.map((ids) => fetchCardsByIds(ids)))
      .then((lists) => {
        const cards = lists.flat();
        if (!cancelled) setGot({ key, cards });
      })
      .catch(() => {
        // Fails soft: the window still draws; the text waits for the catalogue, if it ever comes.
      });
    return () => {
      cancelled = true;
    };
  }, [key]);
  const cards = got && got.key === key ? got.cards : null;
  return useMemo(() => (cards && cards.length ? catalogFromCards(cards) : null), [cards]);
}
