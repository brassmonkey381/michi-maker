/**
 * BINDERS AS A GRID OF COVERS, ALL AT ONCE (MIC-017, 2026-11-08: "My Binders: B3's cover grid,
 * more binders visible at once"; Discover without a featured slot). The carousel showed one binder
 * per screen on a phone and paged sideways; a shelf of binders reads better as a wall you scan.
 *
 * Columns come from the measured width, between `minCols` and `maxCols`, with tiles no narrower
 * than `minTile`: My Binders asks for 3 on a phone and up to 6 on a desk, Discover for 2 and 5.
 * Each tile is the shared BinderThumb (its cover or first page, title, details), so the grid and
 * the carousels elsewhere show the same face for a binder. `leading` draws one more cell
 * before the first binder, at the tile's size (My Binders' New binder, first on page 1: MIC-090).
 */
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { BinderThumb } from '@/components/binder/BinderThumb';
import { PagedCarousel } from '@/components/PagedCarousel';
import type { DemoBinder } from '@/data/binderTypes';

export function BinderCoverGrid({
  binders,
  onOpen,
  accessory,
  footer,
  badge,
  leading,
  minTile = 104,
  minCols = 2,
  maxCols = 6,
  gap = 12,
  pageSize,
  testID,
}: {
  binders: readonly DemoBinder[];
  onOpen: (id: string) => void;
  /** A small control on each tile (the ⋯ menu for your own binders). */
  accessory?: (binder: DemoBinder) => ReactNode;
  /** MIC-059: a line under each tile's preview (how much of the binder is owned). */
  footer?: (binder: DemoBinder) => ReactNode;
  /** A chip on each preview's bottom-left (BinderThumb cornerBadge). */
  badge?: (binder: DemoBinder) => string | null;
  /**
   * One more cell before the binders, given the tile width (a New binder tile). It stretches to the
   * height of the tiles beside it.
   */
  leading?: (tileWidth: number) => ReactNode;
  minTile?: number;
  minCols?: number;
  maxCols?: number;
  gap?: number;
  /**
   * AT MOST THIS MANY A PAGE, IN A CAROUSEL (owner, 2026-11-11: "My Binders GRID MODE should show
   * only 10 at a time max in the grid (scale based on screen width), with a carousel for
   * navigating"). The columns still come from the width; a page holds as many whole rows as stay
   * within pageSize (5 x 2 on a desk, 3 x 3 on a phone), paged with the Discover carousel.
   */
  pageSize?: number;
  testID?: string;
}) {
  const [width, setWidth] = useState(0);
  const cols = width > 0 ? Math.max(minCols, Math.min(maxCols, Math.floor((width + gap) / (minTile + gap)))) : minCols;
  const tileWidth = width > 0 ? Math.floor((width - gap * (cols - 1)) / cols) : 0;
  if (pageSize && tileWidth > 0) {
    const perPage = Math.max(cols, Math.floor(pageSize / cols) * cols);
    // The leading cell (New binder) counts as one tile, so page 1 holds one fewer binder.
    const cells: (DemoBinder | null)[] = [...(leading ? [null] : []), ...binders];
    const pages: ReactNode[] = [];
    for (let i = 0; i < cells.length; i += perPage) {
      pages.push(
        <View key={i} style={[styles.grid, { gap, width }]}>
          {cells.slice(i, i + perPage).map((binder) =>
            binder ? (
              <BinderThumb key={binder.id} binder={binder} width={tileWidth} onPress={() => onOpen(binder.id)} accessory={accessory?.(binder)} footer={footer?.(binder)} cornerBadge={badge?.(binder)} />
            ) : (
              <View key="leading" style={styles.leading}>{leading?.(tileWidth)}</View>
            ),
          )}
        </View>,
      );
    }
    return (
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} testID={testID}>
        <PagedCarousel width={width} pages={pages} prevLabel="Previous binders" nextLabel="More binders" />
      </View>
    );
  }
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={[styles.grid, { gap }]} testID={testID}>
      {tileWidth > 0 && leading ? <View style={styles.leading}>{leading(tileWidth)}</View> : null}
      {tileWidth > 0
        ? binders.map((binder) => (
            <BinderThumb key={binder.id} binder={binder} width={tileWidth} onPress={() => onOpen(binder.id)} accessory={accessory?.(binder)} footer={footer?.(binder)} cornerBadge={badge?.(binder)} />
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start' },
  leading: { alignSelf: 'stretch' },
});
