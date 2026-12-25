import { Image } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import type { CardAction } from 'tcgscan-browse';

import Animated, { type SharedValue } from 'react-native-reanimated';

import { ArtistShelf } from '@/components/binder/ArtistShelf';
import { ArtUploadButton } from '@/components/binder/ArtUploadButton';
import { ArtworkPanel } from '@/components/binder/ArtworkPanel';
import { DockRailFace, markDockOpened } from '@/components/binder/DockRailFace';
import { useDockResize } from '@/components/binder/DockResizeHandle';
import { CardBrowse } from '@/components/binder/CardBrowse';
import { ThemedText } from '@/components/themed-text';
import { DropdownSelect } from '@/components/ui/DropdownSelect';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Checklist, Field, InlineButton, Segmented } from '@/components/ui/modal/ModalParts';
import { THEME_FAMILIES, themeBackgroundDataUri } from '@/data/themeBackgrounds';
import type { ArtAttribution } from '@/data/artworkLibrary';
import type { DemoPage, DemoSlot } from '@/data/binderTypes';
import type { SavedSlice } from '@/data/savedSlices';
import { useCatalog } from '@/hooks/use-catalog';
import { useOwnedCards } from '@/hooks/use-owned-cards';
import type { CatalogCard } from '@/lib/catalog';
import { Palette, Radius, Weight, FontSize } from '@/constants/theme';
import { flatChip, sheet } from '@/constants/ui';
import { cardPictureAction } from '@/lib/cardPicture';
import { pickerPrimaryLabel, pickerSelectedCard, pickerTitle } from '@/data/pickerCopy';

/**
 * MIC-086 ('dev'): the narrow sheet on the one modal shell (a 44 pt ×, the shared Segmented for
 * the tabs, 44 pt swatches and a Shape dropdown on Insert). The docked column is a column of the
 * page, not a modal, and stays its own container.
 */

/** Tasteful tonal inserts for filling a pocket with negative space. */
const INSERT_TONES: { label: string; color: string }[] = [
  { label: 'Cream', color: '#F3ECDD' },
  { label: 'Sand', color: '#E4D5BB' },
  { label: 'Slate', color: '#5C6B7A' },
  { label: 'Dusk', color: '#3B3A52' },
  { label: 'Blush', color: '#E9CBD1' },
  { label: 'Sky', color: '#C7DBE8' },
  { label: 'Charcoal', color: '#2A2A30' },
];

/** How many palettes the themed-background cycle steps through (the richest family's count). */
const MAX_PALETTES = Math.max(1, ...THEME_FAMILIES.map((f) => f.themes.length));

/**
 * Placement footprints, with their real Michi-method print sizes. The michi insert grid is a
 * consistent 7cm × 9.5cm per cell (so 1×2 = the "2-horizontal" 14×9.5cm insert, 2×2 = the
 * 4-card 14×19cm insert, 3×3 = the full-page 21×28.5cm). A real card is portrait (63×88), an
 * aspect only square blocks (1×1, 2×2, 3×3) preserve — so only those carry cards; artwork
 * panels + tonal inserts take any shape (cropped/chosen to fit). See woahpoke.com/michi-method.
 */
const CELL_W_CM = 7;
const CELL_H_CM = 9.5;
const cm = (rows: number, cols: number) => `${cols * CELL_W_CM}×${rows * CELL_H_CM}cm`;

const SHAPES: { label: string; name: string; rows: number; cols: number; size: string }[] = [
  { label: '1×1', name: 'Single', rows: 1, cols: 1, size: cm(1, 1) },
  { label: '1×2', name: '1×2', rows: 1, cols: 2, size: cm(1, 2) },
  { label: '2×1', name: '2×1', rows: 2, cols: 1, size: cm(2, 1) },
  { label: '2×2', name: '2×2', rows: 2, cols: 2, size: cm(2, 2) },
  { label: '1×3', name: '1×3', rows: 1, cols: 3, size: cm(1, 3) },
  { label: '3×1', name: '3×1', rows: 3, cols: 1, size: cm(3, 1) },
  { label: '2×3', name: '2×3', rows: 2, cols: 3, size: cm(2, 3) },
  { label: '3×2', name: '3×2', rows: 3, cols: 2, size: cm(3, 2) },
  { label: '3×3', name: 'Full page', rows: 3, cols: 3, size: cm(3, 3) },
];

type PickerTab = 'cards' | 'artwork' | 'insert';
const TABS: { id: PickerTab; label: string }[] = [
  { id: 'cards', label: 'Cards' },
  { id: 'artwork', label: 'Artwork' },
  { id: 'insert', label: 'Insert' },
];

