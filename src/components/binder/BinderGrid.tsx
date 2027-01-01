import { useHoverSuspended } from '@/components/binder/hoverGate';
import { TopLayer } from '@/components/binder/TopLayer';
import { PocketPopover } from '@/components/binder/PocketPopover';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { createContext, forwardRef, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState, useCallback, useSyncExternalStore, type ReactNode, type Ref, Fragment } from 'react';
import type { PocketBarPlacement } from '@/data/viewPrefs';
import { useRouter } from 'expo-router';
import { AccessibilityInfo, Linking, PixelRatio, Pressable, StyleSheet, Text, View, useWindowDimensions, type DimensionValue, type StyleProp, type ViewProps, type ViewStyle, Platform } from 'react-native';
import { affiliateConfigured, productUrl, sendBrowseCommand } from 'tcgscan-browse';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
  withDelay,
  type SharedValue,
} from 'react-native-reanimated';

/** MIC-017 pockets-sleeves ('dev' flag): clear sleeves with glare and a lip on the opening edge;
 *  cards slide in and out through that edge. Constant for the page load. */
const SLEEVES = flag('pockets-sleeves');
const PHONE_NAV = flag('phone-nav');
/** MIC-045 M2: the desktop pocket actions as one pop-over card (PocketPopover) instead of the bar. */
const POCKET_POPOVER = flag('pocket-popover') && Platform.OS === 'web';
const noSheetOpen = () => false;
/** MIC-017: with the hand on, the old tray is the hand; its button says so. */
const TRAY_WORD = flag('editor-hand') ? 'Hand' : 'Tray';
/** Where the last press on an empty pocket began, so a swipe across it is not taken for a tap. */
let pressStart: { x: number; y: number } | null = null;

/**
 * ONE CARD SLIDING THROUGH ITS POCKET'S OPENING EDGE (MIC-017 sleeves). Only the picture moves,
 * inside its pocket's own box: the box itself is never transformed, so a card can never be left
 * standing between pockets (2026-11-10: layout-animation clones did exactly that on the web).
 * Mounted once per card-in-a-place (BinderGrid keys it by slot, card and cell), so it plays when
 * a card arrives somewhere new and never on an ordinary re-render.
 */
function SleeveSlide({ dx, delay, duration, leaving, animate, children }: { dx: number; delay: number; duration: number; leaving?: boolean; animate: boolean; children: ReactNode }) {
  const tx = useSharedValue(animate && !leaving ? dx : 0);
  const op = useSharedValue(animate && !leaving ? 0 : 1);
  useEffect(() => {
    if (!animate) return;
    tx.value = withDelay(delay, withTiming(leaving ? dx : 0, { duration }));
    op.value = withDelay(delay, withTiming(leaving ? 0 : 1, { duration }));
    // Once, on mount: this element IS one arrival or one departure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const st = useAnimatedStyle(() => ({ opacity: op.value, transform: [{ translateX: tx.value }] }));
  return <Animated.View pointerEvents={leaving ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, st]}>{children}</Animated.View>;
}

/** What identifies a card in a place: a change to any part is a departure plus an arrival. */
const slotSig = (s: DemoSlot) => `${s.id}|${s.cardId ?? s.imageUrl ?? s.type}|${s.row},${s.col}|${s.rowSpan}x${s.colSpan}`;

import { CardPlaceholder } from '@/components/CardPlaceholder';
import { BinderSurface, FontSize, Palette, Radii, Radius, Shadows, SlotBackingFallback, Weight } from '@/constants/theme';
import { BINDER_STITCH_OPACITY, STITCH, STITCH_TINY, isImageRef, luminance, resolveWear, seamLines, stitchStops, threadInk, weaveStops, binderZip, type PageStyle } from '@/data/pageStyle';
import { UNSET_CHIP, chipFor } from '@/constants/printVariant';
import { attributionLabel, deriveAttribution, type ArtAttribution } from '@/data/artworkLibrary';
import { resolveCardWith, resolveCatalogCardWith } from '@/data/cardResolver';
import { CAPTION_FIELDS, formatCaption, hasTextCaption, type CaptionFieldKey } from '@/data/cardCaption';
import { labelIsProductLink, labelQuery, type LinkableCard } from '@/data/labelLinks';
import { occupiedCells, slotCells, type DemoCard, type DemoPage, type DemoSlot } from '@/data/binderTypes';
import {
  ART_ROLE_GUIDE,
  ART_ROLE_LABELS,
  artSlotBrief,
  type ArtRole,
} from '@/data/artTemplates';
import { AboutHoverCard } from '@/components/binder/AboutPopup';
import { ArtWindow, StockCard, type OnceFacts } from '@/components/binder/ArtViewCard';
import { cellWidthFor, gapFor } from '@/data/binderLayout';
import { cardFrame, connectedCut, resolveArtView, WINDOW_CUT, type ArtView, type FrameTable, type SheetCut } from '@/data/artView';
import { pageSharedFacts } from '@/data/pageFacts';
import { setPageFactsLine } from '@/lib/pageFactsStore';
import { drawnMat, pageFitFor, resolveMatStyle, spreadSlice, type MatStyle, type PageFit } from '@/data/matStyle';
import { usePictureLuminance } from '@/lib/pictureLuminance';
import { useFrames } from '@/hooks/use-frames';
import { insideEdgePairStarts, pocketOpening } from '@/data/binderPhysics';
import { flag } from '@/lib/flags';
import { anySheetOpen, subscribeLanding } from '@/lib/signupLanding';
import { cutBoundaries } from '@/data/printFit';
import { useCatalog } from '@/hooks/use-catalog';
import { useCardsById } from '@/hooks/use-cards-by-id';
import { useTheme } from '@/hooks/use-theme';
import { trackAffiliateClick } from '@/lib/analytics';
import { cardThumbUrl, useImageManifest } from '@/lib/catalogConfig';
import { POCKET_LABEL, pocketStateOf, type PocketState } from '@/data/collectionLists';
import type { Catalog, CatalogCard } from '@/lib/catalog';
import { usePriceSummaryWhen, type PriceSummary } from '@/lib/prices';

/**
 * What one pocket is worth. `cur` in the shared summary is the PRICIEST variant's market price, not
 * the one the owner actually holds — so a Normal card in a set with an expensive holo used to
 * quote the holo's price. When the pocket names an owned copy, quote that copy's finish instead.
 *
 * THE FALLBACK IS NOT OPTIONAL. Nearly half the catalogue has no 'Normal' price key at all (many
 * cards are holo-only), and every CSV-imported lot was stamped 'Normal' regardless — so a bare
 * `variants[owned]` would turn a real number into $0.00 across a large slice of real collections,
 * with no error anywhere. Falling back to `cur` keeps a wrong-but-present stored finish showing a
 * plausible price rather than nothing.
 */
/**
 * THE THREE LABELS PEOPLE ARE ACTUALLY LOOKING FOR — price, owned, finish — are drawn at twice the
 * size of the reference labels beside them, and they SCALE WITH THE POCKET.
 *
 * Owner decision 2026-09-01: the bottom-left reference labels (illustrator, set, code, number) are
 * right as they are and must not grow — they are there to be read when you go looking, and at any
 * larger size they start competing with the art. The other three are different in kind: what a
 * card is worth, whether you already have it, and which printing it is are the reasons someone is
 * looking at the grid at all, and at 9px they were the same whisper as the reference material.
 *
 * SCALED, NOT FIXED, because a pocket is not one size: the same grid draws a 3x4 page on a phone
 * and a two-page spread on a desktop, and a chip pinned to 18px would be a sticker on the small
 * one and a footnote on the large. `REFERENCE_POCKET_W` is a typical pocket (a 3-column page at
 * the width labels first appear), so the multiplier is exactly 2 there and moves with the card
 * either side of it. Clamped at both ends: never so small it defeats the point, never so large it
 * covers the art it sits on.
 */
const REFERENCE_POCKET_W = 120;
const EMPHASIS_MIN = 0.8;
const EMPHASIS_MAX = 1.6;
/** How much bigger than a reference label an emphasised one is, at the reference pocket width. */
const EMPHASIS_FACTOR = 2;
/** The price rides a quarter smaller than the other two: it is the longest string of the three. */
const PRICE_FACTOR = EMPHASIS_FACTOR * 0.75;

/**
 * EVERY CORNER CHIP IS INSET THE SAME, so the four of them describe one rectangle.
 *
 * They did not, and it showed: the owned mark and the label rows are drawn INSIDE the card frame,
 * which costs a 1px border and 2px of padding before their own 2px inset, while the finish chip is
 * positioned in the grid's coordinates and was inset only its own 2px. Three pixels of difference,
 * top-left against top-right, on the two chips a reader's eye pairs up.
 */
const CARD_FRAME_INSET = 3; // cardFrame: borderWidth 1 + padding 2
const CHIP_INSET = 2;
/** What a grid-space overlay must use to line up with anything drawn inside the frame. */
const FRAMED_INSET = CARD_FRAME_INSET + CHIP_INSET;

/** `#rrggbb` at an alpha. The theme ships opaque colours; a label over art needs to let it through. */
function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * THE LABELS FOLLOW THE APPEARANCE. They were a fixed black scrim with white text, which is a
 * decision made once for one theme: in a light appearance a black chip is the darkest thing on the
 * page, and the labels stop belonging to the app around them.
 *
 * Derived from the live theme rather than the module-level Palette, because that one is resolved
 * at import and never changes again — switching appearance would have left these behind. The chip
 * is the theme's own background at 72%: opaque enough to carry text over any card art, sheer
 * enough that the art still reads through it.
 */
function labelColors(theme: { text: string; background: string }) {
  return { bg: withAlpha(theme.background, 0.72), text: theme.text };
}

function emphasisScale(cellW: number): number {
  if (!(cellW > 0)) return 1;
  return Math.min(EMPHASIS_MAX, Math.max(EMPHASIS_MIN, cellW / REFERENCE_POCKET_W));
}

/** Font size + line box for an emphasised label at this pocket size. */
function emphasisType(scale: number, factor: number = EMPHASIS_FACTOR): { fontSize: number; lineHeight: number } {
  const fontSize = Math.round(FontSize.micro * factor * scale);
  return { fontSize, lineHeight: Math.round(fontSize * 1.22) };
}

/**
 * The box an emphasised chip occupies. The owned mark takes its HEIGHT from here rather than
 * carrying its own size, so the two chips at the top of a pocket are the same height as each other
 * — they read as a pair, and a circle taller than the chip opposite it looks like a mistake.
 */
function chipBox(scale: number, factor: number = EMPHASIS_FACTOR) {
  const type = emphasisType(scale, factor);
  const padV = Math.round(1.5 * scale);
  const padH = Math.round(4 * scale);
  // +2 for the hairline border the finish chip carries on both edges.
  return { ...type, padV, padH, height: type.lineHeight + padV * 2 + 2 };
}

function priceFor(
  summary: PriceSummary | null,
  cardId: string,
  variant: string | undefined,
): number | undefined {
  const entry = summary?.[cardId];
  if (!entry) return undefined;
  if (variant) {
    const priced = entry.variants?.[variant];
    if (typeof priced === 'number') return priced;
  }
  return entry.cur;
}

/** Settling into a pocket: firm enough to feel placed, not springy enough to look like jelly. */
const SETTLE = { damping: 26, stiffness: 260, mass: 0.9 } as const;
/** Picking a card up: quicker than the settle, because a lift should feel immediate. */
const LIFT = { damping: 18, stiffness: 340, mass: 0.7 } as const;

const CARD_ASPECT = 88 / 63; // height / width of a standard card

/**
 * THE HEIGHT A PAGE DRAWS AT, for a width and a shape, with no captions — the same arithmetic the
 * grid does below, so a tile can reserve a box before the grid renders. A shelf of binders is
 * shown at ONE box regardless of shape (see BinderThumb): a 3×4 page is a 3×3 page with a column
 * more, not a smaller binder, and the box it is given is the 3×3 one.
 */
export function pageBoxHeight(width: number, rows: number, cols: number): number {
  const small = width < 220;
  // BACK TO 12 AND 6 (owner, 2026-09-16): the wider 14/10 spacing of 2026-09-15 left sliced art
  // sitting off its pocket edges, because slices were cut for the pockets as they were.
  const pad = small ? 6 : 12;
  const cellW = cellWidthFor(width - pad * 2, cols);
  const gap = gapFor(cellW);
  return pad * 2 + cellW * CARD_ASPECT * rows + gap * (rows - 1);
}

interface BinderGridProps {
  /**
   * This grid is the page on screen: its card pictures load eagerly and ahead of everything else
   * (MIC-018). Every other grid (neighbour pages, thumbnails, the turn overlay) stays lazy.
   */
  eagerImages?: boolean;
  page: DemoPage;
  /** Outer page width in px (padding is added internally). */
  width: number;
  /** What the binder's pages are made of and what the pockets wear. Absent = the plain page. */
  pageStyle?: PageStyle | null;
  /**
   * Which edge is away from the spine, for a material that decorates it (the zip). A right-hand
   * page's outer edge is its right edge. Absent = no edge decoration, whatever the material.
   */
  outerEdge?: 'left' | 'right';
  /**
   * Draw where the fill sheet would cut each piece of art to fit real pockets: two red dashed
   * lines along the pocket edges either side of the gap it loses, or one grey dashed line where a
   * folded pair folds. A view preference of the owner's (viewPrefs.cutLines).
   */
  cutLines?: boolean;
  /**
   * Draw the page at least this tall, with the pockets centred in it. How a shape whose pockets
   * do not fill the shelf's box (a 3×4) still occupies the whole box: the same page, wider
   * margins above and below its pockets, rather than a shorter page beside taller ones.
   */
  minHeight?: number;
  editable?: boolean;
  /** Metadata fields to show as a caption under each card. Empty/undefined ⇒ no captions. */
  captionFields?: CaptionFieldKey[];
  /**
   * Draw card images with no fade-in. For DECORATIVE copies — the page-turn overlay renders
   * pages that are already on screen, and a fade on each one reads as the page refreshing.
   */
  instantImages?: boolean;
  selectedSlotId?: string | null;
  /** Extra slots shown highlighted (Ctrl/Cmd multi-select) — a border only, no per-slot toolbar. */
  multiSelectedIds?: ReadonlySet<string> | null;
  onSlotPress?: (slot: DemoSlot) => void;
  onCellPress?: (row: number, col: number) => void;
  /**
   * THE POCKET BEING FILLED RIGHT NOW.
   *
   * Selection already had a look (a 2px outline on a filled pocket), but the pocket a PANEL is
   * pointed at had none — an empty target pocket was indistinguishable from the eight other empty
   * pockets around it. That was survivable while the picker was a sheet you had just opened from
   * the pocket itself. With a panel on each side, both feeding one pocket and both staying open
   * across placements, "which one am I filling?" is a question the page has to answer at a glance.
   */
  activeCell?: { row: number; col: number } | null;
  /** Drag-and-drop: a slot was dropped with its top-left over (toRow, toCol). */
  onDropSlot?: (slotId: string, toRow: number, toCol: number) => void;
  /** Drag-to-resize: the selected slot's footprint changed to rowSpan×colSpan (top-left fixed). */
  onResizeSlot?: (row: number, col: number, rowSpan: number, colSpan: number) => void;
  /** Selected-pocket actions, shown in a toolbar anchored to the slot (edit mode). */
  onReplaceSlot?: () => void;
  /** Reopen the selected art pocket's picture in the studio, framed as it is placed. */
  onEditArtSlot?: () => void;
  onDuplicateSlot?: () => void;
  onRemoveSlot?: () => void;
  onDeselectSlot?: () => void;
  /** Open the pocket's own colour (sleeve or art backing) for the selected slot. */
  onStyleSlot?: () => void;
  /** Divide the selected piece of art into its cells (given only when it spans more than one). */
  onSplitSlot?: () => void;
  /** Ring the selected pocket's bar: a one-time hint is pointing at it (data/editorHints). */
  hintToolbar?: boolean;
  /** Which pop-over action is lit (MIC-126): Fill page as always, or Similar while the guide asks for a look-alike. */
  pocketHot?: 'fill' | 'similar';
  /** Where the selected pocket's bar sits (viewPrefs.pocketBar). Over the pocket by default. */
  toolbarPlacement?: PocketBarPlacement;
  /** False when the host draws the pocket's actions itself (the phone's PhonePocketSheet). */
  slotToolbar?: boolean;
  /** One-based number of this page in its binder, for the pocket pop-over's header (MIC-045). */
  pageNumber?: number;
  /** "Move" — arm this pocket so the next pocket tapped, on any page, receives it. */
  onMoveSlot?: () => void;
  /** "Tray" — take this card off the page into the binder's tray (one-by-one card pockets only). */
  onTraySlot?: () => void;
  /** "Colors" — open the card browser on cards in the selected card's colours (card slots only). */
  onColorsSlot?: () => void;
  /** "Similar" — open the card browser on cards like the selected one (card slots only). */
  onSimilarSlot?: () => void;
  /** "✨ Fill page" — auto-curate the page around the selected card (card slots only). */
  onAutoFillSlot?: () => void;
  /** Open "which of my copies is this?" for the selected card pocket. */
  onPickCopySlot?: () => void;
  /**
   * The PRINT FINISH to badge each pocket with (constants/printVariant.ts), or undefined for
   * pockets that depict no owned copy. OPT-IN AND DEFAULTED UNDEFINED, and that is the whole
   * safety mechanism: this component draws every pocket in the app — the owner's editor, the
   * public shared-link viewer, the filmstrip, every home/discover tile, the marketing animation —
   * so anything drawn unconditionally appears on all of them at once. Only a call site that passes
   * this gets chips.
   */
  variantOf?: (slot: DemoSlot) => string | undefined;
  /** Tapping a print-finish chip. Without it the chip renders but is inert (read-only surfaces). */
  onVariantPress?: (slot: DemoSlot) => void;
  /**
   * Could this pocket's card have been printed more than one way? Such a pocket with no finish yet
   * shows a hollow `?` — an unanswered question with somewhere to press. Only asked when the chip
   * is interactive: a `?` nobody can answer is noise on a stranger's binder.
   */
  finishAskable?: (slot: DemoSlot) => boolean;
  /** Cross-page drag: report the drop point (the dragged card's centre) in THIS grid's
   *  inner-content coords. The editor maps it to window coords via the source grid's
   *  localToWindow and hit-tests every page in one frame. Replaces onDropSlot's local target. */
  onCrossDrop?: (slotId: string, localX: number, localY: number) => void;
  /** Fired when a slot drag begins — lets the editor re-measure sibling grids for hit-testing. */
  onDragStart?: () => void;
  /**
   * THE DRAGGED CARD ABOVE EVERYTHING (owner, 2026-11-11: "the card being dragged should be on
   * top, and then the trashcan ... the hand / page at the lowest"). With `lift`, this grid draws
   * no ghost of its own: the drag's pointer (window coords) and grab point go into these values
   * and the editor draws the card in its top layer, over the trash can.
   */
  lift?: GridLift;
  /** A drag began with `lift`: the slot and its size on screen. */
  onLift?: (slot: DemoSlot, w: number, h: number) => void;
  /** Footprints to highlight as legal drop targets while a slice is armed/dragged from the tray. */
  dropTargets?: readonly { row: number; col: number; rs: number; cs: number }[];
  /** Card ids the viewer owns (own ≥ 1) — card slots for these get a green ✓ corner badge.
   *  Undefined/omitted = the owned overlay is off. */
  ownedIds?: ReadonlySet<string>;
  /** MIC-041: card ids on the viewer's Want list (light blue heart while not owned). */
  wantIds?: ReadonlySet<string>;
  /** MIC-041: card ids whose copy here is marked for trade (amber swap arrows). */
  tradeIds?: ReadonlySet<string>;
  /**
   * Tapping the owned mark (owner, 2026-10-26). With this, every card pocket gets a target where
   * the mark sits: the green tick when owned, a hollow ring when not, and a tap flips it. Without
   * it the tick is a label, as before.
   */
  onOwnedPress?: (slot: DemoSlot) => void;
  /**
   * Real-scan lookup for the "Scans" pill: the owner's own photo of a card, by id (public
   * scan-images URL from their portfolio entries). Card pockets prefer it and error-fall back
   * into the normal catalog march; artwork heroes never use it (a phone crop as full-bleed art
   * would read as a glitch). Undefined/omitted = catalog images, the default.
   */
  scanUrlOf?: (slot: DemoSlot) => string | undefined;
}

export interface BinderGridHandle {
  /** Re-read this grid's window position — call at drag start, before any hitTest. */
  remeasure: () => void;
  /** The selected pocket's action bar, in window coords, or null when none is shown. */
  measureToolbar: (cb: (rect: { x: number; y: number; width: number; height: number } | null) => void) => void;
  /** Map window coords to a cell in this grid, or null if the point is outside it. */
  hitTest: (windowX: number, windowY: number) => { row: number; col: number } | null;
  /** Map a point in this grid's inner-content coords to window coords (same frame hitTest
   *  reads), or null if the grid hasn't been measured yet. Lets the editor turn a drop
   *  reported in the *source* grid's coords into a point it can hit-test every page with. */
  localToWindow: (localX: number, localY: number) => { x: number; y: number } | null;
  /**
   * One cell's rectangle in WINDOW coords, handed to a callback.
   *
   * MEASURES ITSELF rather than reading the origin `remeasure` stores, because that origin arrives
   * in a native callback: a caller that called remeasure and then read the rect got the PREVIOUS
   * measurement, which on the first ever call is null. The inverse of hitTest otherwise, using the
   * same box() arithmetic the slots are laid out with, so anything drawn over a pocket lands on it.
   * Calls back with null if the grid is not mounted. Used by the first-pocket walkthrough.
   */
  measureCell: (
    row: number,
    col: number,
    done: (rect: { x: number; y: number; width: number; height: number } | null) => void,
  ) => void;
}

type BoxStyle = {
  position: 'absolute';
  left: number;
  top: number;
  width: number;
  height: number;
};

export const BinderGrid = forwardRef<BinderGridHandle, BinderGridProps>(function BinderGrid(
  {
    page,
    width,
    pageStyle,
    outerEdge,
    cutLines = false,
    minHeight,
    editable = false,
    captionFields = [],
    instantImages = false,
    selectedSlotId,
    multiSelectedIds,
    onSlotPress,
    onCellPress,
    activeCell,
    onDropSlot,
    onResizeSlot,
    onReplaceSlot,
    onEditArtSlot,
    onDuplicateSlot,
    onRemoveSlot,
    onDeselectSlot,
    onStyleSlot,
    onSplitSlot,
    hintToolbar = false,
    pocketHot = 'fill',
    toolbarPlacement = 'over',
    slotToolbar = true,
    pageNumber,
    eagerImages = false,
    onMoveSlot,
    onTraySlot,
    onColorsSlot,
    onSimilarSlot,
    onAutoFillSlot,
    onPickCopySlot,
    variantOf,
    onVariantPress,
    finishAskable,
    onCrossDrop,
    onDragStart,
    lift: gridLift,
    onLift,
    dropTargets,
    ownedIds,
    wantIds,
    tradeIds,
    onOwnedPress,
    scanUrlOf,
  }: BinderGridProps,
  ref,
) {
  // Passive catalog subscription: card *images* come from the id directly (cardThumbUrl), so the
  // grid never forces the ~25 MB catalog load just to render — covers paint immediately. When the
  // catalog is already loaded (editor/picker), we use it only to enrich (the jumbo/V-UNION badge).
  // Captions, though, need real metadata (name/set/rarity/…), so turning them on forces the load.
  // Whether a caption STRIP is needed under each card. Not simply "any field is on": the finish is
  // drawn on the card itself, so turning only that on must not carve height out of every pocket.
  const theme = useTheme();
  const captionOn = hasTextCaption(captionFields);
  // The art credit draws over the art pocket, so it needs no strip and no catalog.
  const artCreditOn = captionFields.includes('art');
  // The catalog load is likewise only forced by fields that actually read card metadata.
  // LABELS ARE LINKS WHEN YOU ARE READING. The price opens the card's TCGplayer page (through
  // the affiliate deep link); every other label runs the browse search that filters to it — this
  // artist, this set, this series, this rarity. Never while editing: a label that took the tap
  // would make the card under it immovable. See labelLinks.ts for the queries.
  const router = useRouter();
  const openLabel = useCallback(
    (key: CaptionFieldKey, card: LinkableCard) => {
      if (labelIsProductLink(key)) {
        // Recorded before the open, never after (lib/analytics trackAffiliateClick).
        trackAffiliateClick('tcgplayer', 'binder_label', 'card', card.id, affiliateConfigured('tcgplayer'));
        void Linking.openURL(productUrl(card.id)).catch(() => {});
        return;
      }
      const query = labelQuery(key, card);
      if (!query) return;
      sendBrowseCommand({ type: 'search', query });
      router.push('/browse');
    },
    [router],
  );
  const onLabel: LabelPress | undefined = editable ? undefined : openLabel;
  const finishOn = captionFields.includes('finish');
  // An art view reads card metadata too: which cards are full art, and the stock card's text.
  // THE PAGE'S VIEW: its own, else the binder's (artView.ts resolveArtView). A pocket may still
  // say otherwise below, unless the page is connected, which is the sheet's shape.
  const pageView = resolveArtView(page.artView, pageStyle?.artView);
  // THE MAT every stock card on this page wears (matStyle.ts): the page's own, else the binder's.
  // drawnMat: a mat whose picture is put away (the Paper look, MIC-108) draws as its paper alone.
  const mat = drawnMat(resolveMatStyle(page.mat, pageStyle?.mat));
  const artSomewhere = !!pageView || page.slots.some((s) => s.artView === 'window');
  const { catalog: fullCatalog } = useCatalog(captionOn || artSomewhere);
  // A SIGNED-OUT READER has no catalogue (use-catalog's tier gate), so the page's own cards come by
  // id from the data server instead, as the Daily Puzzle's do (MIC-118, art-looks-d-01).
  const pageCardIds = useMemo(() => page.slots.flatMap((s) => (s.type === 'card' && s.cardId ? [s.cardId] : [])), [page.slots]);
  const byIdCatalog = useCardsById(captionOn || artSomewhere, fullCatalog, pageCardIds);
  const catalog = fullCatalog ?? byIdCatalog;
  // The frame table (lib/frames): where each card's art is, so an art view cuts the card's own
  // frame and not one window for every era. Fetched once, only when a page shows art.
  const frames = useFrames(artSomewhere);
  // The price caption reads from a separate per-card summary (~2.7MB) — load it only when the
  // Price label is actually turned on, so a plain binder view never pulls it.
  const priceOn = captionFields.includes('price');
  const priceSummary = usePriceSummaryWhen(priceOn);
  const small = width < 220;
  // BACK TO 12 AND 6 (owner, 2026-09-16): the wider 14/10 spacing of 2026-09-15 left sliced art
  // sitting off its pocket edges, because slices were cut for the pockets as they were.
  const pad = small ? 6 : 12;
  const radius = small ? Radii.pageSmall : Radii.page;
  const slotRadius = small ? Radii.slotSmall : Radii.slot;
  // A MATERIAL NEVER CHANGES THE BACKGROUND (owner, 2026-09-13): the page stays whatever colour the
  // binder has, white by default, and the thread, the band and the pocket windows take their tone
  // from that colour's lightness instead of assuming dark cloth.
  // A PICTURE FOR A BACKGROUND (owner, 2026-09-15): the page's colour column may hold a hotlinked
  // image instead. It is drawn under everything; the mat colour stays the plain page's, so the
  // thread, the band and the rings take a light-page tone, which is the safe guess for a photo.
  const matImage = isImageRef(page.backgroundColor) ? page.backgroundColor : undefined;
  const matColor = matImage ? BinderSurface.mat : (page.backgroundColor ?? BinderSurface.mat);
  const darkMat = luminance(matColor) < 0.35;
  // The stitching is the page's; the zip is the binder's (a detail). Either dresses the page.
  // THUMBNAILS DRESS TOO (owner, 2026-09-15): a binder's preview on the shelf shows its stitches
  // and its zip, scaled down in PageDressing, so a list of binders shows what each one is.
  // THE BINDER DECIDES (owner, 2026-09-15): every page is single-stitched in the automatic
  // thread at BINDER_STITCH_OPACITY; a stored material or thread is not drawn. See pageStyle.
  const stitched = true;
  const zip = pageStyle?.details?.zip;
  const dressed = true;
  const ink = threadInk(matColor, { opacity: BINDER_STITCH_OPACITY });
  /**
   * A MATERIAL NEVER MOVES A POCKET (owner, 2026-09-13): the spacing is the classic page's in every
   * material, so switching Stitched or Zip on changes what the page is made of and nothing about
   * where anything sits. The hem and the coil are drawn in the page's own 14px padding (see
   * binderLayout PAD/GAP for where the two spacing numbers are decided).
   */
  const frame = 0;
  // Strip reserved under each card for its labels (0 when off). Fits ~two lines of small text;
  // the card keeps its aspect and the caption sits in this strip directly below it.
  /**
   * A CONNECTED PAGE HAS NO GAPS AND NO CAPTIONS (artView.ts). Its cells are art windows, not
   * cards, so they are the window's shape and sit edge to edge: the illustration one card
   * continues onto the next has to meet itself. The sheet is shorter than a page of cards, so it
   * is centred on the page (sheetTop below) and the page keeps its height.
   */
  const connected = pageView === 'connected';
  // The sheet's cut (artView.ts connectedCut): the cards' own frames, exact for one class and the
  // intersection for several; the art inside the border, spaced by it, when every card is full art.
  const cut: SheetCut = connected
    ? connectedCut(page.slots.map((s) => (s.type === 'card' ? resolveCatalogCardWith(catalog, s.cardId) : undefined)), frames)
    : WINDOW_CUT;
  const captionH = captionOn && !connected ? (small ? 30 : 34) : 0;

  const innerW = width - pad * 2 - frame * 2;
  // THE GAP FOLLOWS THE POCKET (binderLayout POCKET_GAP_RATIO), the same share the Slice Studio
  // cut the pieces with, so a picture across several pockets meets itself at every gap.
  // A FULL-ART SHEET KEEPS THE BAND'S SPACE (artView.ts SheetCut.gapOverW): the cells are the
  // arts and the gap is the two silver bands they lost, in the page's colour, so the sheet is
  // exactly a page of whole cards butted together, which is how the art was drawn to meet.
  const full = connected && cut.kind === 'full';
  const fullW = innerW / page.cols;
  const cellW = full ? fullW / (1 + cut.gapOverW) : cellWidthFor(innerW, page.cols);
  const gap = full ? cellW * cut.gapOverW : connected ? 0 : gapFor(cellW);
  const cellH = cellW * (connected ? cut.aspect : CARD_ASPECT);
  // How much the emphasised labels (price / owned / finish) grow at this pocket size.
  const chipScale = emphasisScale(cellW);
  const label = labelColors(theme);
  // Vertical step includes the caption strip so every row reserves room for its labels. A card
  // box keeps the card's own height (cellH); spanning cards absorb the intermediate strips + gaps
  // so a 2×2 still reads as one rectangle, with its single caption below the whole thing.
  const colStep = cellW + gap;
  const rowStep = cellH + gap + captionH;
  const innerH = (cellH + captionH) * page.rows + gap * (page.rows - 1);
  // ONE PICTURE ACROSS THE PAGE'S MATS (matStyle.ts spread): every stock card on a window page
  // shows its slice, and so does every empty pocket, so the page reads as one unified mat.
  const spread = !!mat?.picture && mat.spread === 'page' && pageView === 'window' && !connected;
  // The picture is laid over the pockets alone: a caption strip under each row would otherwise stretch it past the cards' edges.
  const matRowStep = cellH + gap;
  const matInnerH = cellH * page.rows + gap * (page.rows - 1);
  // The height a page of CARDS would have had, so a connected sheet can sit in its middle.
  const cardsH = cellW * CARD_ASPECT * page.rows + gapFor(cellW) * (page.rows - 1);
  const sheetTop = connected ? Math.max(0, (cardsH - innerH) / 2) : 0;
  // Where the grid's (0,0) sits inside the page box.
  const gridX = pad + frame;
  const gridY = pad + sheetTop;
  /**
   * THE RING ROUND EVERY SLOT (owner, 2026-09-13). A card is drawn 1.5% smaller than its pocket and the
   * band that leaves is a solid colour: the page's own background, exactly, so it reads as
   * transparent on any page, or the sleeve colour when one is set. It used to be a near-white
   * backing with square corners behind a rounded picture, which on a coloured page showed as a
   * white triangle at every corner. Art pieces take the same ring (the backing colour, or the page's)
   * so a card and the art beside it share one grid line, top and bottom.
   */
  const ringPad = Math.max(1, Math.round(cellW * 0.015));
  // MIC-108 (owner, 2026-12-25: "make all scrim uniform"): an Auto mat's ONE scrim for the page,
  // read under every stock card's text and dex corner, so every pocket matches.
  const fitSample = usePictureLuminance(pageView === 'window' && !connected && mat?.picture && mat.adapt ? mat.picture : undefined);
  // MIC-108 step 3: facts every stock card shares come off every card and show once under the
  // pockets (Triage 2026-12-25: nine equal cards); the art grows into the room.
  // The React Compiler memoizes these two; a hand-written useMemo could not be preserved.
  const once = (() => {
    if (connected || !(cellW > 0)) return undefined;
    const facts = pageSharedFacts(
      page.slots.filter((s) => s.type === 'card' && s.cardId).sort((a, b) => a.row - b.row || a.col - b.col).map((s) => resolveCatalogCardWith(catalog, s.cardId)),
      mat ?? undefined,
      pageView,
    );
    if (!facts) return undefined;
    // THE ART KEEPS ITS PRINTED SIZE (owner, 2026-12-30: "We should never be increasing the size of the image"). The
    // window used to grow into the room the shared facts left on every look without a page-wide picture (Plain, Match
    // the art, Daylight or Midnight with no picture), while the printed mat's hole never did. Now it never grows.
    return { shared: facts.shared, line: facts.line, aspect: undefined };
  })();
  // MIC-125: the line goes to the page's description (About card, details), not under the pockets.
  // A thumbnail skips it: the full-size grid of the same page publishes it.
  const onceLine = once?.line;
  useEffect(() => {
    if (!small) setPageFactsLine(page.id, onceLine);
  }, [page.id, onceLine, small]);
  const pageFit = (() => {
    if (!fitSample || !mat || !(cellW > 0)) return undefined;
    const cards = page.slots.filter((s) => s.type === 'card');
    return pageFitFor(mat, fitSample, cards.map((s) => (spread ? spreadSlice(s.row, s.col, colStep, matRowStep, innerW, matInnerH) : undefined)), cellW - ringPad * 2, cellH - ringPad * 2, once?.aspect);
  })();

  const box = (row: number, col: number, rowSpan: number, colSpan: number): BoxStyle => ({
    position: 'absolute',
    left: col * colStep,
    top: row * rowStep,
    width: colSpan * cellW + (colSpan - 1) * gap,
    height: rowSpan * cellH + (rowSpan - 1) * (gap + captionH),
  });

  // Window-position measurement so the editor can hit-test a cross-page drop against this grid.
  const rootRef = useRef<View>(null);
  /** The selected pocket's action bar, for the host's hint (measureToolbar). */
  const toolbarRef = useRef<View>(null);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      remeasure: () =>
        rootRef.current?.measureInWindow((x, y) => {
          originRef.current = { x, y };
        }),
      measureToolbar: (cb) => {
        if (!toolbarRef.current) {
          cb(null);
          return;
        }
        toolbarRef.current.measureInWindow((x, y, w, h) => cb(w > 0 ? { x, y, width: w, height: h } : null));
      },
      hitTest: (windowX, windowY) => {
        const origin = originRef.current;
        // Reject unmeasured grids and non-finite coords — otherwise a NaN slips past the
        // bounds check below (NaN comparisons are all false) and returns a bogus hit.
        if (!origin || !Number.isFinite(windowX) || !Number.isFinite(windowY)) return null;
        const localX = windowX - origin.x - gridX;
        const localY = windowY - origin.y - gridY;
        if (localX < 0 || localY < 0 || localX > innerW || localY > innerH) return null;
        const col = Math.max(0, Math.min(page.cols - 1, Math.floor(localX / colStep)));
        const row = Math.max(0, Math.min(page.rows - 1, Math.floor(localY / rowStep)));
        return { row, col };
      },
      localToWindow: (localX, localY) => {
        const origin = originRef.current;
        if (!origin) return null;
        return { x: origin.x + gridX + localX, y: origin.y + gridY + localY };
      },
      measureCell: (row, col, done) => {
        const node = rootRef.current;
        // Reject an unmounted grid rather than return NaN, as hitTest does: a caller drawing at a
        // guessed position is worse than one drawing nothing.
        if (!node || !Number.isFinite(row) || !Number.isFinite(col)) {
          done(null);
          return;
        }
        node.measureInWindow((x, y) => {
          // Keep the origin fresh for hitTest while we are here: this IS a remeasure.
          originRef.current = { x, y };
          done({ x: x + gridX + col * colStep, y: y + gridY + row * rowStep, width: cellW, height: cellH });
        });
      },
    }),
    [gridX, gridY, innerW, innerH, colStep, rowStep, cellW, cellH, page.cols, page.rows],
  );

  // Shared drag state: which slot is lifted, and its live translation. Only one drags at a time.
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const [dragId, setDragId] = useState<string | null>(null);
  const toolAnchorRef = useRef<View>(null);
  // SLEEVES MOTION (MIC-017, owner 2026-11-10: "basically always"): every card that arrives in a
  // pocket slides in through that pocket's opening edge, and every card that leaves one (moved,
  // swapped, removed, sent to the hand, undone) slides out through its old pocket's edge. Cards on
  // the page when it first draws stay still. Many at once: shorter and staggered. Reduced motion: none.
  const [settled, setSettled] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    if (!SLEEVES) return;
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((on) => live && setReduceMotion(on)).catch(() => {});
    const t = setTimeout(() => setSettled(true), 900);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, []);
  // EDIT MODE ONLY (MIC-042, owner 2026-11-16: "when viewing a binder, we don't need the slide in /
  // out animation in the pockets ... only in edit mode"). Viewing and paging draw pockets still.
  const motionOn = SLEEVES && editable && settled && !reduceMotion;
  const slideDx = (col: number) => (pocketOpening(page.cols, outerEdge ?? 'right', col) === 'right' ? 1 : -1) * Math.round(cellW * 0.6);
  const slideTiming = (n: number) => ({ duration: n > 6 ? 170 : 260, step: n > 6 ? 25 : 40 });
  const sigKey = SLEEVES ? page.slots.map(slotSig).join(';') : '';
  // What changed since the cards last changed: arrivals slide in, departures leave as copies.
  // Tracked in state and updated DURING render when the cards change (React's "adjust state on a
  // prop change" pattern), so the committed draw already knows which cards just arrived.
  const [seen, setSeen] = useState<{ key: string; slots: DemoSlot[]; arrived: Set<string> }>(() => ({ key: sigKey, slots: page.slots, arrived: new Set() }));
  const [ghosts, setGhosts] = useState<{ key: string; slot: DemoSlot; delay: number; duration: number }[]>([]);
  if (SLEEVES && seen.key !== sigKey) {
    const before = new Set(seen.slots.map(slotSig));
    const now = new Set(page.slots.map(slotSig));
    const arrived = new Set([...now].filter((x) => !before.has(x)));
    const gone = seen.slots.filter((x) => !now.has(slotSig(x)));
    setSeen({ key: sigKey, slots: page.slots, arrived: motionOn ? arrived : new Set() });
    if (motionOn && gone.length) {
      const { duration, step } = slideTiming(gone.length);
      setGhosts((cur) => [...cur, ...gone.map((g, i) => ({ key: `${slotSig(g)}@${sigKey.length}:${i}:${cur.length}`, slot: g, delay: Math.min(i * step, 240), duration }))]);
    }
  }
  // Departed copies go once they have played.
  useEffect(() => {
    if (!ghosts.length) return;
    const t = setTimeout(() => setGhosts([]), 700);
    return () => clearTimeout(t);
  }, [ghosts]);
  const arrivals = seen.arrived.size;
  let arrivalIndex = 0;
  // MIC-041: NO > WANT > OWNED > TRADE, what each pocket's corner circle shows.
  const markOf = (cardId?: string): PocketState =>
    cardId && ownedIds ? pocketStateOf(cardId, ownedIds, wantIds ?? NO_IDS, tradeIds ?? NO_IDS) : 'no';
  // A slot's picture: the pocket's content, also drawn for a card on its way out.
  const contentFor = (slot: DemoSlot) => (
            <SlotContent
              pageTitle={page.title}
              onArtHover={setHoverArt}
              slot={slot}
              radius={slotRadius}
              small={small}
              catalog={catalog}
              owned={!!(slot.cardId && ownedIds?.has(slot.cardId))}
              mark={markOf(slot.cardId)}
              scanUri={slot.cardId ? scanUrlOf?.(slot) : undefined}
              captionFields={captionFields}
              instantImages={instantImages}
              // POCKET, THEN PAGE, THEN BINDER (owner, 2026-09-14): the first that is set wins,
              // and a layer set to "none" wins with bare pockets (resolveWear).
              sleeve={resolveWear(slot.sleeve, page.sleeve, pageStyle?.sleeve)}
              artBacking={resolveWear(slot.artBacking, page.artBacking, pageStyle?.artBacking)}
              dressed={dressed}
              ring={matColor}
              ringPad={ringPad}
              label={label}
              artView={connected ? 'connected' : resolveArtView(slot.artView, page.artView, pageStyle?.artView)}
              cut={cut}
              frames={frames}
              mat={mat}
              pageFit={pageFit}
              once={once ? { shared: once.shared, aspect: once.aspect } : undefined}
              matSlice={spread ? spreadSlice(slot.row, slot.col, colStep, matRowStep, innerW, matInnerH) : undefined}
              price={slot.cardId ? priceFor(priceSummary, slot.cardId, variantOf?.(slot)) : undefined}
            chipScale={chipScale}
            onLabel={onLabel}
            />
          );

  // A card's picture in its pocket, sliding in when it has just arrived there.
  const sleeveWrap = (slot: DemoSlot, content: ReactNode): ReactNode => {
    if (!SLEEVES) return content;
    const sig = slotSig(slot);
    const isNew = seen.arrived.has(sig);
    const { duration, step } = slideTiming(arrivals);
    const delay = isNew ? Math.min(arrivalIndex++ * step, 240) : 0;
    return (
      <SleeveSlide key={sig} dx={slideDx(slot.col)} delay={delay} duration={duration} animate={motionOn && isNew}>
        {content}
      </SleeveSlide>
    );
  };
  // WHICH RESERVED PANEL THE POINTER IS OVER, held here rather than in the pocket, because a
  // pocket clips its own contents and a card drawn inside one is sliced off at the pocket edge.
  // Drawn below as a sibling of the cells, where nothing clips it.
  const [hoverArt, setHoverArt] = useState<DemoSlot | null>(null);
  // CLOSED by a page turn, not hidden: the hover is forgotten, so the card does not come back
  // when the turn lands under a pointer that never moved — it takes a fresh hover-in, like every
  // other hover card (see hoverGate). Reset during render, React's own answer for derived state.
  const hoverSuspended = useHoverSuspended();
  if (hoverSuspended && hoverArt) setHoverArt(null);
  const dragged = dragId ? page.slots.find((s) => s.id === dragId) : undefined;

  // The slot currently showing a resize handle (edit mode, selected, and not being dragged).
  const resizeSlot =
    editable && selectedSlotId && !dragId
      ? page.slots.find((s) => s.id === selectedSlotId)
      : undefined;

  // THE LIFT. The ghost used to mount already at scale 1.06 — a card that was simply, instantly,
  // bigger. Grabbing a real card lifts it: it grows, tilts, and throws a longer shadow, and all
  // three have to arrive together for it to read as picked up rather than swapped in. `lift` runs
  // 0 → 1 on grab so scale and tilt share one spring.
  const lift = useSharedValue(0);
  useEffect(() => {
    lift.value = withSpring(dragId ? 1 : 0, LIFT);
  }, [dragId, lift]);
  // The landing box follows the SNAPPED cell, not the finger: it should sit squarely in the pocket
  // the card will occupy, which is the question the user is actually asking mid-drag.
  const landingStyle = useAnimatedStyle(() => {
    if (!dragged) return { opacity: 0 };
    const stepX = cellW + gap;
    const stepY = cellH + gap + captionH;
    const col = Math.round((dragged.col * stepX + dragX.value) / stepX);
    const row = Math.round((dragged.row * stepY + dragY.value) / stepY);
    const inside = col >= 0 && row >= 0 && col + dragged.colSpan <= page.cols && row + dragged.rowSpan <= page.rows;
    return {
      opacity: inside ? 1 : 0,
      transform: [{ translateX: col * stepX }, { translateY: row * stepY }],
    };
  });

  const ghostStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: dragX.value },
      { translateY: dragY.value },
      { scale: 1 + 0.06 * lift.value },
      { rotate: `${2.5 * lift.value}deg` },
    ],
  }));

  const occupied = occupiedCells(page);
  const emptyCells: { row: number; col: number }[] = [];
  for (let r = 0; r < page.rows; r += 1) {
    for (let c = 0; c < page.cols; c += 1) {
      if (!occupied.has(`${r},${c}`)) emptyCells.push({ row: r, col: c });
    }
  }
  // THE SMALLEST PICTURE THAT FITS THE POCKET (MIC-018, 2026-11-07). Pockets used to choose by the
  // PAGE's width, so every pocket of a 370 px phone page fetched the 640 px picture to show it
  // 108 px wide. The pocket's own width now decides, at no more than 2x pixel density: the 245 px
  // thumbnail covers a pocket up to about 130 px, which is every pocket on a phone.
  const pocketImages = { tier: (cellW * Math.min(PixelRatio.get(), 2) <= 260 ? 245 : 640) as 245 | 640, eager: eagerImages };

  return (
    <PocketImages.Provider value={pocketImages}>
    <View
      ref={rootRef}
      // Marks the page rectangle for the editor's wheel-to-flip hit test (web): only a wheel
      // DIRECTLY over a page flips, not one over the surrounding mat/gaps. react-native-web renders
      // dataSet as data-* attrs; the RN View types omit it, hence the typed spread. No-op on native.
      {...({ dataSet: { binderPage: '1' } } as unknown as ViewProps)}
      style={[
        styles.page,
        { width, padding: pad, borderRadius: radius, backgroundColor: matColor },
        minHeight != null && { minHeight, justifyContent: 'center' },
      ]}>
      {/* The page's picture, when its background is one: under the material and the pockets. */}
      {matImage ? (
        <Image
          source={{ uri: matImage }}
          style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={instantImages ? 0 : 150}
          pointerEvents="none"
        />
      ) : null}
      {/* THE PAGE'S MATERIAL, drawn under the pockets and over the mat: fabric, a hem or a cover
          band with the zip's coil in it. See PageDressing. */}
      {dressed ? (
        <PageDressing stitch="stitch" zip={zip} style={pageStyle ?? undefined} mat={matColor} ink={ink} radius={radius} band={pad} outerEdge={outerEdge} rows={page.rows} cols={page.cols} />
      ) : null}
      <View style={{ width: innerW, height: innerH, marginTop: sheetTop, marginBottom: sheetTop }}>
        {/* Pocket recesses for every cell — visible, deliberate negative space. A connected
            sheet has no pockets: an empty cell there is the page showing through. */}
        {connected ? null : Array.from({ length: page.rows * page.cols }).map((_, i) => {
          const row = Math.floor(i / page.cols);
          const col = i % page.cols;
          const b = box(row, col, 1, 1);
          // On fabric a pocket is a squarer window: the seams round it are straight, so its corners
          // are barely rounded, the way a welded sleeve's are.
          const pocketRadius = dressed ? 3 : slotRadius;
          return (
            <View key={`pocket-${row}-${col}`} style={[b, styles.pocket, { borderRadius: pocketRadius }, dressed && darkMat && styles.pocketOnFabric]}>
              <View style={[styles.pocketInnerShadow, { borderTopLeftRadius: pocketRadius, borderTopRightRadius: pocketRadius }]} />
            </View>
          );
        })}

        {/* THE SEAMS BETWEEN THE POCKETS (owner, 2026-09-13; redrawn 2026-09-15 from the reference
            binder). A pocket page is welded to its sheet along STRAIGHT lines, one down every gap
            between columns and one across every gap between rows, and the weld shows as a run of
            small pale stitches. They run the full length of the page whatever is in the pockets;
            nothing about them follows a card. The hems round the outside, and which edge has none
            (the one the cards load through), are PageDressing's: see seamLines. */}
        {stitched
          ? (() => {
              const lines = seamLines(page.rows, page.cols, outerEdge);
              // The weld sits on the sealed pocket's edge, which is the outer-side column's: the
              // run is nudged that way off the gap's centre, as the reference shows it.
              const lean = (outerEdge ?? 'right') === 'left' ? -2 : 2;
              return [
                ...lines.v
                  .filter((i) => i > 0 && i < page.cols)
                  .map((i) => (
                    <Seam key={`seam-v-${i}`} vertical at={i * colStep - gap / 2 + (small ? lean / 2 : lean)} from={0} length={innerH} double={false} ink={ink} dark={darkMat} tiny={small} />
                  )),
                ...lines.h
                  .filter((i) => i > 0 && i < page.rows)
                  .map((i) => (
                    <Seam key={`seam-h-${i}`} at={i * rowStep - gap / 2} from={0} length={innerW} double={false} ink={ink} dark={darkMat} tiny={small} />
                  )),
              ];
            })()
          : null}

        {/* WHERE THIS CARD WILL LAND. Slices have had a drop-target highlight since they existed;
            a dragged CARD had none, so the only way to learn where it would go was to let go and
            find out. Tracks the snapped cell live, under the drag ghost. */}
        {dragged ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.dropTarget,
              landingStyle,
              {
                position: 'absolute',
                width: dragged.colSpan * cellW + (dragged.colSpan - 1) * gap,
                height: dragged.rowSpan * cellH + (dragged.rowSpan - 1) * (gap + captionH),
                borderRadius: slotRadius,
              },
            ]}
          />
        ) : null}

        {/* Legal drop-target highlights while a tray slice is armed/dragged (above pockets). */}
        {dropTargets?.map((t) => (
          <View
            key={`drop-${t.row}-${t.col}-${t.rs}-${t.cs}`}
            pointerEvents="none"
            style={[box(t.row, t.col, t.rs, t.cs), styles.dropTarget, { borderRadius: slotRadius }]}
          />
        ))}

        {/* An empty pocket's slice of the page-wide mat picture: the picture continues across the
            gap as if a mat were there, which is what makes the spread one piece. Under the tap
            target, and never a control. */}
        {spread
          ? emptyCells.map(({ row, col }) => (
              <View key={`spread-${row}-${col}`} pointerEvents="none" style={[box(row, col, 1, 1), { borderRadius: slotRadius, overflow: 'hidden' }]} testID="mat-spread-empty">
                <Image source={{ uri: mat!.picture }} style={{ position: 'absolute', ...spreadSlice(row, col, colStep, matRowStep, innerW, matInnerH) }} contentFit="cover" cachePolicy="memory-disk" transition={0} />
              </View>
            ))
          : null}

        {/* Empty-cell tap targets (edit mode only; neighbours in the spread omit onCellPress). */}
        {editable && onCellPress &&
          emptyCells.map(({ row, col }) => (
            // An empty pocket is the most-clicked thing on this screen and it answered nothing:
            // no cursor, no hover, no press state. A dashed rectangle that does not react reads as
            // a placeholder rather than a control, which is why the audit found people hunting for
            // the "add" button that was already under their pointer.
            <Pressable
              key={`add-${row}-${col}`}
              // Named, so "which pocket am I filling" is answerable by a test and not only by eye.
              testID={
                activeCell?.row === row && activeCell?.col === col ? 'binder-active-pocket' : undefined
              }
              style={({ pressed, hovered }) => [
                box(row, col, 1, 1),
                styles.addCell,
                { borderRadius: slotRadius },
                hovered && styles.addCellHovered,
                pressed && styles.addCellPressed,
                activeCell?.row === row && activeCell?.col === col && styles.addCellActive,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Add a card to row ${row + 1}, column ${col + 1}`}
              onPressIn={(e) => {
                pressStart = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
              }}
              onPress={(e) => {
                // A swipe that started here turned the page (MIC-017 phone-nav); it is not a tap.
                if (PHONE_NAV && pressStart && Math.hypot(e.nativeEvent.pageX - pressStart.x, e.nativeEvent.pageY - pressStart.y) > 12) return;
                onCellPress?.(row, col);
              }}>
              {({ pressed, hovered }) => (
                <>
                  {!small && (
                    <Text style={[styles.addPlus, (hovered || pressed) && styles.addPlusLit]}>+</Text>
                  )}
                  {!small && SLEEVES && cellW >= 64 ? (
                    <Text style={[styles.sleeveHint, (hovered || pressed) && styles.addPlusLit]}>drop a card</Text>
                  ) : null}
                </>
              )}
            </Pressable>
          ))}

        {/* WHAT THIS PANEL IS FOR, on hover. Outside every pocket, so it is not clipped; keyed
            off the panel's own role, which the template stored when it reserved the pocket.
            pointerEvents none, so it can never intercept the click heading for the panel. */}
        {hoverArt?.artRole && hoverArt.artRole in ART_ROLE_GUIDE && !small ? (
          (() => {
            const role = hoverArt.artRole as ArtRole;
            const guide = ART_ROLE_GUIDE[role];
            const b = box(hoverArt.row, hoverArt.col, hoverArt.rowSpan, hoverArt.colSpan);
            return (
              <AboutHoverCard
                kicker={ART_ROLE_LABELS[role]}
                text={guide.what}
                bullets={guide.examples}
                note={guide.avoid}
                style={{
                  // Under the panel normally; ABOVE it for a panel in the lower half, where a card
                  // hung below would run off the bottom of the page and be read half-cut. Left
                  // edge aligned to the panel, pulled back inside the page near the right margin.
                  ...((b.top as number) + (b.height as number) > innerH * 0.55
                    ? { bottom: innerH - (b.top as number) + 6 }
                    : { top: (b.top as number) + (b.height as number) + 6 }),
                  left: Math.max(0, Math.min((b.left as number), Math.max(0, innerW - 320))),
                }}
              />
            );
          })()
        ) : null}

        {/* Placed slots. */}
        {page.slots.map((slot) => {
          // A filled pocket is a target too — "Replace" points a panel at one — so the active mark
          // is not limited to empty cells. Either reason shows the same outline: what the page has
          // to say is "this is the one", not why.
          const isActive =
            !!activeCell && activeCell.row === slot.row && activeCell.col === slot.col;
          const selected =
            editable && (isActive || slot.id === selectedSlotId || !!multiSelectedIds?.has(slot.id));
          const style = box(slot.row, slot.col, slot.rowSpan, slot.colSpan);
          const content = contentFor(slot);
          if (!editable) {
            return (
              <View key={slot.id} style={style}>
                {sleeveWrap(slot, content)}
              </View>
            );
          }
          return (
            <DraggableSlot
              key={slot.id}
              slot={slot}
              boxStyle={style}
              selected={selected}
              slotRadius={slotRadius}
              dimmed={slot.id === dragId}
              cellW={cellW}
              cellH={cellH}
              gap={gap}
              captionH={captionH}
              dragX={dragX}
              dragY={dragY}
              onSetDragId={setDragId}
              onTap={onSlotPress}
              onDropSlot={onDropSlot}
              onCrossDrop={onCrossDrop}
              onDragStart={onDragStart}
              lift={gridLift}
              onLift={onLift}>
              {sleeveWrap(slot, content)}
            </DraggableSlot>
          );
        })}

        {/* Cards leaving their pockets (MIC-017 sleeves motion): a copy of the old picture at the
            old pocket, sliding out through its opening edge, then gone. Never a control. */}
        {ghosts.map((g) => (
          <View key={g.key} pointerEvents="none" style={[box(g.slot.row, g.slot.col, g.slot.rowSpan, g.slot.colSpan), { zIndex: 4 }]}>
            <SleeveSlide dx={slideDx(g.slot.col)} delay={g.delay} duration={g.duration} leaving animate>
              {contentFor(g.slot)}
            </SleeveSlide>
          </View>
        ))}

        {/* SLEEVES (MIC-017, 'dev' flag): the clear plastic over every pocket, card or not. A
            glare across the face and a lip down the edge the pocket opens on (pocketOpening), so
            the side a card slides in from is visible. Never a control. */}
        {SLEEVES
          ? (() => {
            // A piece spanning pockets (sliced art) reads as one picture; no sleeve stripes across it.
            const spanned = new Set(page.slots.filter((x) => x.rowSpan > 1 || x.colSpan > 1).flatMap((x) => slotCells(x)));
            return Array.from({ length: page.rows * page.cols }, (_, i) => {
              const row = Math.floor(i / page.cols);
              const col = i % page.cols;
              if (spanned.has(`${row},${col}`)) return null;
              const opens = pocketOpening(page.cols, outerEdge ?? 'right', col);
              return (
                <View key={`sleeve-${row}-${col}`} pointerEvents="none" testID="pocket-sleeve" style={[box(row, col, 1, 1), styles.sleeve, { borderRadius: slotRadius }]}>
                  <LinearGradient
                    pointerEvents="none"
                    colors={['rgba(255,255,255,0.42)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0.16)']}
                    locations={[0, 0.3, 0.68, 1]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={StyleSheet.absoluteFill}
                  />
                  <View style={[styles.sleeveLip, opens === 'left' ? styles.sleeveLipLeft : styles.sleeveLipRight]} />
                </View>
              );
            });
          })()
          : null}

        {/* PRINT-FINISH CHIPS (N / H / RH …), a sibling layer rather than a child of the slot.
            It has to be: in edit mode the slot content is wrapped by DraggableSlot's
            Gesture.Exclusive(pan, tap), and every existing in-slot overlay — the owned tick, the
            JUMBO badge, the foil sheen, the caption — is pointerEvents="none". SlotToolbar is the
            precedent for something tappable, and it lives outside the draggable too.

            Top-right is the only free corner: top-left is the owned ✓, bottom-left the kind badge,
            below is the caption strip, and bottom-right is the resize knob. zIndex 20 puts it over
            the card but under the drag ghost (50) and the resize overlay (40). */}
        {variantOf &&
          finishOn &&
          !small &&
          page.slots.map((slot) => {
            if (!slot.cardId) return null;
            // Not on a connected sheet: the cell is a piece of one picture, not a pocket.
            if (connected) return null;
            // CARDS ONLY (owner, 2026-09-13). A finish is a fact about a printed card in a pocket:
            // holo, reverse holo, first edition. An art piece is a picture printed on cardstock, so
            // it has no finish to state, even when the picture was cut from a card and keeps that
            // card's id. Thirty Years, Thirty Pages put an "H" in the corner of every panel cut from
            // a holo card, which read as a claim that the art itself was holographic.
            if (slot.type !== 'card') return null;
            const variant = variantOf(slot);
            // An unanswered pocket still gets a target, but only where it can be answered.
            const asking = !variant && !!onVariantPress && !!finishAskable?.(slot);
            if (!variant && !asking) return null;
            const chip = variant ? chipFor(variant) : UNSET_CHIP;
            const b = box(slot.row, slot.col, slot.rowSpan, slot.colSpan);
            return (
              // A right-ALIGNED strip rather than a left-positioned chip: the label is one to
              // three characters wide, so anchoring the left edge would push '1EH' off the pocket.
              // box-none lets taps through everywhere except the chip itself, which matters
              // because this strip spans the pocket's full width.
              <View
                key={`pv-${slot.id}`}
                pointerEvents="box-none"
                style={[
                  styles.variantRow,
                  // FRAMED_INSET, not 2: this strip is in grid coordinates, so it has to pay the
                  // card frame's border and padding itself to line up with the owned mark opposite.
                  {
                    left: b.left + FRAMED_INSET,
                    top: b.top + FRAMED_INSET,
                    width: b.width - FRAMED_INSET * 2,
                  },
                ]}>
                <Pressable
                  onPress={onVariantPress ? () => onVariantPress(slot) : undefined}
                  disabled={!onVariantPress}
                  accessibilityRole="button"
                  accessibilityLabel={`${chip.label}${onVariantPress ? ', tap to change the print finish' : ''}`}
                  // Outward slop is free; inward it is not — the gap between pockets is only a few
                  // pixels and this layer paints above them, so a symmetric slop would swallow taps
                  // meant for the neighbouring card.
                  hitSlop={{ top: 10, right: 10, bottom: 6, left: 6 }}
                  style={[
                    styles.variantChip,
                    {
                      backgroundColor: chip.fill,
                      // Padding rides the same scale, or a big letter sits in a small pill.
                      paddingHorizontal: chipBox(chipScale).padH,
                      paddingVertical: chipBox(chipScale).padV,
                    },
                    // Hollow, so a prompt never passes for an answer at a glance.
                    asking && styles.variantChipAsking,
                  ]}>
                  <Text style={[styles.variantChipText, emphasisType(chipScale), { color: chip.text }]}>
                    {chip.letter}
                  </Text>
                </Pressable>
              </View>
            );
          })}

        {/* THE OWNED TARGET (owner, 2026-10-26): the same overlay idea as the finish chip, on the
            other corner. Owned pockets get a transparent target over their tick; unowned ones get a
            hollow ring, so the tap has somewhere to land and the invitation is visible. */}
        {onOwnedPress &&
          ownedIds &&
          !small &&
          page.slots.map((slot) => {
            if (!slot.cardId || slot.type !== 'card' || connected) return null;
            const state = markOf(slot.cardId);
            const b = box(slot.row, slot.col, slot.rowSpan, slot.colSpan);
            const size = chipBox(chipScale).height;
            return (
              <View
                key={`own-${slot.id}`}
                pointerEvents="box-none"
                style={[styles.ownedRow, { left: b.left + FRAMED_INSET, top: b.top + FRAMED_INSET, width: b.width - FRAMED_INSET * 2 }]}>
                <Pressable
                  onPress={() => onOwnedPress(slot)}
                  accessibilityRole="button"
                  accessibilityState={{ checked: state !== 'no' }}
                  accessibilityLabel={POCKET_LABEL[state]}
                  hitSlop={{ top: 10, left: 10, bottom: 6, right: 6 }}
                  testID={`owned-toggle-${slot.id}`}
                  style={[styles.ownedTarget, { width: size, height: size, borderRadius: size / 2 }, state === 'no' && styles.ownedRing]}
                />
              </View>
            );
          })}

        {/* Metadata captions under each card, an independent layer so it doesn't disturb the
            draggable slot wrappers. Only cards (slots with a cardId) get a caption. */}
        {captionOn &&
          page.slots.map((slot) => {
            if (!slot.cardId) return null;
            const b = box(slot.row, slot.col, slot.rowSpan, slot.colSpan);
            return (
              <SlotCaption
                key={`cap-${slot.id}`}
                cardId={slot.cardId}
                catalog={catalog}
                fields={captionFields}
                price={priceFor(priceSummary, slot.cardId, variantOf?.(slot))}
                left={b.left}
                top={b.top + b.height}
                width={b.width}
                height={captionH}
                small={small}
                onLabel={onLabel}
              />
            );
          })}

        {/* Source attribution OVER the bottom of custom artwork (owner, 2026-10-13): its own
            label, "Art", on by default, so it no longer depends on a strip field being on. Every
            piece carries its credit, so a sliced scene labels each pocket. Derived from the stored
            source URL; slices are never re-hosted. */}
        {artCreditOn &&
          page.slots.map((slot) => {
            if (slot.type !== 'artwork' || !slot.imageUrl || slot.cardId) return null;
            const b = box(slot.row, slot.col, slot.rowSpan, slot.colSpan);
            return (
              <ArtCaption
                key={`art-cap-${slot.id}`}
                url={slot.imageUrl}
                attribution={slot.attribution}
                left={b.left}
                top={b.top}
                width={b.width}
                height={b.height}
                small={small}
              />
            );
          })}

        {/* Floating ghost of the slot being dragged (rendered above everything). With `lift` the
            editor draws it instead, above the trash can. */}
        {dragged && !gridLift ? (
          <Animated.View
            pointerEvents="none"
            style={[
              box(dragged.row, dragged.col, dragged.rowSpan, dragged.colSpan),
              styles.ghost,
              ghostStyle,
            ]}>
            <SlotContent
              pageTitle={page.title}
              onArtHover={setHoverArt}
              slot={dragged}
              radius={slotRadius}
              small={small}
              catalog={catalog}
              owned={!!(dragged.cardId && ownedIds?.has(dragged.cardId))}
              mark={markOf(dragged.cardId)}
              scanUri={dragged.cardId ? scanUrlOf?.(dragged) : undefined}
              captionFields={captionFields}
              instantImages={instantImages}
              sleeve={resolveWear(dragged.sleeve, page.sleeve, pageStyle?.sleeve)}
              artBacking={resolveWear(dragged.artBacking, page.artBacking, pageStyle?.artBacking)}
              dressed={dressed}
              ring={matColor}
              ringPad={ringPad}
              label={label}
              artView={connected ? 'connected' : resolveArtView(dragged.artView, page.artView, pageStyle?.artView)}
              cut={cut}
              frames={frames}
              mat={mat}
              pageFit={pageFit}
              once={once ? { shared: once.shared, aspect: once.aspect } : undefined}
              matSlice={spread ? spreadSlice(dragged.row, dragged.col, colStep, matRowStep, innerW, matInnerH) : undefined}
              price={dragged.cardId ? priceFor(priceSummary, dragged.cardId, variantOf?.(dragged)) : undefined}
            chipScale={chipScale}
            />
          </Animated.View>
        ) : null}

        {/* Drag-to-resize handle on the selected slot (edit mode). */}
        {onResizeSlot && resizeSlot ? (
          <ResizeOverlay
            key={`resize-${resizeSlot.id}`}
            slot={resizeSlot}
            cellW={cellW}
            cellH={cellH}
            gap={gap}
            captionH={captionH}
            rows={page.rows}
            cols={page.cols}
            radius={slotRadius}
            onResizeSlot={onResizeSlot}
          />
        ) : null}

        {/* WHERE THE SHEET CUTS (owner, 2026-09-17). Over every piece of art that spans pockets:
            red dashed lines on the two pocket edges either side of each gap the print has to cut
            across, so the strip between them is the width the picture loses, and one grey dashed
            line where a folded pair folds instead. Read from the same walk the export uses
            (printFit), so the page never promises a piece the sheet will not print. */}
        {cutLines
          ? page.slots
              .filter((s) => s.type === 'artwork' && s.imageUrl && (s.rowSpan > 1 || s.colSpan > 1))
              .map((slot) => {
                const b = box(slot.row, slot.col, slot.rowSpan, slot.colSpan);
                const { rows, cols } = cutBoundaries(slot, insideEdgePairStarts(page.cols, outerEdge ?? 'right'));
                const rowGap = gap + captionH;
                return (
                  <View key={`cut-${slot.id}`} pointerEvents="none" style={[styles.fill, { position: 'absolute' }, b]} testID="cut-lines">
                    {cols.map(({ j, kind }) =>
                      kind === 'cut' ? (
                        <View key={`c${j}`} style={[styles.cutV, { left: j * colStep - gap, width: gap }]} />
                      ) : (
                        <View key={`f${j}`} style={[styles.foldV, { left: j * colStep - gap / 2 }]} />
                      ),
                    )}
                    {rows.map((i) => (
                      <View key={`r${i}`} style={[styles.cutH, { top: i * rowStep - rowGap, height: rowGap }]} />
                    ))}
                  </View>
                );
              })
          : null}

        <View ref={toolAnchorRef} collapsable={false} pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1 }} />
        {/* Quick-action toolbar anchored to the selected pocket (edit mode). */}
        {onReplaceSlot && resizeSlot && slotToolbar ? (
          <SlotToolbar
            key={`toolbar-${resizeSlot.id}`}
            slot={resizeSlot}
            cellW={cellW}
            cellH={cellH}
            gap={gap}
            captionH={captionH}
            innerW={innerW}
            innerH={page.rows * (cellH + gap + captionH) - gap}
            anchorRef={toolAnchorRef}
            onReplace={onReplaceSlot}
            onEditArt={resizeSlot.type === 'artwork' && resizeSlot.imageUrl ? onEditArtSlot : undefined}
            onDuplicate={onDuplicateSlot}
            onRemove={onRemoveSlot}
            onDeselect={onDeselectSlot}
            onStyle={onStyleSlot}
            onSplit={onSplitSlot}
            onMove={onMoveSlot}
            onToTray={onTraySlot}
            hint={hintToolbar}
            hot={pocketHot}
            placement={toolbarPlacement}
            barRef={toolbarRef}
            onSimilar={resizeSlot.cardId ? onSimilarSlot : undefined}
            onColors={resizeSlot.cardId ? onColorsSlot : undefined}
            onAutoFill={resizeSlot.cardId ? onAutoFillSlot : undefined}
            onPickCopy={resizeSlot.cardId ? onPickCopySlot : undefined}
            hasCopy={!!resizeSlot.sourceEntryId}
            name={resizeSlot.cardId ? resolveCardWith(catalog, resizeSlot.cardId)?.name : null}
            pocketNumber={resizeSlot.row * page.cols + resizeSlot.col + 1}
            pageNumber={pageNumber}
          />
        ) : null}
      </View>
      {/* MIC-125: the shared facts moved off the page into its description (About card, print sheet). */}
    </View>
    </PocketImages.Provider>
  );
});

/**
 * A compact action toolbar that floats over the selected pocket — Replace,
 * Duplicate, Remove and a deselect ✕ — so the actions live *at* the object
 * instead of below the whole grid. Sits above the slot (or just inside its top
 * when there's no room above), centred and clamped to the grid width.
 */
function SlotToolbar({
  slot,
  innerH,
  anchorRef,
  cellW,
  cellH,
  gap,
  captionH,
  innerW,
  onReplace,
  onEditArt,
  onDuplicate,
  onRemove,
  onDeselect,
  onStyle,
  onSplit,
  onMove,
  onToTray,
  hint,
  hot,
  onSimilar,
  onColors,
  onAutoFill,
  onPickCopy,
  hasCopy,
  placement = 'over',
  barRef,
  name,
  pocketNumber,
  pageNumber,
}: {
  slot: DemoSlot;
  cellW: number;
  cellH: number;
  gap: number;
  captionH: number;
  innerW: number;
  onReplace?: () => void;
  /** An art pocket: back into the studio with this picture, window and turn. */
  onEditArt?: () => void;
  onDuplicate?: () => void;
  onRemove?: () => void;
  onDeselect?: () => void;
  /** This pocket's own colour: its sleeve (a card) or its backing (an art piece). */
  onStyle?: () => void;
  /** A piece of sliced art spanning several pockets: divide it into them. */
  onSplit?: () => void;
  /** Cards like this one, in the card browser. */
  onSimilar?: () => void;
  /** Cards in this one's colours, in the card browser. */
  onColors?: () => void;
  /** Arm this pocket for a move to any pocket on any page. */
  onMove?: () => void;
  /** Send this card to the binder's tray. */
  onToTray?: () => void;
  /** A one-time hint is pointing at this bar: ring it. */
  hint?: boolean;
  /** The pop-over's lit action (PocketPopover `hot`). */
  hot?: 'fill' | 'similar';
  /** Over the pocket (the original), under it, or beside it as a column (viewPrefs.pocketBar). */
  placement?: PocketBarPlacement;
  /** The bar's own view, for the host's hint to measure. */
  barRef?: Ref<View>;
  innerH?: number;
  anchorRef?: React.RefObject<View | null>;
  onAutoFill?: () => void;
  onPickCopy?: () => void;
  /** Whether this pocket already names one of the owner's copies (ticked in the label). */
  hasCopy?: boolean;
  /** The pop-over's header (MIC-045): the card's name, its pocket and page numbers. */
  name?: string | null;
  pocketNumber: number;
  pageNumber?: number;
}) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const viewport = useWindowDimensions();
  // TWO FACES, ONE SHORT BAR (owner, 2026-09-19). A card's bar had grown to eight buttons and was
  // about to gain more. The face you see holds what changes WHAT THE PAGE HOLDS (Replace, Fill
  // page, Similar); "More" turns the bar over to what you set once (Duplicate, My card, Sleeve).
  // Remove and the close stay on both faces, right of the divider, where they always were. An art
  // piece has few enough actions to need no second face.
  const [more, setMore] = useState(false);
  const twoFaces = slot.type !== 'artwork';
  // THE MENU IN THE TOP LAYER (owner, 2026-11-11, pocket menu changes 1-3): drawn above the page
  // bar, the hand and the docks, so nothing on the page can paint over it. It needs the grid's place
  // in the window, re-read while it is open (the page scrolls and the docks resize).
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const accountSheetOpen = useSyncExternalStore(subscribeLanding, anySheetOpen, noSheetOpen);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const read = () => anchorRef?.current?.measureInWindow((x, y) => setOrigin((o) => (o && Math.abs(o.x - x) < 1 && Math.abs(o.y - y) < 1 ? o : { x, y })));
    read();
    const t = setInterval(read, 250);
    return () => clearInterval(t);
  }, [anchorRef]);
  const stepX = cellW + gap;
  const stepY = cellH + gap + captionH;
  const slotLeft = slot.col * stepX;
  const slotTop = slot.row * stepY;
  const slotW = slot.colSpan * cellW + (slot.colSpan - 1) * gap;
  const centerX = slotLeft + slotW / 2;

  const slotH = slot.rowSpan * cellH + (slot.rowSpan - 1) * (gap + captionH);
  // NEVER OVER THE ACCOUNT SHEET (MIC-126, live for everyone). The menu draws in the top layer, which
  // outranks every modal on purpose; so while any AuthSheet is open (a guest's wall from Similar, a
  // Create account from a toast, the banner, the guide) it steps aside, and comes back when the sheet
  // closes. Read from the sheets' own open count, so every path that opens one is covered.
  if (accountSheetOpen) return null;
  // MIC-045 M2 (pocket-popover flag): one card beside the pocket with every action, no "More".
  // It ignores the bar's placement pref; it always sits beside the pocket, flipped or shifted to
  // stay inside the window.
  if (POCKET_POPOVER) {
    const pop = (
      <PocketPopover
        slot={slot}
        name={name}
        pocketNumber={pocketNumber}
        pageNumber={pageNumber}
        anchor={{ x: slotLeft + (origin ? origin.x : 0), y: slotTop + (origin ? origin.y : 0), w: slotW, h: slotH }}
        bounds={origin ? { w: viewport.width, h: viewport.height } : { w: innerW, h: innerH ?? viewport.height }}
        fixed={!!origin}
        hint={hint}
        hot={hot}
        popRef={barRef}
        onReplace={onReplace}
        onEditArt={onEditArt}
        onAutoFill={onAutoFill}
        onSimilar={onSimilar}
        onColors={onColors}
        onMove={onMove}
        onToTray={onToTray}
        onDuplicate={onDuplicate}
        onPickCopy={onPickCopy}
        hasCopy={hasCopy}
        onStyle={onStyle}
        onSplit={onSplit}
        onRemove={onRemove}
        onDeselect={onDeselect}
      />
    );
    return origin ? <TopLayer>{pop}</TopLayer> : pop;
  }
  // THREE PLACEMENTS (owner, 2026-11-05). Over: on the pocket's top edge, inside it when the row
  // above has no room. Below: under the pocket, so nothing of the card is covered. Beside: a
  // column down its right edge, or its left when the right edge is the page's.
  const beside = placement === 'beside';
  let left: number;
  let top: number;
  if (beside) {
    const rightOf = slotLeft + slotW + 8;
    left = rightOf + size.w <= innerW ? rightOf : Math.max(0, slotLeft - size.w - 8);
    top = slotTop;
    // A bottom-row card: the column grows UP from the card's bottom edge, so it stays inside the
    // page and never covers the page bar or the hand under it.
    if (innerH && top + size.h > innerH) top = Math.max(0, slotTop + slotH - size.h);
  } else {
    left = Math.max(0, Math.min(centerX - size.w / 2, innerW - size.w));
    if (placement === 'below') {
      top = slotTop + slotH + 8;
      // Below a bottom-row card there is no page left: it opens above the card instead.
      if (innerH && top + size.h > innerH) top = Math.max(0, slotTop - size.h - 8);
    } else {
      const aboveTop = slotTop - size.h - 8;
      top = aboveTop < 0 ? slotTop + 8 : aboveTop;
    }
  }
  const narrow = innerW < 500;
  // THE CLOSE IN THE MENU'S TOP-RIGHT CORNER, not a row of its own at the end.
  const closeX = (
    <Pressable onPress={onDeselect} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear selection" style={styles.menuClose}>
      <Text style={styles.menuCloseText}>✕</Text>
    </Pressable>
  );
  const inTop = origin;
  const bar = (
    <View
      ref={barRef}
      collapsable={false}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize((s) => (s.w === width && s.h === height ? s : { w: width, h: height }));
      }}
      // WRAPS INSIDE THE PAGE (owner, 2026-10-29, phone screenshot): on a narrow page the row of
      // actions ran off the right edge, Move and Remove with it. Capped at the page's width it
      // folds onto a second line, and `top` already moves up to make room.
      style={[
        styles.slotToolbar,
        hint && styles.slotToolbarHint,
        beside ? styles.slotToolbarBeside : null,
        { left: left + (inTop ? origin.x : 0), top: top + (inTop ? origin.y : 0), maxWidth: innerW, flexWrap: beside ? 'nowrap' : 'wrap', justifyContent: 'center', opacity: size.w ? 1 : 0 },
        // CLICKABLE IN THE TOP LAYER (owner, 2026-11-11: "whatever i click on actually ignores the menu
        // and selects the card under the menu"). The top layer's host is pointer-events: none so it
        // never blocks the app; whatever lives in it has to opt back in, or every click on the menu
        // falls through to the card beneath it (since a6444a5).
        inTop ? ({ position: 'fixed', zIndex: 10, pointerEvents: 'auto' } as unknown as object) : null,
        { paddingTop: 18 },
      ]}>
      {closeX}
      {narrow ? (
        // ON A PHONE (owner, 2026-10-29): the three verbs people reach for, then More. Everything
        // else, Remove included, sits one tap behind it, so the bar covers one row of the page
        // instead of three. Same words, same text size, tighter padding.
        more ? (
          <>
            <ToolButton compact label="‹" onPress={() => setMore(false)} accessibilityLabel="Back to the main actions" />
            {onColors ? <ToolButton compact label="Colors" onPress={onColors} /> : null}
            {onMove ? <ToolButton compact label="Move" onPress={onMove} /> : null}
            {onToTray ? <ToolButton compact label={TRAY_WORD} onPress={onToTray} accessibilityLabel={`Send this card to the ${TRAY_WORD.toLowerCase()}`} /> : null}
            <ToolButton compact label="Duplicate" onPress={onDuplicate} />
            {onPickCopy ? <ToolButton compact label={hasCopy ? 'My card ✓' : 'My card'} onPress={onPickCopy} /> : null}
            {onStyle ? <ToolButton compact label={slot.type === 'artwork' ? 'Backing' : 'Sleeve'} onPress={onStyle} /> : null}
            {onSplit ? <ToolButton compact label="Split" onPress={onSplit} /> : null}
            <View style={styles.toolDivider} />
            <ToolButton compact label="Remove" tone="danger" onPress={onRemove} />
          </>
        ) : (
          <>
            <ToolButton compact label="Replace" onPress={onReplace} />
            {onEditArt ? <ToolButton compact label="Edit" onPress={onEditArt} accessibilityLabel="Edit this picture: zoom, rotate, flip, cut" /> : null}
            {onAutoFill ? <ToolButton compact label="✨ Fill page" onPress={onAutoFill} /> : null}
            {onSimilar ? <ToolButton compact label="Similar" onPress={onSimilar} /> : null}
            <ToolButton compact label="More ⋯" onPress={() => setMore(true)} accessibilityLabel="More actions: colors, move, tray, duplicate, my card, sleeve, remove" />
          </>
        )
      ) : (
        <>
        {twoFaces && more ? (
          <ToolButton label="‹" onPress={() => setMore(false)} accessibilityLabel="Back to the main actions" />
        ) : (
          <ToolButton label="Replace" onPress={onReplace} />
        )}
        {onEditArt && !more ? <ToolButton label="Edit" onPress={onEditArt} accessibilityLabel="Edit this picture: zoom, rotate, flip, cut" /> : null}
        {!twoFaces || more ? <ToolButton label="Duplicate" onPress={onDuplicate} /> : null}
        {/* "✨ Fill page" is what this feature is called EVERYWHERE else — the sheet's title, the
            guide that tells you to look for it here, the tier limits, the sign-in perk. The button
            said "Fill", so the one place you act on it was the one place it went by another name. */}
        {onAutoFill && !more ? <ToolButton label="✨ Fill page" onPress={onAutoFill} /> : null}
        {onSimilar && !more ? <ToolButton label="Similar" onPress={onSimilar} /> : null}
        {onColors && !more ? <ToolButton label="Colors" onPress={onColors} /> : null}
        {onMove && !more ? <ToolButton label="Move" onPress={onMove} /> : null}
        {onToTray && !more ? <ToolButton label={TRAY_WORD} onPress={onToTray} accessibilityLabel={`Send this card to the ${TRAY_WORD.toLowerCase()}`} /> : null}
        {/* Whose card is in this pocket - a tick when it is one of the owner's, so the answer is
            visible without opening anything. The ✓ is state, not decoration, which is the line this
            row draws: a glyph earns its place by saying something the word does not. */}
        {onPickCopy && (!twoFaces || more) ? (
          <ToolButton label={hasCopy ? 'My card ✓' : 'My card'} onPress={onPickCopy} />
        ) : null}
        {onStyle && (!twoFaces || more) ? <ToolButton label={slot.type === 'artwork' ? 'Backing' : 'Sleeve'} onPress={onStyle} /> : null}
        {onSplit ? <ToolButton label="Split" onPress={onSplit} /> : null}
        {twoFaces && !more ? <ToolButton label="More ⋯" onPress={() => setMore(true)} accessibilityLabel="More actions: duplicate, my card, sleeve" /> : null}
        {/* Everything left of this line changes the pocket; everything right of it ends something.
            Remove sat flush against Duplicate in a row of six with 2px between them — one slip on a
            crowded toolbar and the card is gone rather than copied. */}
        <View style={styles.toolDivider} />
        <ToolButton label="Remove" tone="danger" onPress={onRemove} />
        </>
      )}
    </View>
  );
  return inTop ? <TopLayer>{bar}</TopLayer> : bar;
}

function ToolButton({
  label,
  onPress,
  tone = 'default',
  accessibilityLabel,
  compact,
}: {
  label: string;
  onPress?: () => void;
  tone?: 'default' | 'danger';
  /** Tighter padding for the phone's one-row bar; the text size is the same. */
  compact?: boolean;
  /** For the one button whose label is a glyph — "✕" announces as nothing useful. */
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [styles.toolBtn, compact && styles.toolBtnCompact, pressed && styles.dimmed]}>
      <Text style={[styles.toolBtnText, tone === 'danger' && styles.toolBtnTextDanger]}>{label}</Text>
    </Pressable>
  );
}

/**
 * A live, snapped resize handle for the selected slot. The slot's top-left stays fixed; dragging
 * the bottom-right knob previews the new footprint (snapped to whole cells) and commits on release.
 */
function ResizeOverlay({
  slot,
  cellW,
  cellH,
  gap,
  captionH,
  rows,
  cols,
  radius,
  onResizeSlot,
}: {
  slot: DemoSlot;
  cellW: number;
  cellH: number;
  gap: number;
  captionH: number;
  rows: number;
  cols: number;
  radius: number;
  onResizeSlot: (row: number, col: number, rowSpan: number, colSpan: number) => void;
}) {
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const stepX = cellW + gap;
  const stepY = cellH + gap + captionH;
  const maxCols = cols - slot.col;
  const maxRows = rows - slot.row;

  const spanFor = (translation: number, step: number, span: number, max: number) => {
    'worklet';
    const next = span + Math.round(translation / step);
    return next < 1 ? 1 : next > max ? max : next;
  };

  const sizeStyle = useAnimatedStyle(() => {
    const cs = spanFor(tx.value, stepX, slot.colSpan, maxCols);
    const rs = spanFor(ty.value, stepY, slot.rowSpan, maxRows);
    return {
      width: cs * cellW + (cs - 1) * gap,
      height: rs * cellH + (rs - 1) * (gap + captionH),
    };
  });

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .onBegin(() => {
          tx.value = 0;
          ty.value = 0;
        })
        .onUpdate((e) => {
          tx.value = e.translationX;
          ty.value = e.translationY;
        })
        .onEnd(() => {
          const cs = spanFor(tx.value, stepX, slot.colSpan, maxCols);
          const rs = spanFor(ty.value, stepY, slot.rowSpan, maxRows);
          runOnJS(onResizeSlot)(slot.row, slot.col, rs, cs);
        })
        .onFinalize(() => {
          tx.value = 0;
          ty.value = 0;
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slot.row, slot.col, slot.rowSpan, slot.colSpan, stepX, stepY, maxCols, maxRows],
  );

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.resizeOverlay,
        { left: slot.col * stepX, top: slot.row * stepY, borderRadius: radius },
        sizeStyle,
      ]}>
      <GestureDetector gesture={pan}>
        {/* The visible knob is 22px, which is under every touch-target guideline there is and sits
            in the corner where a thumb is least accurate. The TARGET is 44px of transparent View
            around it — the knob stays the size it should look, and the thing you have to hit is
            the size it should be. */}
        <View style={styles.resizeHit} testID="resize-handle">
          <View style={styles.resizeHandle} />
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

interface DraggableSlotProps {
  slot: DemoSlot;
  boxStyle: BoxStyle;
  selected: boolean;
  slotRadius: number;
  dimmed: boolean;
  cellW: number;
  cellH: number;
  gap: number;
  captionH: number;
  dragX: SharedValue<number>;
  dragY: SharedValue<number>;
  onSetDragId: (id: string | null) => void;
  onTap?: (slot: DemoSlot) => void;
  onDropSlot?: (slotId: string, toRow: number, toCol: number) => void;
  onCrossDrop?: (slotId: string, absoluteX: number, absoluteY: number) => void;
  onDragStart?: () => void;
  lift?: GridLift;
  onLift?: (slot: DemoSlot, w: number, h: number) => void;
  children: ReactNode;
}

/** The editor's top-layer ghost for a pocket drag: pointer and grab point, in window coords. */
export interface GridLift {
  on: SharedValue<number>;
  x: SharedValue<number>;
  y: SharedValue<number>;
  grabX: SharedValue<number>;
  grabY: SharedValue<number>;
}

function DraggableSlot({
  slot,
  boxStyle,
  selected,
  slotRadius,
  dimmed,
  cellW,
  cellH,
  gap,
  captionH,
  dragX,
  dragY,
  onSetDragId,
  onTap,
  onDropSlot,
  onCrossDrop,
  onDragStart,
  lift,
  onLift,
  children,
}: DraggableSlotProps) {
  const gesture = useMemo(() => {
    const stepX = cellW + gap;
    const stepY = cellH + gap + captionH;
    const pan = Gesture.Pan()
      .activeOffsetX([-8, 8])
      .activeOffsetY([-8, 8])
      .onBegin(() => {
        dragX.value = 0;
        dragY.value = 0;
      })
      .onStart((e) => {
        runOnJS(onSetDragId)(slot.id);
        if (onDragStart) runOnJS(onDragStart)();
        if (lift) {
          lift.grabX.value = e.x;
          lift.grabY.value = e.y;
          lift.x.value = e.absoluteX;
          lift.y.value = e.absoluteY;
          lift.on.value = 1;
          if (onLift) runOnJS(onLift)(slot, slot.colSpan * cellW + (slot.colSpan - 1) * gap, slot.rowSpan * cellH + (slot.rowSpan - 1) * (gap + captionH));
        }
      })
      .onUpdate((e) => {
        dragX.value = e.translationX;
        dragY.value = e.translationY;
        if (lift) {
          lift.x.value = e.absoluteX;
          lift.y.value = e.absoluteY;
        }
      })
      .onEnd((e) => {
        // In the spread, report the dragged card's CENTRE in this grid's inner-content coords
        // (start position + translation) — the editor resolves the page + cell from there, all
        // in one measured frame. Otherwise the drop stays within this grid (translation target).
        if (onCrossDrop) {
          const centerX =
            slot.col * stepX + (slot.colSpan * cellW + (slot.colSpan - 1) * gap) / 2 + e.translationX;
          const centerY =
            slot.row * stepY +
            (slot.rowSpan * cellH + (slot.rowSpan - 1) * (gap + captionH)) / 2 +
            e.translationY;
          runOnJS(onCrossDrop)(slot.id, centerX, centerY);
        } else if (onDropSlot) {
          const targetCol = Math.round((slot.col * stepX + e.translationX) / stepX);
          const targetRow = Math.round((slot.row * stepY + e.translationY) / stepY);
          runOnJS(onDropSlot)(slot.id, targetRow, targetCol);
        }
      })
      .onFinalize(() => {
        if (lift) lift.on.value = 0;
        runOnJS(onSetDragId)(null);
      });
    const tap = Gesture.Tap().onEnd(() => {
      if (onTap) runOnJS(onTap)(slot);
    });
    return Gesture.Exclusive(pan, tap);
  }, [slot, cellW, cellH, gap, captionH, dragX, dragY, onSetDragId, onTap, onDropSlot, onCrossDrop, onDragStart, lift, onLift]);

  // THE CARD SETTLES, it does not teleport. A move, a swap and a resize all used to be a frame
  // swap: the card was in one pocket, then it was in another, with nothing in between. Springing
  // the box to its new coordinates makes the one gesture this app exists for — putting a card into
  // a sleeve — read as an object arriving somewhere rather than a value changing.
  //
  // Done here, on the destination, rather than in the drag: the gesture's own state machine is the
  // riskiest code on this surface, and it does not need to know that the landing is animated.
  const left = useSharedValue(boxStyle.left);
  const top = useSharedValue(boxStyle.top);
  useEffect(() => {
    // With sleeves the move is told by the slide out of the old pocket and into the new one, so the
    // box goes straight to its pocket (MIC-017).
    left.value = SLEEVES ? boxStyle.left : withSpring(boxStyle.left, SETTLE);
    top.value = SLEEVES ? boxStyle.top : withSpring(boxStyle.top, SETTLE);
  }, [boxStyle.left, boxStyle.top, left, top]);
  const settleStyle = useAnimatedStyle(() => ({ left: left.value, top: top.value }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        style={[
          boxStyle,
          settleStyle,
          dimmed && styles.dimmed,
          selected && { ...styles.selected, borderRadius: slotRadius + 2 },
          selected && SLEEVES && styles.sleeveLifted,
        ]}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * A custom artwork panel image, with a visible fallback if the URL fails to load. When `crop`
 * is given (a sliced artwork), the image is sized to the whole grid and offset so this slot
 * shows just its sub-rectangle — so one image reads as a sliced scene across the pockets.
 */
/**
 * A hotlinked picture filling a ring: a sleeve's, or an art backing's. Under the card, clipped to
 * the ring, and STRETCHED to the pocket's shape (owner, 2026-09-15): a sleeve print is made for
 * the card's proportions, so whatever is linked is fitted to them rather than cropped.
 */
function WearImage({ uri, radius, instant }: { uri: string; radius: number; instant?: boolean }) {
  return (
    <Image
      source={{ uri }}
      style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
      contentFit="fill"
      cachePolicy="memory-disk"
      transition={instant ? 0 : 150}
      pointerEvents="none"
    />
  );
}

function ArtworkImage({
  uri,
  radius,
  small,
  instant,
  crop,
  fit = 'cover',
  transform,
}: {
  uri: string;
  radius: number;
  small: boolean;
  /** Drawn for an animation rather than arriving: see flashMode.ts. */
  instant?: boolean;
  crop?: DemoSlot['imageCrop'];
  fit?: DemoSlot['imageFit'];
  transform?: DemoSlot['imageTransform'];
}) {
  const [failed, setFailed] = useState(false);
  // A rotated/flipped slice needs pixel math (a quarter turn swaps the element's width and
  // height — percentages can't express that), so measure the slot box once. Untransformed
  // slots keep the original percentage path untouched.
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const rot = transform?.rot ?? 0;
  const flipped = Boolean(transform && (rot !== 0 || transform.flipH || transform.flipV));
  if (failed) {
    return (
      <View style={[styles.fill, styles.artworkPanel, styles.artworkFallback, { borderRadius: radius }]}>
        {!small ? <Text style={styles.artworkFallbackText}>image didn’t load</Text> : null}
      </View>
    );
  }
  // 'contain' shows the whole image at its original aspect (letterboxed) — no crop windowing.
  const contain = fit === 'contain';
  // A crop is only usable if every field is finite; a degenerate crop (w/h ≈ 0 from a bad
  // slice) would make `100 / w` size the image to hundreds of thousands of px and freeze the
  // page, so clamp the divisor to a sane minimum (max ~20× the pocket).
  const validCrop =
    !contain &&
    crop &&
    Number.isFinite(crop.w) &&
    Number.isFinite(crop.h) &&
    Number.isFinite(crop.x) &&
    Number.isFinite(crop.y);
  const cw = validCrop ? Math.max(0.05, crop!.w) : 1;
  const ch = validCrop ? Math.max(0.05, crop!.h) : 1;
  let imgStyle: object;
  let contentFit: 'cover' | 'contain' | 'fill' = contain ? 'contain' : 'cover';
  if (flipped && validCrop && box) {
    // Pixel path: the full (transformed) image spans boxW/cw × boxH/ch, offset so this slot
    // shows its window; the quarter-turn element is laid out pre-rotation and centre-rotated
    // into place. Transformed slices come from the Slice Studio with aspect-true windows, so
    // 'fill' is exact (mirrors SliceStudio's SourceImage).
    const W = box.w / cw;
    const H = box.h / ch;
    const left = -(crop!.x / cw) * box.w;
    const top = -(crop!.y / ch) * box.h;
    const quarter = rot === 90 || rot === 270;
    imgStyle = {
      position: 'absolute' as const,
      width: quarter ? H : W,
      height: quarter ? W : H,
      left: quarter ? left + (W - H) / 2 : left,
      top: quarter ? top + (H - W) / 2 : top,
      transform: [
        { rotate: `${rot}deg` },
        { scaleX: transform?.flipH ? -1 : 1 },
        { scaleY: transform?.flipV ? -1 : 1 },
      ],
    };
    contentFit = 'fill';
  } else {
    imgStyle = validCrop
      ? {
          position: 'absolute' as const,
          width: `${100 / cw}%` as DimensionValue,
          height: `${100 / ch}%` as DimensionValue,
          left: `${(-crop!.x / cw) * 100}%` as DimensionValue,
          top: `${(-crop!.y / ch) * 100}%` as DimensionValue,
        }
      : styles.fill;
  }
  return (
    <View
      style={[styles.fill, styles.artworkPanel, { borderRadius: radius }]}
      onLayout={
        flipped
          ? (e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })
          : undefined
      }>
      {flipped && !box ? null : (
        <Image
          source={{ uri }}
          style={imgStyle}
          contentFit={contentFit}
          cachePolicy="memory-disk"
          recyclingKey={uri}
          // Owner artwork carries no skeleton, so the fade-in is all it has. A copy drawn for an
          // animation skips it, exactly as the cards already did: this component simply never
          // received the flag.
          transition={instant ? 0 : 120}
          // Web: kill the browser's native image-drag ghost so a card can't be "dragged" outside
          // edit mode. Edit-mode reordering uses a gesture-handler pan, not native <img> drag, so
          // it's unaffected. No-op on native.
          draggable={false}
          onError={() => setFailed(true)}
        />
      )}
    </View>
  );
}

/**
 * A reserved art panel — a pocket a composition set aside (see artTemplates), waiting for the
 * owner's own art. Tapping it in the editor, or dragging a slice from the tray onto it, fills it.
 * Purely empty (no image / card), so it never trips the private-art gate.
 *
 * IT SAYS WHAT IT IS FOR. "Your Art Here" asks the owner to invent the picture and the brief at
 * once; a panel that says "Chase Board · Footer caption band" has already answered the second
 * half. The page supplies the theme, the slot's own role supplies the job. A hand-placed panel
 * has no role and falls back to the plain invitation, which is right — nobody needs telling what
 * they just put there.
 *
 * At a small pocket the role alone is shown: the theme is legible on the page itself, and two
 * lines of five-point text is not a label, it is a smudge.
 */
function ArtGapPlaceholder({
  radius,
  small,
  role,
  pageTitle,
  onHover,
}: {
  radius: number;
  small: boolean;
  role?: string;
  pageTitle?: string;
  /** Reported UP rather than drawn here: every pocket clips (styles.fill, styles.pocket), so a
   *  card drawn inside one is cut off at its own edges. The grid draws it outside them. */
  onHover?: (on: boolean) => void;
}) {
  const brief = small ? artSlotBrief(undefined, role) : artSlotBrief(pageTitle, role);
  return (
    <View
      style={[styles.fill, styles.artGap, { borderRadius: radius }]}
      onPointerEnter={onHover ? () => onHover(true) : undefined}
      onPointerLeave={onHover ? () => onHover(false) : undefined}>
      <Text style={[styles.artGapText, small && styles.artGapTextSmall]} numberOfLines={3}>
        {brief}
      </Text>
    </View>
  );
}

/** A small corner badge marking a card's real-world size class (jumbo / V-UNION). */
/** '' for an ordinary card — the two shapes worth calling out are the ones that do not fit a
 *  normal pocket. */
function kindLabel(kind?: DemoCard['kind']): string {
  if (kind === 'jumbo') return 'JUMBO';
  if (kind === 'vunion') return 'V-UNION';
  return '';
}

/**
 * The shape marker on its own, bottom-left, for when no card labels are switched on. With labels
 * on it is drawn INSIDE the code row instead (see CardLabels) — otherwise it and the codes would
 * both claim the bottom-left and overlap on any card that has one.
 */
function KindBadge({ kind, small, hidden }: { kind?: DemoCard['kind']; small: boolean; hidden?: boolean }) {
  if (small || hidden || !kindLabel(kind)) return null;
  return (
    <View pointerEvents="none" style={styles.badge}>
      <Text style={styles.badgeText}>{kindLabel(kind)}</Text>
    </View>
  );
}

function SlotContent({
  slot,
  radius,
  small,
  catalog,
  pageTitle,
  onArtHover,
  owned = false,
  mark,
  scanUri,
  captionFields = [],
  price,
  chipScale = 1,
  instantImages = false,
  sleeve,
  artBacking,
  dressed = false,
  ring,
  ringPad = 2,
  label,
  onLabel,
  artView,
  cut = WINDOW_CUT,
  frames = null,
  mat,
  matSlice,
  pageFit,
  once,
}: {
  /** Facts the page shows once (MIC-108 step 3). */
  once?: OnceFacts;
  /** The page's one Auto scrim (matStyle.ts pageFit), when the mat is Auto. */
  pageFit?: PageFit;
  /** The page shows its cards as their artwork (artView.ts): a stock card, or windows edge to edge. */
  artView?: ArtView;
  /** What the stock card looks like (matStyle.ts): paper, picture, ink, font, lines. */
  mat?: MatStyle;
  /** This pocket's slice of a page-wide mat picture (matStyle.ts spreadSlice), when the mat spreads. */
  matSlice?: { left: number; top: number; width: number; height: number };
  /** On a connected page, how the sheet cuts its cards (artView.ts connectedCut). */
  cut?: SheetCut;
  /** The frame table (lib/frames), so a stock card cuts the card's own frame. Null before it loads. */
  frames?: FrameTable | null;
  /** The colour of the band round a card: the page's background, or the sleeve. See ringPad. */
  ring?: string;
  /** How wide that band is: 4% of the pocket. */
  ringPad?: number;
  /** The page is fabric (a material is set), so the white card frame would read as a white border. */
  dressed?: boolean;
  /** The binder's sleeve colour for card pockets, if any (PageStyle.sleeve). */
  sleeve?: string;
  /** The binder's backing colour behind art pieces, if any (PageStyle.artBacking). */
  artBacking?: string;
  /** Chip fill + text from the live appearance (see labelColors). */
  label: { bg: string; text: string };
  /** When set, the on-card labels are links (see the grid's openLabel). */
  onLabel?: LabelPress;
  /** Draw images with no fade-in (a decorative copy — see BinderGrid.instantImages). */
  instantImages?: boolean;
  slot: DemoSlot;
  radius: number;
  small: boolean;
  catalog: Catalog | null;
  /** Emphasis scale for price / owned / finish at this pocket size (see emphasisScale). */
  chipScale?: number;
  /** Which labels are switched on. The on-card ones are drawn here; the rest go in the strip. */
  captionFields?: CaptionFieldKey[];
  /** This pocket's value, already resolved to the owned copy's finish (see priceFor). */
  price?: number;
  /** The viewer owns this card (own ≥ 1) — show the green ✓ corner badge. */
  owned?: boolean;
  /** MIC-041: the corner circle's state; wins over `owned` when set. */
  mark?: PocketState;
  /** This card's real scan (see BinderGridProps.scanUrlOf); card pockets only. */
  scanUri?: string;
  /** The page's own name, so a reserved art panel can say which page's brief it is holding. */
  pageTitle?: string;
  /** Raised when the pointer enters or leaves a reserved art panel — see ArtGapPlaceholder. */
  onArtHover?: (slot: DemoSlot | null) => void;
}) {
  if (slot.type === 'insert') {
    // Tonal negative-space filler: solid colour with a soft top inner highlight
    // so it reads as an intentional, slightly raised tile.
    return (
      <View
        style={[
          styles.fill,
          styles.insert,
          { borderRadius: radius, backgroundColor: slot.insertColor ?? Palette.hairlineStrong },
        ]}>
        <View
          style={[
            styles.insertHighlight,
            { borderTopLeftRadius: radius, borderTopRightRadius: radius },
          ]}
        />
      </View>
    );
  }

  // WHAT THE POCKET WEARS, split by kind (owner, 2026-09-15): a colour paints the ring, a picture
  // fills it (WearImage) and the ring's colour falls back to the page's.
  const sleeveImage = isImageRef(sleeve) ? sleeve : undefined;
  const sleeveColor = sleeveImage ? undefined : sleeve;
  const backingImage = isImageRef(artBacking) ? artBacking : undefined;
  const backingColor = backingImage ? undefined : artBacking;

  // A custom artwork panel — a pasted / uploaded image, sized to fill the slot (or a slice
  // of a larger image when imageCrop is set).
  if (slot.type === 'artwork' && slot.imageUrl) {
    const art = (
      <ArtworkImage
        uri={slot.imageUrl}
        radius={artBacking ? Math.max(0, radius - 2) : radius}
        small={small}
        instant={instantImages}
        crop={slot.imageCrop}
        fit={slot.imageFit}
        transform={slot.imageTransform}
      />
    );
    // THE SAME RING A CARD WEARS, so a card and the art beside it share a grid line: the backing
    // colour when the binder has one (the mount an art print sits on), else the page's own colour,
    // which reads as no ring at all.
    //
    // THE RING LIES OVER THE PICTURE, NOT ROUND A SMALLER ONE (owner, 2026-09-17). A slice is cut
    // for the whole pocket; drawn inside a box shrunk by the ring, every piece scaled down about
    // its own centre and the picture no longer met itself across the gap (a road's white line
    // stepping sideways between pockets). So the picture keeps the full pocket, and the ring is a
    // border laid on top, covering its outer edge. A PICTURED backing is the one case that still
    // shrinks the box: a picture cannot be drawn as a hollow border.
    if (backingImage) {
      return (
        <View style={[styles.fill, styles.artBacking, { borderRadius: radius, padding: ringPad }]}>
          <WearImage uri={backingImage} radius={radius} instant={instantImages} />
          <View style={[styles.fill, { borderRadius: Math.max(0, radius - ringPad), overflow: 'hidden' }]}>{art}</View>
        </View>
      );
    }
    return (
      <View style={[styles.fill, styles.artBacking, { borderRadius: radius }]}>
        {art}
        {/* Absolute, or it stacks under the picture in flow and the backing never shows. */}
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: ringPad, borderColor: backingColor ?? ring ?? 'transparent' }]} />
      </View>
    );
  }

  // An empty artwork slot is a RESERVED ART GAP (the Build-a-binder wizard leaves these): a
  // dashed placeholder inviting the owner to drop in their own art. No image, no card.
  if (slot.type === 'artwork' && !slot.cardId) {
    return (
      <ArtGapPlaceholder
        radius={radius}
        small={small}
        role={slot.artRole}
        pageTitle={pageTitle}
        onHover={onArtHover ? (on) => onArtHover(on ? slot : null) : undefined}
      />
    );
  }

  const id = slot.cardId;
  if (!id) {
    return (
      <CardPlaceholder radius={radius} />
    );
  }

  // The image comes from the id directly (no catalog needed). The catalog, when already loaded,
  // only enriches the size badge — so covers paint immediately even before it's available.
  const kind = resolveCardWith(catalog, id)?.kind;
  // Whether the on-card code row will be drawn, and so whether it — rather than the standalone
  // badge bottom-left — is the thing that shows JUMBO / V-UNION.
  const codeRowOn = captionFields.includes('set') || captionFields.includes('number');

  if (slot.type === 'artwork') {
    // Full-bleed hero art. A spanning slot (>1 cell) covers its box edge-to-edge so a
    // 2×2 reads as one big picture; a single 1×1 stays framed/contained. No card frame.
    const spanning = slot.rowSpan > 1 || slot.colSpan > 1;
    // Ringed like every other slot, in the backing colour or the page's, so it lines up with them.
    return (
      <View style={[styles.fill, { borderRadius: radius, backgroundColor: backingColor ?? ring ?? SlotBackingFallback, padding: ringPad }]}>
        {backingImage ? <WearImage uri={backingImage} radius={radius} instant={instantImages} /> : null}
        <CardImage key={id} id={id} radius={Math.max(0, radius - ringPad)} small={small} contentFit={spanning ? 'cover' : 'contain'} instant={instantImages} />
        <KindBadge kind={kind} small={small} />
        <OwnedBadge state={mark ?? (owned ? 'owned' : 'no')} small={small} scale={chipScale} />
      </View>
    );
  }

  // THE ART VIEW (artView.ts). A connected page cuts every card to its window and the cell IS the
  // window, so the picture meets its neighbours. An art-window page sets each windowed card's
  // illustration on a stock card; a full-art card has no window to cut and falls through to the
  // framed card below.
  if (artView === 'connected') {
    return (
      <ArtWindow
        cut={cut}
        renderImage={() => <CardImage key={id} id={id} radius={0} small={false} contentFit="cover" scanUri={scanUri} instant={instantImages} />}
      />
    );
  }
  const catalogCard = artView === 'window' ? resolveCatalogCardWith(catalog, id) : undefined;
  const frame = artView === 'window' ? cardFrame(catalogCard, frames) : undefined;
  if (artView === 'window' && frame && frame.kind !== 'full') {
    return (
      <View style={[styles.fill, { borderRadius: radius, padding: ringPad, backgroundColor: sleeveColor ?? ring ?? 'transparent' }]}>
        <StockCard
          card={catalogCard}
          frame={frame}
          mat={mat}
          pageFit={pageFit}
          once={once}
          slice={matSlice}
          radius={Math.max(0, radius - ringPad)}
          small={small}
          renderImage={() => <CardImage key={id} id={id} radius={0} small={false} contentFit="cover" scanUri={scanUri} instant={instantImages} />}
        />
        <OwnedBadge state={mark ?? (owned ? 'owned' : 'no')} small={small} scale={chipScale} />
      </View>
    );
  }

  // 'card' — framed like a card in a pocket, with a subtle diagonal foil sheen layered on top.
  // A SLEEVE, when the binder has one: a coloured border around the card, thicker than the frame's
  // hairline, with the frame's own edge kept inside it so the card still reads as a card.
  //
  // THE WHITE BORDER (owner, 2026-09-13). Two things drew one. The frame itself is a white card
  // (cardFrame) with 2px of padding, which on a white page reads as a sleeve's edge and on dark
  // fabric reads as a white border round every card, so on a dressed page it is transparent with
  // no padding. And the scans carry a white margin of their own, baked into the JPG, so CardImage
  // trims a little off every edge (`trim`) and clips the corners to the card's own radius.
  return (
    <View
      style={[
        styles.fill,
        styles.cardFrame,
        // ONE RING, ALWAYS: 4% of the pocket, on every page and in every material, painted the page's
        // own colour so it reads as transparent, or the sleeve colour when one is set. The hairline
        // stays as the pocket's edge; a sleeve takes it over too.
        { borderRadius: radius, padding: ringPad, backgroundColor: sleeveColor ?? ring ?? 'transparent' },
        dressed && !!ring && luminance(ring) < 0.35 && styles.cardFrameOnFabric,
        sleeveColor ? { borderColor: sleeveColor } : null,
        sleeveImage ? styles.cardFrameImage : null,
      ]}>
      {/* A pictured sleeve: the image fills the frame and the card sits on it, so the ring is a
          window onto the picture. */}
      {sleeveImage ? <WearImage uri={sleeveImage} radius={radius} instant={instantImages} /> : null}
      {/* The same colour behind the picture, so the corners the rounded clip leaves are the ring's. */}
      <View style={[styles.fill, { backgroundColor: sleeveImage ? 'transparent' : (sleeveColor ?? ring ?? SlotBackingFallback), borderRadius: Math.max(0, radius - ringPad) }]}>
        <CardImage key={id} id={id} radius={radius} small={small} contentFit="contain" scanUri={scanUri} instant={instantImages} trim />
        {/* Diagonal foil sheen: two translucent rotated bars layered as plain Views. */}
        <View pointerEvents="none" style={styles.foil}>
          <View style={[styles.foilBar, styles.foilBarA]} />
          <View style={[styles.foilBar, styles.foilBarB]} />
        </View>
        <KindBadge kind={kind} small={small} hidden={codeRowOn} />
        <OwnedBadge state={mark ?? (owned ? 'owned' : 'no')} small={small} scale={chipScale} />
        <CardLabels
          card={resolveCatalogCardWith(catalog, id)}
          kind={kind}
          fields={captionFields}
          price={price}
          small={small}
          scale={chipScale}
          label={label}
          onLabel={onLabel}
        />
      </View>
    </View>
  );
}

/** A tapped label: which field, on which card. */
type LabelPress = (key: CaptionFieldKey, card: LinkableCard) => void;

/**
 * THE LABELS DRAWN ON THE CARD ITSELF — the printing's codes along the bottom edge, the artist on
 * the row above, the price in the corner. Placement, chip-or-text and colour all come from the one
 * table in cardCaption.ts; this only lays out what that table asks for.
 *
 * pointerEvents="none" throughout, like every other in-slot overlay: in edit mode this sits inside
 * DraggableSlot's pan gesture, and a label that swallowed a drag would make the card unmovable.
 * (The finish chip is the exception and lives outside the slot for exactly that reason.)
 *
 * Everything is on a translucent dark scrim rather than a flat colour, because a card's art can be
 * any colour at all — a fill chosen to look good over a white Pikachu is unreadable over a black
 * Umbreon. The scrim is the only treatment that holds over all of them.
 */
/**
 * A chip, or the same chip as a link: the pressable wraps it so nothing about the layout changes
 * between reading and editing — only whether a tap does something.
 */
function LabelChip({
  onLabel,
  card,
  field,
  style,
  children,
}: {
  onLabel?: LabelPress;
  card: LinkableCard;
  field: CaptionFieldKey;
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  if (!onLabel) return <View style={style}>{children}</View>;
  return (
    <Pressable
      onPress={() => onLabel(field, card)}
      accessibilityRole="link"
      hitSlop={4}
      style={({ pressed }) => [style, pressed && styles.chipPressed]}>
      {children}
    </Pressable>
  );
}

function CardLabels({
  card,
  kind,
  fields,
  price,
  small,
  scale = 1,
  label,
  onLabel,
}: {
  onLabel?: LabelPress;
  card: CatalogCard | undefined;
  /** Drawn as the row's leading chip so it is not a second thing claiming the bottom-left. */
  kind?: DemoCard['kind'];
  fields: CaptionFieldKey[];
  price?: number;
  small: boolean;
  /** Emphasis scale for the price chip (see emphasisScale). 1 at a reference-width pocket. */
  scale?: number;
  /** Chip fill + text, derived from the live appearance (see labelColors). */
  label: { bg: string; text: string };
}) {
  // Nothing legible fits on a filmstrip or a discover tile, and a label nobody can read is just
  // dirt on the art.
  if (small || !card || fields.length === 0) return null;
  const on = new Set(fields);
  const valueOf = (key: CaptionFieldKey): string => {
    const field = CAPTION_FIELDS.find((f) => f.key === key);
    if (!field || !on.has(key)) return '';
    return field.get(card, { price }).trim();
  };
  const spotFields = (spot: string) =>
    CAPTION_FIELDS.filter((f) => f.spot === spot && on.has(f.key));

  const bottom = spotFields('bottomRow')
    .map((f) => ({ key: f.key, value: valueOf(f.key) }))
    .filter((x) => x.value.length > 0);
  const artist = valueOf('artist');
  const setName = valueOf('set');
  const corner = spotFields('bottomRight')
    .map((f) => ({ value: valueOf(f.key), tone: f.tone }))
    .filter((x) => x.value.length > 0);

  if (bottom.length === 0 && !artist && !setName && corner.length === 0) return null;

  /**
   * The rows STACK FROM THE BOTTOM EDGE UPWARDS, and only the ones with something in them take a
   * place. Fixed offsets per row would leave a label hovering over the gap where a row nobody
   * switched on would have been — turning a label off would move a different label. Bottom-up
   * because the bottom edge is the anchor: the codes stay put however many rows sit above them.
   */
  // A reference chip is one 9px line plus a pixel of padding each side, so a 15px step leaves the
  // two pixels of air that separate the rows without wasting any on top of that.
  const ROW_STEP = 15;
  const AIR = 2;
  const REF_ROW_H = 13;
  const priceBox = chipBox(scale, PRICE_FACTOR);
  const stack: string[] = [];
  // The price is no longer on this row, so it no longer claims a place in the stack either.
  if (bottom.length > 0) stack.push('codes');
  if (setName) stack.push('set');
  if (artist) stack.push('artist');
  // THE PRICE NO LONGER LIVES ON THIS ROW, so the rows are a uniform step again. It used to share
  // the codes row, which made that row as tall as the price and pushed the set and illustrator up
  // the card — a bigger number quietly re-laid-out three labels that had nothing to do with it.
  // It is now its own column in the corner (see below), and the reference rows stack as they did
  // before any of this. Overlap between the two is accepted: the price wins the corner.
  const bottomOf = (row: string) => {
    const i = stack.indexOf(row);
    return i <= 0 ? CHIP_INSET : CHIP_INSET + REF_ROW_H + AIR + (i - 1) * ROW_STEP;
  };
  // The label stack's total height: each row plus the air between them. The price matches it.
  const stackHeight = Math.max(
    priceBox.height,
    stack.length * REF_ROW_H + Math.max(0, stack.length - 1) * AIR,
  );

  return (
    <View pointerEvents={onLabel ? 'box-none' : 'none'} style={StyleSheet.absoluteFill}>
      {artist ? (
        <View pointerEvents="box-none" style={[styles.overlayRow, { bottom: bottomOf('artist') }]}>
          {/* On its own pill rather than bare text with a shadow: a scrim is the only thing that
              stays readable over art that might be white, black or gold. */}
          <LabelChip onLabel={onLabel} card={card} field="artist" style={[styles.onCardChip, styles.wordyChip, { backgroundColor: label.bg }]}>
            <Text numberOfLines={1} style={[styles.badgeText, { color: label.text }]}>
              {artist}
            </Text>
          </LabelChip>
        </View>
      ) : null}
      {/* THE SET GETS A WHOLE LINE. Its name is the only label with no bound on its length, and
          every attempt to squeeze it in beside something else either clipped it to an empty pill
          or crowded the illustrator. A set is called Vivid Voltage, so it says Vivid Voltage. */}
      {setName ? (
        <View pointerEvents="box-none" style={[styles.overlayRow, { bottom: bottomOf('set') }]}>
          <LabelChip onLabel={onLabel} card={card} field="set" style={[styles.onCardChip, styles.wordyChip, { backgroundColor: label.bg }]}>
            <Text numberOfLines={1} style={[styles.badgeText, { color: label.text }]}>
              {setName}
            </Text>
          </LabelChip>
        </View>
      ) : null}
      {/* ONE ROW, TWO ENDS. Centring the codes and pinning the price to the corner put both on the
          same line with nothing arbitrating between them, and on a real pocket they overlapped —
          a Sword & Shield card needs about 217px of labels in about 120px of card. Codes left,
          price right, laid out rather than absolutely placed, so flexbox keeps them apart instead
          of arithmetic hoping they will be. The kind badge joins the codes as a leading chip when
          the row is up, so it is not a third thing quietly occupying the same corner. */}
      {bottom.length > 0 ? (
        <View pointerEvents="box-none" style={[styles.bottomRow, { bottom: bottomOf('codes') }]}>
          <View pointerEvents="box-none" style={styles.bottomCodes}>
            {/* kindLabel, not kind: `kind` is 'normal' on most cards, and a truthy value with no
                label to show renders as an empty pill sitting on the art. */}
            {kindLabel(kind) && bottom.length > 0 ? (
              <View style={[styles.onCardChip, { backgroundColor: label.bg }]}>
                <Text numberOfLines={1} style={[styles.badgeText, { color: label.text }]}>
                  {kindLabel(kind)}
                </Text>
              </View>
            ) : null}
            {/* Everything left on this row is fixed-width and short — a four-letter series code, a
                three-digit number — so nothing here needs to shrink. The one label whose length
                nobody controls moved up to the artist's row, which has the width for it. */}
            {bottom.map((b) => (
              <LabelChip
                key={b.key}
                onLabel={onLabel}
                card={card}
                field={b.key}
                style={[styles.onCardChip, b.key === 'number' && styles.numberChip, { backgroundColor: label.bg }]}>
                <Text numberOfLines={1} style={[styles.badgeText, { color: label.text }]}>
                  {b.value}
                </Text>
              </LabelChip>
            ))}
          </View>
          {/* The price is FILLED, not tinted. It is the one label people are looking for, and at
              this size a coloured word on a dark pill is just a slightly different grey — the
              chip has to carry the colour for it to read as the thing worth finding. */}
        </View>
      ) : null}
      {/* THE PRICE, IN ITS OWN COLUMN. Pinned to the bottom-right corner rather than sharing the
          codes row, so its height is its own business and the reference labels stack at their
          own size whatever the number says. Semi-transparent, like every other chip on the card:
          filled accent hid whatever art was under it, and the price is worth reading, not worth
          covering a card for. */}
      {corner.length > 0 ? (
        <View pointerEvents="box-none" style={[styles.priceColumn, { bottom: CHIP_INSET, right: CHIP_INSET }]}>
          {corner.map((c) => (
            <LabelChip
              key={c.value}
              onLabel={onLabel}
              card={card}
              field="price"
              style={[
                styles.onCardChip,
                {
                  paddingHorizontal: priceBox.padH,
                  backgroundColor: label.bg,
                  // AS TALL AS THE LABEL STACK OPPOSITE IT, so the two bottom corners share a
                  // baseline AND a top edge instead of the price floating short of the rows beside
                  // it. Height is set rather than padded to it: the number's own line box is
                  // smaller, and centring it inside the measured height is what keeps the two
                  // sides square whatever the pocket size or however many rows are switched on.
                  height: stackHeight,
                  justifyContent: 'center',
                },
              ]}>
              <Text
                numberOfLines={1}
                style={[
                  styles.badgeText,
                  { fontSize: priceBox.fontSize, lineHeight: priceBox.lineHeight, color: label.text },
                ]}>
                {c.value}
              </Text>
            </LabelChip>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const NO_IDS: ReadonlySet<string> = new Set();
const BADGE_GLYPH: Record<PocketState, string> = { no: '', want: '♥', owned: '✓', trade: '⇄' };

/** A green ✓ corner badge marking a card the viewer owns (own ≥ 1) — top-left, matching the
 *  browse grid's owned marker. Off unless `owned`; shrinks on small (neighbour) tiles. */
function OwnedBadge({ state, small, scale = 1 }: { state: PocketState; small: boolean; scale?: number }) {
  if (state === 'no') return null;
  // THE SAME HEIGHT AS THE FINISH CHIP OPPOSITE IT. Both sit at the top of the pocket and the eye
  // pairs them, so the owned mark takes the finish chip's box rather than a size of its own — it
  // was noticeably the taller of the two. Neighbour tiles keep the old small mark: a filmstrip is
  // not something anyone reads.
  const box = chipBox(scale);
  const size = small ? 13 : box.height;
  const type = small ? { fontSize: 8, lineHeight: 10 } : { fontSize: box.fontSize, lineHeight: box.lineHeight };
  return (
    <View
      pointerEvents="none"
      testID={`pocket-mark-${state}`}
      style={[styles.ownedBadge, state === 'want' && styles.wantBadge, state === 'trade' && styles.tradeBadge, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[styles.ownedBadgeText, type]}>{BADGE_GLYPH[state]}</Text>
    </View>
  );
}

/**
 * The metadata caption strip beneath a card: the enabled fields (in canonical order) joined by
 * " * ", read straight from the catalog's `CatalogCard`. Rendered on a subtle scrim pill — like
 * the size badge — so it stays legible over any page background. Renders nothing until the
 * catalog resolves the card or when no enabled field has a value.
 */
function SlotCaption({
  cardId,
  catalog,
  fields,
  price,
  left,
  top,
  width,
  height,
  small,
  onLabel,
}: {
  cardId: string;
  catalog: Catalog | null;
  fields: CaptionFieldKey[];
  price?: number;
  left: number;
  top: number;
  width: number;
  height: number;
  small: boolean;
  onLabel?: LabelPress;
}) {
  const card = resolveCatalogCardWith(catalog, cardId);
  const text = card ? formatCaption(card, fields, { price }) : '';
  if (!text || !card) return null;
  // Reading: each fact in the strip is its own link, joined the way formatCaption joins them.
  const on = new Set(fields);
  const parts = onLabel
    ? CAPTION_FIELDS.filter((f) => !f.chipOnly && on.has(f.key))
        .map((f) => ({ key: f.key, value: f.get(card, { price }).trim() }))
        .filter((x) => x.value.length > 0)
    : null;
  return (
    <View pointerEvents={onLabel ? 'box-none' : 'none'} style={[styles.caption, { left, top, width, height }]}>
      <View style={styles.captionPill}>
        <Text numberOfLines={2} style={[styles.captionText, small && styles.captionTextSmall]}>
          {parts
            ? parts.map((x, i) => (
                <Text key={x.key}>
                  {i > 0 ? ' * ' : ''}
                  <Text onPress={() => onLabel?.(x.key, card)} accessibilityRole="link" style={styles.captionLink}>
                    {x.value}
                  </Text>
                </Text>
              ))
            : text}
        </Text>
      </View>
    </View>
  );
}

/** The attribution strip beneath a custom artwork panel — mirrors SlotCaption's styling. Shows
 *  the illustrator when the slot's stored attribution carries one ("art · suyari · The Art of
 *  Pokémon"); otherwise derives what the source URL reveals. */
function ArtCaption({
  url,
  attribution,
  left,
  top,
  width,
  height,
  small,
}: {
  url: string;
  attribution?: ArtAttribution;
  left: number;
  top: number;
  width: number;
  height: number;
  small: boolean;
}) {
  // The box IS the pocket; the pill sits at its bottom centre, over the picture, the way the
  // on-card chips sit over a card. Over rather than under, so the credit costs no pocket height
  // and shows whether or not any strip field is on.
  return (
    <View pointerEvents="none" style={[styles.caption, styles.artCredit, { left, top, width, height }]}>
      <View style={styles.captionPill}>
        <Text numberOfLines={2} style={[styles.captionText, small && styles.captionTextSmall]}>
          {attributionLabel(deriveAttribution(url, attribution))}
        </Text>
      </View>
    </View>
  );
}

/**
 * A card image resolved from its id — no catalog required. Uses the 245px tier for small grids
 * and 640px for the larger binder-page view, falling back to the full jpg if a webp tier 404s.
 * A shimmering skeleton shows until the image loads, so a pocket never reads as blank/broken.
 */
/** Which thumbnail a pocket asks for and whether it loads first (see BinderGrid's pocketImages). */
const PocketImages = createContext<{ tier: 245 | 640; eager: boolean }>({ tier: 640, eager: false });

function CardImage({
  id,
  radius,
  small,
  contentFit,
  scanUri,
  instant,
  trim = false,
}: {
  /** Skip the fade-in: this is a copy drawn for an animation, not a picture arriving. */
  instant?: boolean;
  /**
   * Cut the scan's own white margin off. The catalogue's JPGs carry a couple of percent of white
   * around the card and square corners, and a JPG cannot be transparent, so the pocket clips them
   * instead: the picture is drawn 4.4% larger than its box and the box has the card's own corner
   * radius. Only for a framed card; art panels and covers show their whole picture.
   */
  trim?: boolean;
  id: string;
  radius: number;
  small: boolean;
  contentFit: 'cover' | 'contain';
  /** The owner's real scan of this card. Tried FIRST; an error (upload pending, object gone)
   *  falls into the normal tier march. See BinderGridProps.scanUrlOf. */
  scanUri?: string;
}) {
  // Kick off image-manifest hydration; the return re-renders us when it lands.
  const manifestReady = useImageManifest();
  const [stage, setStage] = useState<'scan' | 'tier' | 'full' | 'failed'>(scanUri ? 'scan' : 'tier');
  const [loaded, setLoaded] = useState(false);
  const [attempts, setAttempts] = useState(0);
  /**
   * THE CORNERS. A scan's corners are white triangles outside the card's own rounded corner, and
   * the pocket's radius is a fixed 8px, which at a 200px pocket is smaller than the card's corner,
   * so a triangle of white peeked out at every corner (owner, 2026-09-13). A trimmed card clips at
   * the card's own proportion instead: a real card's corner is about 4% of its width, and 5.2%
   * covers the scan's margin on top of that. Measured from the box, so it scales with the pocket.
   */
  const [boxW, setBoxW] = useState(0);
  const clipRadius = trim ? Math.max(radius, boxW * 0.052) : radius;
  const pocket = useContext(PocketImages);
  // A picture across several pockets (cover fit) is wider than one pocket: it keeps the larger file.
  const tier: 245 | 640 = small ? 245 : contentFit === 'cover' ? 640 : pocket.tier;
  // THE fix for blank slots on a cold refresh: cardThumbUrl reads the image manifest, which is
  // mutable MODULE state the React Compiler can't track. A plain `const uri = cardThumbUrl(...)`
  // gets memoised on [id, tier, stage] and returns the first '' forever — the slot only fills in
  // when a REMOUNT (paging the binder) recomputes it, which is exactly the "blank until I scroll"
  // symptom. Recompute via a useMemo whose deps include the reactive manifest signal (and the poll
  // counter below), so the '' → real-URL swap happens in place the instant the manifest lands.
  const uri = useMemo(
    () =>
      stage === 'scan'
        ? (scanUri ?? '')
        : stage === 'full'
          ? cardThumbUrl(id, 'full')
          : cardThumbUrl(id, tier),
    // manifestReady + attempts are DELIBERATE extra deps: the callback doesn't reference them, but
    // cardThumbUrl's result changes with the (untrackable) module-level manifest, so we recompute
    // whenever the manifest flips or the poll ticks. Not unnecessary — the fix depends on them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id, tier, stage, manifestReady, attempts, scanUri],
  );

  // A COPY DRAWN FOR AN ANIMATION HAS NO NEWS TO GIVE. It duplicates a pocket already on screen,
  // so a skeleton on it would announce a load that has, by definition, already happened. Delaying
  // the skeleton for ordinary pockets as well was tried and made no visible difference, so the
  // rule stops here rather than growing a timer nobody can see the effect of.
  const quiet = Boolean(instant);

  // cardThumbUrl resolves to '' until the content-hashed image manifest lands. On a COLD load the
  // manifest's own re-render can't be relied on (a module-state read the React Compiler memoises,
  // so `manifestReady` stayed stale and cards sat blank until an unrelated re-render — paging the
  // binder). So actively re-attempt on a short interval until the id resolves to a URL, then stop.
  // Bounded (~6s) so a wholly unmirrored card (never in the manifest) settles on the placeholder
  // rather than polling forever.
  const MAX_ATTEMPTS = 24;
  /* eslint-disable react-hooks/set-state-in-effect -- deliberate poll until the manifest resolves */
  useEffect(() => {
    if (uri || stage === 'failed' || attempts >= MAX_ATTEMPTS) return;
    const t = setTimeout(() => setAttempts((a) => a + 1), 250);
    return () => clearTimeout(t);
  }, [uri, stage, attempts]);
  // Recycled pocket, or the Scans pill flipping: a new card id (or the scan appearing /
  // disappearing without a remount — CardImage is keyed by id) starts fresh.
  useEffect(() => {
    setStage(scanUri ? 'scan' : 'tier');
    setLoaded(false);
    setAttempts(0);
  }, [id, scanUri]);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (stage === 'failed') {
    return <CardPlaceholder radius={radius} />;
  }

  // Empty URL = manifest not resolved yet. Skeleton while we're still polling; once the retry
  // budget is spent, a wholly unmirrored card settles on the placeholder (an empty <img> source
  // may never fire onError, which would leave the skeleton pulsing forever).
  if (!uri) {
    if (attempts >= MAX_ATTEMPTS) return <CardPlaceholder radius={radius} />;
    return (
      <View style={styles.fill}>{quiet ? null : <Skeleton radius={radius} />}</View>
    );
  }

  return (
    <View
      onLayout={trim ? (e) => setBoxW(e.nativeEvent.layout.width) : undefined}
      style={[styles.fill, trim && { borderRadius: clipRadius, overflow: 'hidden' }]}>
      <Image
        // Keyed by the resolved URI: when the image manifest lands mid-load the uri SWAPS
        // (flat convention path → hashed/CDN). Without a remount, the aborted first request's
        // stale onError fires into the new render and marches tier→full→failed while the good
        // response lands in a dead component — cards stuck on "?" until reload. A fresh
        // instance per uri means stale callbacks die with the old one.
        key={uri}
        source={{ uri }}
        style={trim ? styles.trimmed : styles.fill}
        contentFit={contentFit}
        cachePolicy="memory-disk"
        recyclingKey={`${id}-${stage}`}
        // The page on screen asks first and never waits for a scroll; the rest stay lazy.
        priority={pocket.eager ? 'high' : 'normal'}
        loading={pocket.eager ? 'eager' : undefined}
        // A DECORATIVE COPY DOES NOT FADE IN. The page-turn overlay mounts fresh copies of pages
        // that are already on screen, and a 150ms fade on each one is exactly the "page visibly
        // refreshing" flash a turn was reported to have. The image is in the memory cache by then,
        // so there is nothing to cover — the transition was animating a swap that had happened.
        transition={instant ? 0 : 150}
        // Web: disable native <img> dragging so cards can't be dragged outside edit mode (edit
        // mode moves them via a gesture pan, not native drag). No-op on native.
        draggable={false}
        onLoad={() => setLoaded(true)}
        onError={() => setStage((s) => (s === 'scan' ? 'tier' : s === 'tier' ? 'full' : 'failed'))}
      />
      {!loaded && !quiet ? <Skeleton radius={radius} /> : null}
    </View>
  );
}

/** A soft pulsing placeholder shown over a slot while its image loads. */
function Skeleton({ radius }: { radius: number }) {
  const opacity = useSharedValue(0.45);
  useEffect(() => {
    opacity.value = withRepeat(withTiming(0.85, { duration: 750 }), -1, true);
  }, [opacity]);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.skeleton, { borderRadius: radius }, animated]}
    />
  );
}

/**
 * WHAT THE PAGE IS MADE OF, drawn under the pockets. Modelled on a zip-around collector's binder
 * lying open: a sheet of dark fabric, each pocket welded to it with a dotted seam (drawn with the
 * pockets, see stitchRing), and around the sheet a cover band of heavier fabric with the zip's
 * coil running along the three edges that are not the spine.
 *
 *   - FABRIC: a vignette, light from the top-left, shade toward the bottom-right, so a flat colour
 *     reads as cloth with a little body. Two gradients.
 *   - HEM (stitched): one dotted run just inside the page edge, where the sheet is bound.
 *   - COVER BAND (zip): a ring of darker fabric the width of the material's frame, with a fine
 *     edge line where it meets the sheet, and the coil down its middle on the top, bottom and outer
 *     edges. The coil is a dark tape with a row of interlocking teeth: small blocks, alternately
 *     raised and lowered, each with a lighter top edge so they catch the light the way metal does.
 *     A coloured pull sits at the bottom outer corner, where a zip parks when the binder is open.
 *
 * Which edge is the outer one comes from the page's side of the spine (outerEdge). No outer edge
 * means no coil at all: a page drawn alone, with no spread to belong to.
 *
 * pointerEvents="none" throughout: none of this is a control, and the pockets above it must keep
 * every tap. Absolute, inside the page's box, so it never changes the layout of anything.
 */
function PageDressing({
  stitch,
  style,
  zip: zipDetail,
  mat,
  ink,
  radius,
  band,
  outerEdge,
  rows,
  cols,
}: {
  /** The page's stitching, for the hem: one thread, two, or none. */
  stitch: 'stitch' | 'double' | null;
  /** The binder's style, for the named binder's zip colours. */
  style?: PageStyle;
  /** The binder's zip, when it has one: pull colour and track shape. */
  zip?: { pull?: string; track?: 'straight' | 'wavy' };
  mat: string;
  /** The thread the hem is sewn with, as chosen (threadInk). */
  ink: string;
  radius: number;
  /** The page's padding: how wide the cover band is. */
  band: number;
  outerEdge?: 'left' | 'right';
  /** The grid, for which hems are sealed (seamLines). */
  rows: number;
  cols: number;
}) {
  const dark = luminance(mat) < 0.35;
  const zip = !!zipDetail && !!outerEdge;
  // Straight, always: the wavy track went with the zip's other settings (owner, 2026-09-15).
  const wavy = false;
  // THE ZIP IS THE CLOTH'S (owner, 2026-09-15): tape, teeth, slider and pull cut from the page's colour.
  const zc = binderZip(style, mat);
  const pull = zc.pull;
  const [size, setSize] = useState({ w: 0, h: 0 });
  // A THUMBNAIL'S BAND IS HALF THE WIDTH (6px against 14), so the coil is drawn at half scale:
  // narrower tape, tighter teeth, a smaller pull. Same drawing, same places.
  const tiny = band < 10;
  // The coil's centreline sits in the middle of the band; the tape is TAPE wide around it.
  const TAPE = tiny ? 4 : 8;
  // Teeth sit 3px apart along the coil, in two rows that meet at the tape's centreline: the row
  // toward the outside of the binder and the row toward the pockets, staggered by half a pitch.
  const PITCH = tiny ? 2 : 3;
  const stagger = tiny ? 1 : 2;
  const c = band / 2;
  const runW = Math.max(0, size.w - c * 2);
  const runH = Math.max(0, size.h - c * 2);
  const teethAcross = Math.floor(runW / PITCH);
  const teethDown = Math.floor(runH / PITCH);
  const onOuter = outerEdge === 'right' ? { right: c - TAPE / 2 } : { left: c - TAPE / 2 };
  // A wavy track wanders: the whole coil drifts across the tape on a slow sine, the way a coiled
  // zip does when its tape is sewn on a curve, on top of the tooth-by-tooth stagger.
  const drift = (i: number) => (wavy ? Math.round(Math.sin(i / 5) * 2) : 0);
  const tooth = (i: number, vertical: boolean) => (
    <View
      key={i}
      style={[
        vertical ? styles.toothAcross : styles.toothAlong,
        { backgroundColor: zc.tooth },
        vertical ? { borderLeftColor: zc.lit } : { borderTopColor: zc.lit },
        tiny ? (vertical ? styles.toothAcrossTiny : styles.toothAlongTiny) : null,
        vertical
          ? { marginBottom: Math.max(0, PITCH - (tiny ? 1 : 2)), marginLeft: (i % 2 === 0 ? -stagger : stagger) + drift(i) }
          : { marginRight: Math.max(0, PITCH - (tiny ? 1 : 2)), marginTop: (i % 2 === 0 ? -stagger : stagger) + drift(i) },
      ]}
    />
  );
  return (
    <>
    <View
      pointerEvents="none"
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
      <LinearGradient
        colors={['rgba(255,255,255,0.09)', 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.6, y: 0.8 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['rgba(0,0,0,0)', dark ? 'rgba(0,0,0,0.26)' : 'rgba(0,0,0,0.035)']}
        start={{ x: 0.4, y: 0.2 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* THE CLOTH (owner, 2026-09-15): a fine weave over the vignette, so the sheet reads as
          nylon rather than paint. Skipped in a thumbnail, where it would be a moiré. */}
      {!tiny && size.w > 0 ? <Weave w={size.w} h={size.h} dark={dark} /> : null}
      {/* THE HEMS: the page's stitching along its own edges, where the sheet is welded to its
          backing. Top, bottom and outer hems sit out at the band's centre, and step aside for a
          zip's coil. THE SPINE-SIDE SEAM (owner, 2026-09-15) hugs the inside card column instead,
          as the reference shows it, and is drawn zip or no zip: the coil never runs along the
          spine edge. Which hems exist is seamLines' call. */}
      {stitch && size.w > 0
        ? (() => {
            const lines = seamLines(rows, cols, outerEdge);
            const spineEdge = (outerEdge ?? 'right') === 'left' ? 'right' : 'left';
            const runW = size.w - c * 2;
            const runH = size.h - c * 2;
            const hems = [];
            if (!zip) {
              if (lines.h.includes(0)) hems.push(<Seam key="hem-top" at={c} from={c} length={runW} double={stitch === 'double'} ink={ink} dark={dark} tiny={tiny} />);
              if (lines.h.includes(rows)) hems.push(<Seam key="hem-bottom" at={size.h - c} from={c} length={runW} double={stitch === 'double'} ink={ink} dark={dark} tiny={tiny} />);
              if (spineEdge !== 'left' && lines.v.includes(0)) hems.push(<Seam key="hem-left" vertical at={c} from={c} length={runH} double={stitch === 'double'} ink={ink} dark={dark} tiny={tiny} />);
              if (spineEdge !== 'right' && lines.v.includes(cols)) hems.push(<Seam key="hem-right" vertical at={size.w - c} from={c} length={runH} double={stitch === 'double'} ink={ink} dark={dark} tiny={tiny} />);
            }
            // A thread's width outside the pockets, the full height of the pocket column.
            const hug = band - (tiny ? 2 : 3);
            if (lines.v.includes(spineEdge === 'left' ? 0 : cols)) {
              hems.push(
                <Seam key="hem-spine" vertical at={spineEdge === 'left' ? hug : size.w - hug} from={band} length={size.h - band * 2} double={stitch === 'double'} ink={ink} dark={dark} tiny={tiny} />,
              );
            }
            return hems;
          })()
        : null}
      {zip ? (
        <>
          {/* The cover band: a ring of heavier, darker fabric, and the fine edge where it meets the sheet. */}
          <View style={[StyleSheet.absoluteFill, { borderWidth: band - 2, borderColor: dark ? 'rgba(0,0,0,0.42)' : 'rgba(0,0,0,0.08)', borderRadius: radius }]} />
          <View style={[StyleSheet.absoluteFill, { borderWidth: band - 2, borderColor: 'transparent', borderRadius: radius }]}>
            <View style={[StyleSheet.absoluteFill, { margin: -1, borderWidth: 1, borderColor: dark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.07)', borderRadius: 4 }]} />
          </View>
          {/* The coil, top and bottom: tape, then teeth laid along it. */}
          {[c - TAPE / 2, size.h - c - TAPE / 2].map((top, k) => (
            <View key={`h${k}`} style={[styles.tape, { backgroundColor: zc.tape, top, left: c - TAPE / 2, right: c - TAPE / 2, height: TAPE, flexDirection: 'row', paddingLeft: 4 }]}>
              {Array.from({ length: teethAcross }).map((_, i) => tooth(i, false))}
            </View>
          ))}
          {/* The coil down the outer edge. */}
          <View style={[styles.tape, { backgroundColor: zc.tape, top: c - TAPE / 2, bottom: c - TAPE / 2, width: TAPE, paddingTop: 4, alignItems: 'center' }, onOuter]}>
            {Array.from({ length: teethDown }).map((_, i) => tooth(i, true))}
          </View>
        </>
      ) : null}
    </View>
    {/* THE PULL HANGS OFF THE BINDER (owner, 2026-09-14): the slider parks at the bottom outer
        corner where the coil ends, and the tab dangles past the page's edge the way a real one
        does, so it is drawn outside the clipped band. */}
    {zip ? (
      <View
        pointerEvents="none"
        style={[
          styles.pullSlider,
          { backgroundColor: zc.slider, borderColor: zc.sliderEdge, bottom: c - 5 },
          outerEdge === 'right' ? { right: c - 5 } : { left: c - 5 },
          tiny ? { transform: [{ scale: 0.5 }] } : null,
        ]}>
        <View
          style={[
            styles.pull,
            { backgroundColor: pull, borderColor: 'rgba(0,0,0,0.35)' },
            { transform: [{ rotate: outerEdge === 'right' ? '-34deg' : '34deg' }] },
            outerEdge === 'right' ? { right: -9 } : { left: -9 },
          ]}>
          <View style={styles.pullHole} />
        </View>
      </View>
    ) : null}
    </>
  );
}

/**
 * ONE SEAM: a welded line with its stitches, drawn as one or two gradients rather than a view per
 * stitch (a 3x3 page has some 700 stitches; a filmstrip of pages, thousands). `at` is the seam's
 * centreline across the run, `from` where the run starts along it, in the parent's coordinates.
 * The weld itself is a faint band under the stitches, a little lighter on dark cloth and a little
 * darker on pale, the way a heat-sealed edge stands proud of the sheet.
 */
function Seam({
  vertical = false,
  at,
  from,
  length,
  double,
  ink,
  dark,
  tiny,
}: {
  vertical?: boolean;
  at: number;
  from: number;
  length: number;
  double: boolean;
  ink: string;
  dark: boolean;
  tiny: boolean;
}) {
  const g = tiny ? STITCH_TINY : STITCH;
  const stops = useMemo(() => stitchStops(length, ink, g), [length, ink, g]);
  // Single: one run down the centre. Double: one either side of the weld, a thread's width apart.
  const offsets = double ? [-(g.thick + 1), 1] : [-g.thick / 2];
  const weldW = double ? g.thick * 2 + 2 + 4 : g.thick + 4;
  // The weld band is a whisper (owner, 2026-09-15: "way too prominent"): the stitches alone say seam.
  const weld = dark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.015)';
  const across = (o: number, size: number) => (vertical ? { left: at + o, top: from, width: size, height: length } : { top: at + o, left: from, height: size, width: length });
  return (
    <>
      <View pointerEvents="none" style={[styles.seamPiece, across(-weldW / 2, weldW), { backgroundColor: weld, borderRadius: weldW / 2 }]} />
      {offsets.map((o) => (
        <LinearGradient
          key={o}
          pointerEvents="none"
          colors={stops.colors}
          locations={stops.locations}
          start={{ x: 0, y: 0 }}
          end={vertical ? { x: 0, y: 1 } : { x: 1, y: 0 }}
          style={[styles.seamPiece, across(o, g.thick), { borderRadius: g.thick / 2 }]}
        />
      ))}
    </>
  );
}

/** The cloth's weave over a whole box: hairlines both ways, from weaveStops. The spine wears it too. */
export function Weave({ w, h, dark }: { w: number; h: number; dark: boolean }) {
  const across = useMemo(() => weaveStops(w, dark), [w, dark]);
  const down = useMemo(() => weaveStops(h, dark), [h, dark]);
  return (
    <>
      <LinearGradient pointerEvents="none" colors={across.colors} locations={across.locations} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      <LinearGradient pointerEvents="none" colors={down.colors} locations={down.locations} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
    </>
  );
}

const styles = StyleSheet.create({
  /** The page's shared facts line (MIC-108): 13px, centred under the pockets. */
  page: {
    ...Shadows.page,
  },
  seamPiece: { position: 'absolute' },
  pocket: {
    borderWidth: 1,
    borderColor: BinderSurface.pocketBorder,
    backgroundColor: BinderSurface.pocketFill,
    overflow: 'hidden',
  },
  pocketInnerShadow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '22%',
    backgroundColor: BinderSurface.pocketInnerShadow,
  },
  addCell: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Palette.grayBorder50,
    alignItems: 'center',
    justifyContent: 'center',
    // A pocket you can click should say so before you click it. Web-only value, ignored on native
    // where there is no cursor to change.
    cursor: 'pointer',
  },
  /**
   * THE ONE BEING FILLED. Solid rather than dashed, in the selection colour, on a tinted ground —
   * three changes at once on purpose: a dashed border going one shade darker is a hover state, and
   * this has to read across the page from a panel on either side of it.
   */
  addCellActive: {
    borderStyle: 'solid',
    borderWidth: 2.5,
    borderColor: BinderSurface.selection,
    backgroundColor: Palette.panel,
  },
  /** Hover firms the dashes up; press fills them in. Both stop short of looking like a card. */
  addCellHovered: { borderColor: Palette.grayBorder70, backgroundColor: Palette.panelAlt },
  addCellPressed: { borderColor: BinderSurface.selection, backgroundColor: Palette.panel },
  addPlus: {
    fontSize: FontSize.title,
    color: Palette.grayBorder70,
  },
  addPlusLit: { color: BinderSurface.selection },
  // MIC-017 sleeves
  sleeve: { position: 'absolute', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', zIndex: 3 },
  sleeveLip: { position: 'absolute', top: 0, bottom: 0, width: '7%', backgroundColor: 'rgba(255,255,255,0.45)' },
  sleeveLipLeft: { left: 0, borderRightWidth: 1, borderRightColor: 'rgba(0,0,0,0.07)' },
  sleeveLipRight: { right: 0, borderLeftWidth: 1, borderLeftColor: 'rgba(0,0,0,0.07)' },
  sleeveLifted: { transform: [{ scale: 1.04 }], zIndex: 6, boxShadow: '0 14px 26px rgba(0,0,0,0.28)' },
  sleeveHint: { fontSize: FontSize.xs, color: Palette.grayBorder70, marginTop: 2 },
  dropTarget: {
    borderWidth: 2,
    borderColor: Palette.accent,
    backgroundColor: Palette.selectionSoft,
    zIndex: 2,
  },
  dimmed: {
    opacity: 0.22,
  },
  ghost: {
    zIndex: 50,
    shadowColor: Palette.black,
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  fill: {
    width: '100%',
    height: '100%',
    overflow: 'hidden',
  },
  artBacking: { overflow: 'hidden' },
  /** One stitch line of a seam: a dashed hairline the full length of the grid, vertical or horizontal. */
  /** On fabric the pocket is a clear sleeve over dark cloth: a pale, slightly glossy window. */
  pocketOnFabric: { backgroundColor: 'rgba(255,255,255,0.10)', borderColor: 'rgba(255,255,255,0.22)' },
  /** On fabric the hairline is pale rather than dark, so the ring still reads against the cloth. */
  cardFrameOnFabric: { borderColor: 'rgba(255,255,255,0.14)' },
  /** A framed card's scan, drawn 4.4% larger than its box so the JPG's white margin falls outside it. */
  trimmed: { position: 'absolute', left: '-2.2%', top: '-2.2%', width: '104.4%', height: '104.4%' },
  /** The zip's tape: the channel the teeth sit in; its colour is the cloth's (zipCloth). */
  tape: { position: 'absolute', borderRadius: 3, overflow: 'hidden' },
  /** A coil tooth on a horizontal run: 3 along the tape, 5 across it, a lit top edge. Colours
      are the cloth's (zipCloth), set inline. */
  toothAlong: { width: 2, height: 4, borderRadius: 1, borderTopWidth: 1 },
  /** The same tooth turned for the vertical run down the outer edge. */
  toothAcross: { width: 4, height: 2, borderRadius: 1, borderLeftWidth: 1 },
  /** Half-scale teeth for a thumbnail's band. */
  toothAlongTiny: { width: 1, height: 2, borderTopWidth: 0 },
  toothAcrossTiny: { width: 2, height: 1, borderLeftWidth: 0 },
  /** The slider the pull hangs from: a small metal block astride the coil at the corner. */
  pullSlider: {
    position: 'absolute',
    width: 10,
    height: 12,
    borderRadius: 2,
    backgroundColor: '#6a6a74',
    borderWidth: 1,
    borderColor: '#2a2a30',
    zIndex: 4,
  },
  pull: {
    position: 'absolute',
    top: 8,
    width: 9,
    height: 22,
    borderRadius: 4,
    backgroundColor: '#3fcf5e',
    borderWidth: 1,
    borderColor: '#1e8f3a',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 3,
  },
  pullHole: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(0,0,0,0.35)' },
  cardFrame: {
    // Colour and padding come inline (the page's own colour or the sleeve; 4% of the pocket).
    borderWidth: 1,
    borderColor: BinderSurface.cardFrameBorder,
  },
  /** A pictured sleeve clips its picture to the frame; the hairline goes so the picture reads to the edge. */
  cardFrameImage: { overflow: 'hidden', borderColor: 'transparent' },
  insert: {
    borderWidth: 1,
    borderColor: BinderSurface.insertBorder,
  },
  artworkPanel: {
    backgroundColor: Palette.chromeDeep,
  },
  artworkFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  artGap: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Palette.grayBorder50,
    paddingHorizontal: 4,
  },
  artGapText: {
    color: Palette.grayBorder70,
    fontSize: FontSize.sm,
    fontWeight: Weight.semibold,
    letterSpacing: 0.3,
    textAlign: 'center',
  },
  artGapTextSmall: { fontSize: FontSize.micro, letterSpacing: 0 },
  artworkFallbackText: {
    color: Palette.onDarkMuted,
    fontSize: FontSize.xs,
    textAlign: 'center',
    paddingHorizontal: 4,
  },
  insertHighlight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '40%',
    backgroundColor: BinderSurface.insertHighlight,
  },
  foil: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
  },
  foilBar: {
    position: 'absolute',
    // Oversized + rotated so the bar reads as a diagonal band crossing the card.
    top: '-60%',
    bottom: '-60%',
    width: '34%',
    backgroundColor: BinderSurface.foilSheen,
    transform: [{ rotate: '24deg' }],
  },
  foilBarA: {
    left: '6%',
  },
  foilBarB: {
    left: '40%',
    width: '16%',
  },
  selected: {
    borderWidth: 2,
    borderColor: BinderSurface.selection,
  },
  resizeOverlay: {
    position: 'absolute',
    zIndex: 40,
    borderWidth: 2,
    borderColor: BinderSurface.selection,
  },
  resizeHit: {
    position: 'absolute',
    right: -22,
    bottom: -22,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resizeHandle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: BinderSurface.selection,
    borderWidth: 2,
    borderColor: Palette.white,
  },
  // The selected-pocket toolbar: the light gallery voice (surface pill, hairline, soft lift)
  // rather than a dark chrome bar, matching the studio's contextual action bars.
  /** A hairline between "change this pocket" and "stop": the only separation Remove had was 2px. */
  toolDivider: { width: 1, alignSelf: 'stretch', marginHorizontal: 4, backgroundColor: Palette.hairlineStrong },
  /** A cut: the two pocket edges either side of the gap, so the strip between is what is lost. */
  cutV: { position: 'absolute', top: 0, bottom: 0, borderLeftWidth: 1.5, borderRightWidth: 1.5, borderStyle: 'dashed', borderColor: Palette.danger },
  cutH: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1.5, borderBottomWidth: 1.5, borderStyle: 'dashed', borderColor: Palette.danger },
  /** A fold: one quiet line down the crease. */
  foldV: { position: 'absolute', top: 0, bottom: 0, width: 0, borderLeftWidth: 1, borderStyle: 'dashed', borderColor: Palette.muted2 },
  menuClose: { position: 'absolute', top: 2, right: 4, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  menuCloseText: { fontSize: 12, fontWeight: '700', color: Palette.muted },
  slotToolbar: {
    position: 'absolute',
    zIndex: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 4,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    shadowColor: Palette.black,
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  slotToolbarHint: { borderWidth: 2, borderColor: Palette.accent },
  /** The column form: one verb per line, the divider a rule across it. */
  slotToolbarBeside: { flexDirection: 'column', alignItems: 'stretch', borderRadius: Radius.lg, paddingVertical: 4 },
  toolBtn: {
    // 5px of vertical padding on a 13px label is a 23px target. These sit in a row of six, so a
    // miss is not a no-op — it is the neighbouring verb, and one of the six is Remove.
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: Radius.pill,
  },
  toolBtnCompact: { paddingHorizontal: 8, paddingVertical: 7 },
  toolBtnText: {
    color: Palette.ink2,
    fontSize: FontSize.label,
    fontWeight: Weight.semibold,
  },
  toolBtnTextDanger: {
    color: Palette.dangerAlt,
  },
  skeleton: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Palette.skeletonFill,
  },
  chipPressed: { opacity: 0.6 },
  captionLink: { textDecorationLine: 'underline' },
  caption: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 3,
    paddingHorizontal: 2,
  },
  // The art credit: same pill, anchored to the bottom of the pocket it labels.
  artCredit: { justifyContent: 'flex-end', paddingTop: 0, paddingBottom: 4, paddingHorizontal: 4 },
  captionPill: {
    maxWidth: '100%',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: Radius.sm,
    backgroundColor: Palette.scrim62,
  },
  captionText: {
    color: Palette.white,
    fontSize: FontSize.xs,
    lineHeight: 13,
    fontWeight: Weight.medium,
    textAlign: 'center',
  },
  captionTextSmall: {
    fontSize: FontSize.micro,
    lineHeight: 11,
  },
  // The strip the chip is right-aligned within, so a one- or three-character label both sit flush
  // to the pocket's right edge.
  variantRow: {
    position: 'absolute',
    flexDirection: 'row',
    justifyContent: 'flex-end',
    zIndex: 20,
  },
  variantChip: {
    paddingHorizontal: 4,
    paddingVertical: 1,
    // Radius.tag is 3 in every theme; Radius.sm jumps to 6 in one of them, which reads as a
    // different component rather than the same chip.
    borderRadius: Radius.tag,
    // A hairline so a bright chip keeps its edge over bright card art.
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.30)',
    zIndex: 20,
  },
  variantChipAsking: {
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.75)',
    backgroundColor: Palette.scrim45,
  },
  variantChipText: {
    fontSize: FontSize.micro,
    fontWeight: Weight.bold,
    lineHeight: 11,
    letterSpacing: 0.2,
  },
  badge: {
    position: 'absolute',
    bottom: 2,
    left: 2,
    paddingHorizontal: 3,
    paddingVertical: 1,
    borderRadius: Radius.sm,
    backgroundColor: Palette.scrim62,
  },
  // --- Labels drawn ON the card. Two stacked rows along the bottom edge plus one corner; see
  // CardLabels and the placement table in cardCaption.ts.
  // One stacked line of labels. `bottom` is supplied per row by CardLabels, which knows how many
  // rows are actually showing — see the stack there.
  overlayRow: {
    position: 'absolute',
    left: 2,
    right: 2,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  // The illustrator, alone on its row. It may shrink, but never below a width that could still
  // show a couple of characters — a pill squeezed to nothing reads as a rendering fault rather
  // than as a name that ran out of room.
  wordyChip: { flexShrink: 1, minWidth: 30 },
  bottomRow: {
    position: 'absolute',
    left: 2,
    right: 2,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 2,
  },
  // The codes shrink before the price does: if something has to give on a very narrow pocket, it
  // should be the half that is reference material, not the half people came to look at.
  bottomCodes: { flexDirection: 'row', gap: 2, flexShrink: 1 },
  // The only thing on this row allowed to give, and only at the extremes: an unusually long price
  // ("$1,234.56") on an unusually narrow pocket would otherwise push the number until something
  // clipped, and what clipped would be whichever end lost. The floor keeps the numerator legible,
  // so it shortens to "088/1…" rather than to an empty pill — the failure this row has had twice.
  numberChip: { flexShrink: 1, minWidth: 32 },
  // The price's own column, pinned to the corner and free to be whatever height it needs. Above
  // the label rows, because where the two meet the number is the one worth reading.
  priceColumn: { position: 'absolute', alignItems: 'flex-end', maxWidth: '70%', zIndex: 5 },

  onCardChip: {
    paddingHorizontal: 3,
    paddingVertical: 1,
    borderRadius: Radius.tag,
    backgroundColor: Palette.scrim62,
  },
  onCardAccentChip: { backgroundColor: Palette.accent },
  onCardAccentText: { color: Palette.accentText },
  badgeText: {
    color: Palette.white,
    fontSize: FontSize.micro,
    fontWeight: Weight.bold,
    // Without an explicit line height the platform default leaves a couple of pixels of air above
    // and below every label, which at this size is most of a row's worth across a stack of three.
    lineHeight: 11,
    // Tracking that helps five-point caps on a poster only pads a word out here.
    letterSpacing: 0.2,
  },
  // Owned marker — the same green as the browse grid's owned check (#2e9e5b).
  // Sized to sit level with the finish chip opposite it, and inset to match the label rows below.
  // At 20px it was the loudest thing on a small pocket, for a mark that only says yes.
  ownedBadge: {
    position: 'absolute',
    top: 2,
    left: 2,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#2e9e5b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // MIC-041: WANT is a white heart on light blue, TRADE is swap arrows on amber.
  wantBadge: { backgroundColor: '#5aa9e6' },
  tradeBadge: { backgroundColor: '#e8a317' },
  ownedBadgeSmall: { top: 2, left: 2, width: 13, height: 13, borderRadius: 6.5 },
  /** The tap layer over the owned corner, in grid coordinates like variantRow. */
  ownedRow: { position: 'absolute', flexDirection: 'row', justifyContent: 'flex-start', zIndex: 20 },
  ownedTarget: { backgroundColor: 'transparent' },
  ownedRing: { borderWidth: 2, borderColor: 'rgba(46,158,91,0.75)', backgroundColor: 'rgba(255,255,255,0.55)' },
  ownedBadgeText: { color: Palette.white, fontSize: 10, fontWeight: Weight.bold, lineHeight: 12 },
  ownedBadgeTextSmall: { fontSize: 8, lineHeight: 10 },
});