interface CardPickerProps {
  visible: boolean;
  page: DemoPage | null;
  cell: { row: number; col: number } | null;
  slot?: DemoSlot | null;
  onClose: () => void;
  /** Returns false when nothing was placed (no pocket, a full page, a question first): the quick button then shows no check. */
  onPickCard: (cardId: string, card?: CatalogCard) => boolean | void;
  onPickVUnion: (pieces: readonly string[]) => void;
  /** Batch-add the multi-selected cards to the binder ("Add all to a binder"). */
  onPickCards?: (cardIds: string[], cards?: CatalogCard[], action?: number) => void;
  /** "Add all N cards" over a result (MIC-091); omit to hide it. */
  onAddAllResults?: (cardIds: string[], cards: CatalogCard[], total: number) => void;
  /** The selection panel's add buttons (CardBrowse.pickCardsActions). */
  pickCardsActions?: readonly string[];
  /** Place a custom artwork image (a themed background) at the chosen shape. */
  onPickArtwork: (imageUrl: string, rowSpan: number, colSpan: number) => void;
  /** Save the embedded Slice Studio's pieces to the slice tray (Artwork tab). */
  onSaveSlices: (slices: SavedSlice[]) => void;
  /* The Artwork tab is the slice tray now, so it needs the tray's wiring: which piece is armed,
     and the four things you can do to a piece. All optional so the picker still renders without
     them (the narrow sheet on a surface that has no tray). */
  armedSliceId?: string | null;
  onArmSlice?: (slice: SavedSlice | null) => void;
  onSliceDragStart?: (slice: SavedSlice) => void;
  onSliceDrop?: (slice: SavedSlice, windowX: number, windowY: number) => void;
  onRemoveSlice?: (slice: SavedSlice) => void;
  /** Opens the Slice Studio full-screen — the workspace does not fit in a panel. */
  onOpenStudio?: () => void;
  ghostOn: SharedValue<number>;
  ghostX: SharedValue<number>;
  ghostY: SharedValue<number>;
  /** Whether to render as a docked column — decided by the screen, which sizes the page. */
  docked?: boolean;
  /** How wide that column should be. Elastic: it is whatever the page did not need. */
  dockWidth?: number;
  /** What the collapsed rail says it is. A 34px bar with only a chevron is a mystery. */
  collapsedLabel?: string;
  /**
   * DRAGGING THE INNER EDGE. Omit `onResize` and the edge is not draggable at all, which is what
   * every caller but the editor wants. `resizeMin`/`resizeMax` are computed by the caller from
   * constants — never from the page's measured width, or the panel and the page would chase each
   * other. `resizeOffset` is the live px delta the handle writes on the UI thread.
   */
  onResize?: (px: number) => void;
  onResizeReset?: () => void;
  resizeMin?: number;
  resizeMax?: number;
  /** Live tray size + the account's artwork cap (Infinity = uncapped) — gates the studio's Save. */
  trayCount?: number;
  trayLimit?: number;
  /** The card tray (CardTray), drawn under the header on every tab. The editor owns its wiring. */
  trayHead?: ReactNode;
  /** Guests can't keep artworks (cap 0): the studio shows a sign-in note, not an upgrade pitch. */
  guest?: boolean;
  /** A denser card grid (MIC-017: picking for the editor hand on desktop). */
  dense?: boolean;
  /** Opened from the hand's Search: nothing in the browser names a pocket (owner, 2026-11-12). */
  toHand?: boolean;
  onPickInsert: (color: string, rowSpan: number, colSpan: number) => void;
  /**
   * A PICTURE INSERT (owner, 2026-11-03: "allow uploading as inserts too"): an upload of your own
   * or an artist's piece, placed at the chosen shape like a tonal insert is. Credited and capped
   * exactly as the Add art sheet's pictures are, because it is the same art entering the account.
   */
  onPickPictureInsert?: (imageUrl: string, attribution: ArtAttribution, rowSpan: number, colSpan: number) => void;
  onClear: () => void;
  /** One-shot "find similar to all" seed (binder multi-select → this picker). Applied on the
   *  card browser's mount; bypasses the broadcast command bus so it can't be intercepted. */
  initialSimilar?: string[];
  /** One-shot palette seed from a pocket's Colors button; handed straight to CardBrowse. */
  paletteSeed?: { cardId: string } | null;
  /** Passed to CardBrowse: what to do when a free/guest user asks for a similarity search.
   *  The editor owns a cap gate, so the refusal here is the same dialog every other wall shows. */
  onSimilarLocked?: () => void;
  /** A locked theme: typed into the picker's search box. Shown as a toast, never a navigation. */
  onThemeLocked?: () => void;
  /** The editor's toast, for the card sheet's Share picture (MIC-032). */
  onToast?: (message: string) => void;
  /** A line drawn above the head, from the first-pocket walkthrough. Absent for everyone else. */
  banner?: ReactNode;
  /** Docked only: the column is tucked away to a rail, so the binder gets the width back. Owned by
   *  BinderScreen because the page's layout budget has to change with it, not merely the picker. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

/**
 * Below this the screen cannot hold a binder page AND a picker side by side, so the picker goes
 * back to being a sheet over the page. Above it, hiding the binder to choose a card for the binder
 * is simply a worse product.
 */
export const CARD_PICKER_DOCK_MIN_WIDTH = 1100;
/** Wide enough for the browse grid's 140px tiles three across, plus its chrome. */
export const CARD_PICKER_DOCK_WIDTH = 460;
/**
 * Collapsed, the dock leaves behind a rail. 34px was "just wide enough to grab", and that turned
 * out to be the whole problem: at that width it read as a border, people did not know the card
 * browser and the art tray were there, and a binder's two most useful tools went unfound (owner
 * decision 2026-09-10). Wide enough now to carry a real button, a readable name and a grip.
 */
export const CARD_PICKER_RAIL_WIDTH = 56;

export function CardPicker({
  visible,
  page,
  cell,
  slot,
  onClose,
  onPickCard,
  onPickVUnion,
  onPickCards,
  onAddAllResults,
  pickCardsActions,
  onPickArtwork,
  onSaveSlices,
  trayCount,
  trayLimit,
  trayHead,
  guest,
  dense = false,
  toHand = false,
  armedSliceId,
  onArmSlice,
  onSliceDragStart,
  onSliceDrop,
  onRemoveSlice,
  onOpenStudio,
  ghostOn,
  ghostX,
  ghostY,
  banner,
  docked: dockedProp,
  dockWidth,
  collapsedLabel,
  onResize,
  onResizeReset,
  resizeMin = 0,
  resizeMax = 0,
  onPickInsert,
  onPickPictureInsert,
  onClear,
  initialSimilar,
  paletteSeed,
  onSimilarLocked,
  onThemeLocked,
  onToast,
  collapsed = false,
  onToggleCollapsed,
  shell = false, /* owner 2026-12-06: keeps today's look; the shell branch stays for the lab */
}: CardPickerProps & {
  /** MIC-086: draw the narrow sheet on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
}) {
  // Subscribe only while the sheet is open: the persistently-mounted picker must not
  // force the 9.87MB catalog fetch on binder-open. The background prefetch (BinderScreen)
  // warms the shared load-once promise; opening the sheet just subscribes to it.
  const { catalog } = useCatalog(visible);
  // Owned-card ids → the browse's collection overlays (tile checks, set completion %, and the
  // have: / Collection filter) inside the picker, matching the /browse page. Undefined for guests.
  const ownedIds = useOwnedCards();
  const [shape, setShape] = useState({ rows: 1, cols: 1 });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShape(slot ? { rows: slot.rowSpan, cols: slot.colSpan } : { rows: 1, cols: 1 });
  }, [cell?.row, cell?.col, slot?.id, slot?.rowSpan, slot?.colSpan]);

  // Themed-background picker shows one swatch per energy family; this cycles the palette (base +
  // variants) across every swatch at once.
  const [themePaletteIdx, setThemePaletteIdx] = useState(0);
  const [tabState, setTab] = useState<PickerTab>('cards');
  // On the Artwork (Slice Studio) tab, "Done" commits any unsaved framing to the tray before
  // closing (the studio saves only genuinely-unsaved work); on other tabs it's a plain close.
  // Done just closes now. It used to commit the embedded Slice Studio's unsaved framing first;
  // the studio is no longer embedded, and that protection moved with it to the standalone studio's
  // own dismiss (see BinderScreen).
  const onDone = onClose;

  const fits = (rows: number, cols: number) =>
    !!cell && !!page && cell.row + rows <= page.rows && cell.col + cols <= page.cols;

  const is = (rows: number, cols: number) => shape.rows === rows && shape.cols === cols;

  // Default the tab to the pocket's existing content type when editing an occupied slot, so
  // "Replace" lands on the right panel (artwork slots → the Artwork tab, which is the Slice Studio).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTab(slot?.type === 'insert' ? 'insert' : slot?.type === 'artwork' ? 'artwork' : 'cards');
  }, [cell?.row, cell?.col, slot?.id, slot?.type]);

  // Cards only exist at 1×1 (standard) or 2×2 (jumbo / V-UNION); coerce to a card-capable
  // shape when switching to the Cards tab from a non-square insert shape. The Artwork tab embeds
  // the Slice Studio (bring art in via URL / drag / upload, then slice to your tray).
  const selectTab = (next: PickerTab) => {
    if (next === 'cards' && !(is(1, 1) || is(2, 2))) setShape({ rows: 1, cols: 1 });
    setTab(next);
  };

  // Cards come from the unified Series → Set → Card browse (<CatalogBrowser>). Size (standard /
  // jumbo / V-UNION) is a FILTER inside that browse now — no separate 1×1/2×2 mode. Placement
  // footprints derive from the card's kind at drop time (BinderScreen.footprintForKind), so the
  // browse stays one list. The sheet gets a definite height so its FlatList has a bounded viewport.
  const sizeLabel = `${shape.rows}×${shape.cols}`;
  const target = toHand ? 'hand' : 'pocket';
  const title = pickerTitle(target, !!slot);

  // Place a themed background (our owned procedural art) as a spanning artwork. Seeded from the
  // pocket so a page of themes doesn't render identically. Fills the whole footprint as one
  // continuous background (the color-themed-spread idea) — no external art, no licensing.
  const themeUri = (id: string) => themeBackgroundDataUri(id, { seed: cell ? cell.row * 31 + cell.col + 1 : undefined });
  const placeTheme = (id: string) => onPickArtwork(themeUri(id), shape.rows, shape.cols);

  // The Insert tab: a tonal negative-space tile, a picture insert, a themed background, or leave
  // the pocket empty.
  const [insertError, setInsertError] = useState<string | null>(null);
  const renderInsert = () => (
    <>
      <Text style={styles.sectionLabel}>Tonal insert · {sizeLabel}</Text>
      <View style={styles.insertRow}>
        {INSERT_TONES.map((tone) => {
          const active = slot?.type === 'insert' && slot.insertColor === tone.color;
          return (
            <Pressable
              key={tone.color}
              accessibilityLabel={`${tone.label} insert`}
              onPress={() => onPickInsert(tone.color, shape.rows, shape.cols)}
              style={[styles.insertSwatch, { backgroundColor: tone.color }, active && styles.insertSwatchActive]}
            />
          );
        })}
      </View>

      {onPickPictureInsert ? (
        <View testID="insert-picture">
          <Text style={styles.sectionLabel}>Picture insert · {sizeLabel}</Text>
          <View style={styles.insertRow}>
            <ArtUploadButton
              onUploaded={(hosted) => {
                setInsertError(null);
                onPickPictureInsert(hosted, { sourceName: 'your upload', origin: 'upload' }, shape.rows, shape.cols);
              }}
              onError={setInsertError}
            />
            <Text style={styles.insertNote}>A picture of your own, filling this shape.</Text>
          </View>
          {insertError ? <Text style={styles.insertError}>{insertError}</Text> : null}
          <ArtistShelf
            surface="slot"
            onPick={(hosted, attribution) => onPickPictureInsert(hosted, attribution, shape.rows, shape.cols)}
            testID="insert-artists"
          />
        </View>
      ) : null}

      {/* Themed backgrounds, procedural, fully owned elemental art (themeBackgrounds.ts). One
          swatch per energy family; the Variant chip flips every swatch to its alternate palette. */}
      <View style={styles.themeHeaderRow}>
        <Text style={styles.sectionLabel}>Themed background · {sizeLabel}</Text>
        <Pressable
          onPress={() => setThemePaletteIdx((i) => (i + 1) % MAX_PALETTES)}
          accessibilityLabel={`Palette ${themePaletteIdx + 1} of ${MAX_PALETTES}; tap to cycle`}
          style={[flatChip.base, themePaletteIdx > 0 && flatChip.active]}>
          <Text style={[flatChip.text, themePaletteIdx > 0 && flatChip.textActive]}>
            Palette {themePaletteIdx + 1}/{MAX_PALETTES}
          </Text>
        </Pressable>
      </View>
      <View style={styles.insertRow}>
        {THEME_FAMILIES.map((fam) => {
          const t = fam.themes[Math.min(themePaletteIdx, fam.themes.length - 1)];
          return (
            <Pressable
              key={fam.family}
              accessibilityLabel={`${t.name} themed background, ${t.vibe}`}
              onPress={() => placeTheme(t.id)}
              style={styles.themeSwatch}>
              <Image
                source={{ uri: themeBackgroundDataUri(t.id, { w: 80, h: 112, count: 5 }) }}
                style={styles.themeSwatchImg}
                contentFit="cover"
              />
              <Text style={styles.themeSwatchLabel} numberOfLines={1}>
                {t.name}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Pressable onPress={onClear} style={styles.emptyBtn}>
        <Text style={styles.emptyText}>Leave empty</Text>
      </Pressable>
    </>
  );

  /**
   * DOCKED BESIDE THE BINDER, not on top of it, wherever there is room.
   *
   * The picker was a phone sheet everywhere: 94% of the window's height and, having no max width,
   * the full 1920px of a desktop monitor. Choosing a card therefore hid the binder the card was
   * for — you could not see the pocket you had tapped, the page it sat on, or where "Keep adding"
   * had moved to next. Every deck builder worth copying does the opposite: the collection stays on
   * screen and the search sits beside it.
   *
   * Docked, it is a column: no scrim, no Modal, so the binder behind stays visible AND clickable —
   * you can tap another pocket to retarget without closing anything. The bottom sheet stays on
   * narrow screens, where covering the page is the only honest option.
   */
  const { width, height: winH } = useWindowDimensions();
  // The draggable inner edge. Declared up here with the other hooks so its order never varies with
  // the docked / collapsed / modal branches below.
  const dockResize = useDockResize({
    edge: 'left',
    width: dockWidth ?? CARD_PICKER_DOCK_WIDTH,
    minWidth: resizeMin,
    maxWidth: resizeMax,
    enabled: !!onResize && !!dockWidth,
    onCommit: onResize ?? (() => {}),
    onReset: onResizeReset,
    // Folds away to the right, where its rail lives. `docked` is derived below, so the dock's
    // own width standing in for it here: a sheet has no dockWidth and offers no resize either.
    onCollapse: dockWidth ? onToggleCollapsed : undefined,
    collapseChevron: '›',
  });
  // TOLD, not decided here. This used to be its own width breakpoint, which disagreed with the
  // screen's: the screen shaved a panel's width off the page's budget while this rendered a
  // full-screen sheet. The screen owns the arithmetic that sizes the page, so it owns this too.
  //
  // (Every tab docks now, which is the other half of that. The exception was the Artwork tab
  // embedding the Slice Studio — a workspace that hung off the edge of a narrow column. That tab is
  // the slice tray now, and a column of chips docks like anything else.)
  const docked = dockedProp ?? width >= CARD_PICKER_DOCK_MIN_WIDTH;
  // Docked, this side IS cards — whatever tab a previous narrow session left selected.
  const tab = docked ? 'cards' : tabState;

  /**
   * ONE TAP TO PLACE.
   *
   * A tile tap opens the card's action sheet, which is the right home for "find similar",
   * "view set" and "view illustrator" — and the wrong price for the common case. When you already
   * know which card you want, placing cost two taps and a sheet that opened and closed again:
   * eighteen taps and eighteen sheets to fill a nine-pocket page.
   *
   * The browse kit's inline quick-action pill fires WITHOUT opening the sheet, so placing is one
   * tap and the sheet keeps everything it was actually good for. The pill runs the same
   * `onPickCard` the sheet's button ran, so "Keep adding" and the jump to the next pocket behave
   * identically — this changes the toll, not the outcome. Picker-only: the home browse has no
   * pocket to place into, which is why the prop is opt-in rather than a default of the kit.
   */
  const quickPlace = (): CardAction => ({
    key: 'quick-place',
    // Occupied pockets say so: a one-tap replace should not look like a one-tap add. The sheet
    // spells out whose card is being replaced; the pill has room for one glyph.
    label: slot && !toHand ? '⇄' : '＋',
    onPress: (c) => onPickCard(c.id, c),
  });

  const cardBrowse = (
    <CardBrowse
      // The compact header (MIC-017): the editor's Add to pocket sheet gets it too.
      compactHeader
      // ONE BROWSE SESSION for the whole fill: the search, the filters and how far you
        // have scrolled all survive moving to the next pocket, so the browser never throws
        // away the pages it has already loaded (see the kit's onEndReached).
        key="fill-session"
      catalog={catalog}
      selectedCardId={pickerSelectedCard(target, slot ?? undefined)}
      // From the hand the sheet's main button says where the card goes (owner, 2026-11-12:
      // it said Replace "<the pocket's card>" while adding to the hand).
      cardActions={
        toHand
          ? (_card, b) => [
              { key: 'place', kind: 'primary', label: (c: CatalogCard) => pickerPrimaryLabel('hand', c.id), onPress: (c: CatalogCard) => onPickCard(c.id, c) },
              b.moreLikeThis,
              b.lessLikeThis,
              b.findSimilar,
              b.viewSet,
              b.viewIllustrator,
              cardPictureAction('picker', onToast ?? (() => {})),
            ].filter((a): a is CardAction => Boolean(a))
          : undefined
      }
      onPickCard={onPickCard}
      onPickVUnion={onPickVUnion}
      onPickCards={onPickCards}
      onAddAllResults={onAddAllResults}
      pickCardsActions={pickCardsActions}
      dense={dense}
      quickAction={quickPlace}
      initialSimilar={initialSimilar}
      paletteSeed={paletteSeed}
      ownedIds={ownedIds}
      onSimilarLocked={onSimilarLocked}
      onThemeLocked={onThemeLocked}
      moreCardActions={() => [cardPictureAction('picker', onToast ?? (() => {}))]}
    />
  );
  const artworkPanel = (
    <ArtworkPanel
      armedId={armedSliceId ?? null}
      onArm={onArmSlice ?? (() => {})}
      onDragStart={onSliceDragStart ?? (() => {})}
      onDrop={onSliceDrop ?? (() => {})}
      onRemove={onRemoveSlice ?? (() => {})}
      onNewSlice={onOpenStudio ?? (() => {})}
      ghostOn={ghostOn}
      ghostX={ghostX}
      ghostY={ghostY}
    />
  );

  const body = (
    <>
      {/* THE WALKTHROUGH'S ONE LINE, when there is one. Inside `body` rather than in either
          branch below, so the docked column and the narrow bottom sheet get it from one
          insertion and it can never be covered by the panel it belongs to. */}
      {banner}
      <View style={styles.header}>
        {/* A TITLE, NOT A HEADLINE (owner, 2026-10-25): at the subtitle size this row alone was
            56px of a panel whose job is to show cards. The same words at a title weight. */}
        <ThemedText type="default" style={styles.headerTitle}>
          {title}
        </ThemedText>
        {/* A REAL BUTTON THAT SAYS WHAT IT CLOSES. As the word "Done" in accent text it read as
            finishing with the binder, and sat one control away from the header's own Done: people
            pressed it expecting to be finished and instead lost the browser they were using. */}
        <Pressable
          onPress={onDone}
          hitSlop={12}
          accessibilityRole="button"
          style={({ pressed }) => [styles.closeBtn, shell && v2.tap44, pressed && styles.closeBtnPressed]}>
          <Text style={styles.closeBtnText}>Close Card Browser</Text>
        </Pressable>
        {/* Collapse, borrowing the slice tray's idiom: one chevron, pointing the way the panel
            travels. Docked only — a bottom sheet already collapses by being dismissed. */}
        {docked && onToggleCollapsed ? (
          <Pressable
            onPress={onToggleCollapsed}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityState={{ expanded: true }}
            accessibilityLabel="Collapse the card search"
            style={shell ? v2.tap44 : undefined}>
            <Text style={styles.chevron}>▸</Text>
          </Pressable>
        ) : null}
      </View>

      {trayHead}

      {/* Content type — decide *what* goes in the pocket first.

          DOCKED, THIS PANEL IS CARDS ONLY. Artwork and inserts live in the panel on the other side,
          so offering them here too would be two doors to one room — and, for the card browser
          specifically, two doors that cannot both be open: `browseState` in tcgscan-browse is a
          module singleton, so a second mounted browser corrupts the first one's query and sort.
          Keeping the browser to one side is what makes that impossible rather than merely unlikely.

          The tab bar stays for the narrow sheet, which has no second side to put anything on. */}
      <View style={[styles.segmentRow, docked && styles.segmentRowHidden]}>
        {(docked ? TABS.filter((t) => t.id === 'cards') : TABS).map((t) => {
          const active = tab === t.id;
          return (
            <Pressable
              key={t.id}
              onPress={() => selectTab(t.id)}
              style={[styles.segment, active && styles.segmentActive]}>
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Shape selector, inserts take any shape. Cards derive their footprint from the card's
          kind at drop time; the Artwork tab's Slice Studio slices the whole page, so neither
          needs a shape here. */}
      {tab === 'insert' ? (
        <View style={styles.shapeRow}>
          <Text style={styles.controlsLabel}>Shape</Text>
          {SHAPES.map((s) => {
            const enabled = fits(s.rows, s.cols);
            const active = is(s.rows, s.cols);
            return (
              <Pressable
                key={s.label}
                disabled={!enabled}
                onPress={() => setShape({ rows: s.rows, cols: s.cols })}
                style={[styles.shapeChip, active && styles.shapeChipActive, !enabled && styles.disabled]}>
                <Text style={[flatChip.text, active && styles.shapeTextActive]}>{s.name}</Text>
                <Text style={[styles.shapeSize, active && styles.shapeSizeActive]}>{s.size}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {tab === 'cards' ? (
        // The unified Series → Set → Card browse (its FlatList is the primary scroller).
        // Rendered even while the catalog loads: CatalogBrowser runs COLD (server search) so
        // you can search instantly, then swaps to on-device once the catalog is in memory.
        // Size (Standard / Jumbo / V-UNION) is a filter inside it; V-UNION shows assembled
        // group tiles. Remount per pocket so browse position / search / filters don't leak
        // between pockets — but in "keep adding" mode hold one browse so you can rattle
        // through a set filling pockets without it resetting.
        cardBrowse
      ) : tab === 'artwork' ? (
        // THE TRAY, not the studio. This tab used to embed the whole Slice Studio, which put the
        // cutting tool where you go to PLACE art — and the studio cannot place anything. It saves
        // pieces; the tray is the only surface that can put one in a pocket. See ArtworkPanel.
        artworkPanel
      ) : (
        <ScrollView
          style={styles.scrollFill}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled">
          {renderInsert()}
        </ScrollView>
      )}
    </>
  );

  if (shell && !docked) {
    // The browser and the tray scroll themselves (a FlatList needs a bounded viewport), so they get
    // a definite height inside the shell's body; the Insert tab scrolls with the body.
    const paneH = Math.max(320, Math.round(winH * 0.86) - 190);
    const shapeId = `${shape.rows}x${shape.cols}`;
    return (
      <ModalShell
        visible={visible}
        title={title}
        onClose={onDone}
        width={720}
        // Leave empty is an action, so on the Insert tab it is the footer's secondary (R1).
        secondary={tab === 'insert' ? { label: 'Leave empty', onPress: onClear, testID: 'card-picker-clear' } : undefined}
        testID="card-picker-v2">
        {banner}
        {trayHead}
        <Segmented<PickerTab> value={tab} options={TABS.map((t) => ({ value: t.id, label: t.label }))} onChange={selectTab} testID="card-picker-tabs" />
        {tab === 'cards' ? (
          <View style={{ height: paneH }}>{cardBrowse}</View>
        ) : tab === 'artwork' ? (
          <View style={{ height: paneH }}>{artworkPanel}</View>
        ) : (
          <>
            <Field label="Shape">
              <DropdownSelect
                label="Shape"
                caption={false}
                value={shapeId}
                // Only the shapes that fit from this pocket; the size is the real print size.
                options={SHAPES.filter((sh) => fits(sh.rows, sh.cols) || is(sh.rows, sh.cols)).map((sh) => ({ id: `${sh.rows}x${sh.cols}`, label: sh.name, hint: sh.size }))}
                onChange={(id) => {
                  const [r, c] = id.split('x').map(Number);
                  setShape({ rows: r, cols: c });
                }}
                testID="card-picker-shape"
              />
            </Field>
            <Field label={`Tonal insert · ${sizeLabel}`}>
              <View style={v2.swatches}>
                {INSERT_TONES.map((tone) => {
                  const active = slot?.type === 'insert' && slot.insertColor === tone.color;
                  return (
                    <Pressable
                      key={tone.color}
                      accessibilityRole="button"
                      accessibilityLabel={`${tone.label} insert`}
                      accessibilityState={{ selected: active }}
                      onPress={() => onPickInsert(tone.color, shape.rows, shape.cols)}
                      style={({ pressed }) => [v2.tone, { backgroundColor: tone.color }, active && styles.insertSwatchActive, pressed && v2.pressed]}
                    />
                  );
                })}
              </View>
            </Field>
            {onPickPictureInsert ? (
              <Field label={`Picture insert · ${sizeLabel}`}>
                <View testID="insert-picture" style={v2.stack}>
                  <ArtUploadButton
                    onUploaded={(hosted) => {
                      setInsertError(null);
                      onPickPictureInsert(hosted, { sourceName: 'your upload', origin: 'upload' }, shape.rows, shape.cols);
                    }}
                    onError={setInsertError}
                  />
                  {insertError ? <Checklist items={[{ tone: 'warn', text: insertError }]} /> : null}
                  <ArtistShelf surface="slot" onPick={(hosted, attribution) => onPickPictureInsert(hosted, attribution, shape.rows, shape.cols)} testID="insert-artists" />
                </View>
              </Field>
            ) : null}
            <Field
              label={`Themed background · ${sizeLabel}`}
              action={<InlineButton label={`Palette ${themePaletteIdx + 1}/${MAX_PALETTES}`} onPress={() => setThemePaletteIdx((i) => (i + 1) % MAX_PALETTES)} testID="card-picker-palette" />}>
              <View style={v2.swatches}>
                {THEME_FAMILIES.map((fam) => {
                  const t = fam.themes[Math.min(themePaletteIdx, fam.themes.length - 1)];
                  // The pocket already wears this theme: the same active ring the tonal swatches use.
                  const active = slot?.type === 'artwork' && !!slot.imageUrl && slot.imageUrl === themeUri(t.id);
                  return (
                    <Pressable
                      key={fam.family}
                      accessibilityRole="button"
                      accessibilityLabel={`${t.name} themed background, ${t.vibe}`}
                      accessibilityState={{ selected: active }}
                      onPress={() => placeTheme(t.id)}
                      style={({ pressed }) => [v2.theme, pressed && v2.pressed]}>
                      <Image source={{ uri: themeBackgroundDataUri(t.id, { w: 80, h: 112, count: 5 }) }} style={[v2.themeImg, active && styles.insertSwatchActive]} contentFit="cover" />
                      <Text style={v2.themeLabel} numberOfLines={1}>
                        {t.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </Field>
          </>
        )}
      </ModalShell>
    );
  }

  if (docked) {
    // The Modal branch honours `visible` itself; a plain View has to be told. Rendering nothing —
    // rather than an empty column — is also what keeps the binder at full width when closed.
    if (!visible) return null;
    if (collapsed) {
      // The whole column, reduced to something to grab. It still holds its own width in the
      // layout, so the binder grows into the space rather than sliding under a floating panel.
      return (
        <Pressable
          style={styles.rail}
          onPress={() => {
            markDockOpened();
            onToggleCollapsed?.();
          }}
          testID="card-picker-rail"
          accessibilityRole="button"
          accessibilityState={{ expanded: false }}
          accessibilityLabel={`Expand ${collapsedLabel ?? 'the card search'}`}>
          <DockRailFace label={collapsedLabel ?? 'Cards'} chevron="◂" />
        </Pressable>
      );
    }
    return (
      <Animated.View
        style={[styles.dock, dockWidth ? dockResize.widthStyle : null]}
        testID="card-picker-dock">
        {dockResize.handle}
        {/* No grab handle and no scrim: this is a column of the page, not a sheet over it. Close
            is explicit, because the binder staying live means a stray tap outside is far more
            likely to be someone aiming at a pocket than someone dismissing the picker. */}
        {body}
      </Animated.View>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={sheet.bottomBackdrop}>
        {/* The backdrop dismisses through onDone, not onClose. It used to call onClose, which
            discards — so a tap just outside the sheet threw away a whole framing session, the exact
            thing the studio's commit handle exists to protect, and it did it on the gesture people
            use to mean "I'm finished". Dismissing is a way of finishing, so it saves like Done. */}
        <Pressable style={styles.backdropFill} onPress={onDone} />
        {/* Always tall, whatever the tab, Cards, Artwork, and Insert all rise to the same height
            so switching between them doesn't resize the sheet. */}
        <View style={[sheet.bottomSheet, styles.sheetTall, styles.sheetCapped]}>
          <View style={sheet.handle} />
          {body}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdropFill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  /** The docked column. Full height, fixed width, and NOT a modal — the binder beside it stays
   *  visible and interactive, which is the entire point. */
  dock: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: CARD_PICKER_DOCK_WIDTH,
    backgroundColor: Palette.surface,
    borderLeftWidth: 1,
    borderLeftColor: Palette.hairlineStrong,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    zIndex: 70,
  },
  /** Collapsed: a full-height strip on the same edge, wide enough to hit and nothing more. */
  rail: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: CARD_PICKER_RAIL_WIDTH,
    backgroundColor: Palette.panel,
    // A heavy edge on the page-facing side: the line says where the panel comes back from.
    borderLeftWidth: 3,
    borderLeftColor: Palette.accent,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 70,
  },
  chevron: { fontSize: FontSize.md, color: Palette.muted },
  /** Even as a sheet it should not stretch to a 1920px monitor: a phone-shaped control the width
   *  of a desktop is nobody's idea of a good picker. The Slice Studio is the exception — it is a
   *  workspace and takes every pixel it is given. */
  sheetCapped: { width: '100%', maxWidth: 720, alignSelf: 'center' },
  /** One tab is not a choice: docked, the row is a label nobody needs, so it takes no height. */
  segmentRowHidden: { display: 'none' },
  // A definite height (not just maxHeight) so the browse FlatList gets a bounded viewport. Overrides
  // the shared bottomSheet's 85% maxHeight to give the Slice Studio canvas more vertical room.
  sheetTall: { height: '94%', maxHeight: '94%' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 },
  headerTitle: { flex: 1, fontSize: 20, lineHeight: 26, fontWeight: Weight.semibold },
  /** The app's primary chip, the same one "Done Editing" wears: this ends a mode, like that does. */
  closeBtn: { paddingVertical: 8, paddingHorizontal: 18, borderRadius: Radius.pill, backgroundColor: Palette.accent },
  closeBtnPressed: { opacity: 0.7 },
  closeBtnText: { fontSize: FontSize.body, fontWeight: Weight.bold, color: Palette.accentText },
  controlsLabel: {
    fontSize: FontSize.sm,
    color: Palette.muted,
    fontWeight: Weight.semibold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginRight: 2,
  },
  // Segmented control, matching the studio's fit/view toggles: panel track, surface thumb.
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: Palette.panel,
    borderRadius: Radius.pill,
    padding: 2,
    marginBottom: 12,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: Radius.pill,
  },
  segmentActive: {
    backgroundColor: Palette.surface,
    shadowColor: '#000000',
    shadowOpacity: 0.1,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: { fontSize: FontSize.body, fontWeight: Weight.medium, color: Palette.muted },
  segmentTextActive: { color: Palette.ink, fontWeight: Weight.semibold },
  shapeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10, flexWrap: 'wrap' },
  shapeChip: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: Radius.control,
    backgroundColor: Palette.panel,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    minWidth: 58,
  },
  // Selection language shared with the studio's legal-pair bar: accent border + soft tint.
  shapeChipActive: { borderColor: Palette.accent, backgroundColor: Palette.selectionSoft },
  shapeTextActive: { color: Palette.ink, fontWeight: Weight.semibold },
  shapeSize: { fontSize: FontSize.micro, color: Palette.muted3, marginTop: 1 },
  shapeSizeActive: { color: Palette.accent },
  disabled: { opacity: 0.3 },
  insertRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 8 },
  insertSwatch: { width: 28, height: 28, borderRadius: 7, borderWidth: 1, borderColor: Palette.swatchBorder },
  insertSwatchActive: { borderWidth: 3, borderColor: Palette.accent },
  insertNote: { flex: 1, fontSize: FontSize.sm, color: Palette.muted2, lineHeight: 16 },
  insertError: { fontSize: FontSize.sm, color: Palette.danger, marginBottom: 6 },
  themeHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  themeSwatch: { width: 48, alignItems: 'center', gap: 3 },
  themeSwatchImg: {
    width: 48,
    height: 60,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: Palette.swatchBorder,
    backgroundColor: Palette.panel,
  },
  themeSwatchLabel: { fontSize: FontSize.xs, color: Palette.muted2 },
  emptyBtn: { alignSelf: 'flex-start', marginTop: 12, paddingVertical: 8, paddingHorizontal: 16, borderRadius: Radius.control, backgroundColor: Palette.dangerBg },
  emptyText: { fontSize: FontSize.label, color: Palette.dangerAlt, fontWeight: Weight.semibold },
  scrollFill: { flex: 1 },
  scroll: { paddingBottom: 16 },
  sectionLabel: {
    fontSize: FontSize.base,
    fontWeight: Weight.bold,
    color: Palette.muted2,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 12,
    marginBottom: 6,
  },
});

const v2 = StyleSheet.create({
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tone: { width: 44, height: 44, borderRadius: Radius.control, borderWidth: 1, borderColor: Palette.swatchBorder },
  pressed: { opacity: 0.7 },
  stack: { gap: 8 },
  theme: { width: 64, minHeight: 44, alignItems: 'center', gap: 4 },
  themeImg: { width: 56, height: 72, borderRadius: 7, borderWidth: 1, borderColor: Palette.swatchBorder, backgroundColor: Palette.panel },
  themeLabel: { fontSize: FontSize.label, color: Palette.muted2, maxWidth: 64 },
  /** The docked column's Close and collapse chevron, at 44 pt (house rule) on ?dev=1. */
  tap44: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
});
