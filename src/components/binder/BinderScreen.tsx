import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { Image } from 'expo-image';

import { cardThumbUrl } from '@/lib/catalogConfig';
import { browseState, similarAvailable } from 'tcgscan-browse';

import { AddToBinderSheet } from '@/components/binder/AddToBinderSheet';
import { AutoFillSheet } from '@/components/binder/AutoFillSheet';
import { ArrangeSheet } from '@/components/binder/ArrangeSheet';
import { CompletePageSheet } from '@/components/binder/CompletePageSheet';
import { ComposeAllSheet } from '@/components/binder/ComposeAllSheet';
import { BinderGrid, type BinderGridHandle } from '@/components/binder/BinderGrid';
import { CardTray } from '@/components/binder/CardTray';
import { HAND_RESERVE_DESKTOP, HandCorner, HandTray, useHandTools } from '@/components/binder/HandTray';
import { HandOrPageSheet, type HandOrPage, PlaceSheet } from '@/components/binder/HandOrPageSheet';
import { addAllDetail, addAllResult, backOfBinder, cardsInBinder, planAddAll } from '@/data/addAll';
import { HandSelectionSheet } from '@/components/binder/HandSelectionSheet';
import { flag } from '@/lib/flags';
import { anySheetOpen, markMadeVisited, subscribeLanding } from '@/lib/signupLanding';

/** MIC-045 M5: the add-to-hand toast with the card's picture and the hand count. */
const TOAST_V2 = flag('toast-v2');

/** MIC-017 editor-hand ('dev' flag): the tray becomes a hand of cards under the page. */
const HAND = flag('editor-hand');
/** MIC-086 ('dev'): reversible removes act at once with Undo (the one modal shell's rule). */
const MODAL_SHELL = flag('modal-shell');
/** MIC-017 phone-nav: also quiet edit toasts and Undo in the bottom bar on phones. */
const PHONE_NAV = flag('phone-nav');
import {
  CARD_PICKER_RAIL_WIDTH,
  CardPicker,
} from '@/components/binder/CardPicker';
import { pageAboutText } from '@/data/pageFacts';
import { usePageFactsLine } from '@/lib/pageFactsStore';
import { AboutHoverCard, AboutPopup, BINDER_DESCRIPTION_PLACEHOLDER, PAGE_DESCRIPTION_PLACEHOLDER, useHoverReveal } from '@/components/binder/AboutPopup';
import { BinderPages, type CoverToolsContext, type GridRole } from '@/components/binder/BinderPages';
import { CoverPanel } from '@/components/binder/CoverPanel';
import { withSurface } from '@/components/binder/CoverEditor';
import { MAX_DECORATIONS_PER_SURFACE, addDecoration, sliceToDecoration } from '@/data/coverDecorations';
import { LayersTray } from '@/components/binder/LayersTray';
import { ConfirmDialog, type ConfirmSpec } from '@/components/binder/ConfirmDialog';
import { LikersSheet } from '@/components/binder/LikersSheet';
import { RightsPrompt } from '@/components/binder/RightsPrompt';
import { PrintPlaceholdersSheet } from '@/components/binder/PrintPlaceholdersSheet';
import { ShareSheet } from '@/components/binder/ShareSheet';
import { AuthSheet } from '@/components/auth/AuthSheet';
import { PocketRing, sameRect, type PocketRect } from '@/components/binder/PocketRing';
import { Spotlight } from '@/components/binder/Spotlight';
import { PhonePocketSheet } from '@/components/binder/PhonePocketSheet';
import { PhoneToolBar } from '@/components/binder/PhoneToolBar';
import { AddArtSheet } from '@/components/binder/AddArtSheet';
import { SliceStudio, type SliceStudioHandle, type StudioPiece } from '@/components/binder/SliceStudio';
import { Tipped, ToolTip } from '@/components/binder/ToolTip';
import { FirstPageDoneSheet } from '@/components/binder/FirstPageDoneSheet';
import { WalkthroughBanner } from '@/components/binder/WalkthroughBanner';
import { ShortcutsCard } from '@/components/binder/ShortcutsCard';
import { BinderFields, BinderLook } from '@/components/binder/inspector/BinderSection';
import { PageFields } from '@/components/binder/inspector/PageSection';
import { PocketWear, PocketsWear } from '@/components/binder/inspector/PocketSection';
import { PageWearBar } from '@/components/binder/PageWearBar';
import { PAGE_NUMBER_DEBOUNCE_MS, PLAIN_KEYS } from '@/data/keyboardShortcuts';
import { canSplitSlice, isSlicedArt, mergeRefusalText, mergeSlices } from '@/data/sliceMerge';
import { pageHalfFull } from '@/data/editorHints';
import { useEditorHint, useTip } from '@/hooks/use-editor-hint';
import { loadPokemonColorIndexes } from '@/lib/colorIndexes';
import { MovePageSheet } from '@/components/binder/MovePageSheet';
import { QuickPreviewModal, SharePictureChooser } from '@/components/binder/SharePreview';
import { ModalShell as DetailsShell } from '@/components/ui/modal/ModalShell';
import { useFirstPocketWalkthrough } from '@/hooks/use-first-pocket-walkthrough';
import { SlotMultiActions } from '@/components/binder/SlotMultiActions';
import { pillChip, sheet } from '@/constants/ui';
import { ContestLockBanner } from '@/components/contest/ContestLockBanner';
import { fetchLockState, type Finalist } from '@/data/contestRepo';
import { EditLockBanner } from '@/components/binder/EditLockBanner';
import { EyedropperBanner } from '@/components/color/EyedropperBanner';
import { SaveErrorBanner } from '@/components/binder/SaveErrorBanner';
import { cancelEyedropper, pickWithEyedropper } from '@/lib/eyedropper';
import { Toast, type ToastSpec } from '@/components/binder/Toast';
import { CapGateDialog } from '@/components/monetization/CapGateDialog';
import { useCapGate } from '@/hooks/use-cap-gate';
import { similarityWall } from '@/data/similarityGate';
import { themeSearchWall } from '@/data/themeGate';
import { tasteToast, type TasteFeature } from '@/data/tastes';
import { canEditArtView } from '@/data/betaFeatures';
import { hasArtViews, hasBinderCovers, hasBinderTracks, hasFindSimilar, LIMITS_ENFORCED } from '@/data/tiers';
import { TrackPill } from '@/components/binder/TrackPill';
import { setTrack, stopPlayer } from '@/lib/binderAudio';
import { CopyPickerSheet } from '@/components/binder/CopyPickerSheet';
import { VariantPickerSheet } from '@/components/binder/VariantPickerSheet';
import { catalogArtNote, type OwnedEntry } from '@/data/ownedCopies';
import {
  refreshAllOwnedCopies,
  useAvailableCopies,
  useCopyAssigner,
  useOwnedCopies,
} from '@/hooks/use-owned-copies';
import { shareVisibility, visibilityChip } from '@/data/shareVisibility';
import { useAuth } from '@/store/auth';
import { EntryChangedElsewhereError, invalidateOwnedEntries, markOwned, setEntryVariant, unmarkOwned } from '@/data/collectionRepo';
import { useCardLabelPrefs } from '@/hooks/use-card-label-prefs';
import { applyPending, nextPocketState, pocketStateOf, stepsFor, tradeCopyFor, unsettled, type PocketState, type PocketStep } from '@/data/collectionLists';
import { useOwnedCards } from '@/hooks/use-owned-cards';
import { useCollectionLists } from '@/hooks/use-collection-lists';
import { checkoutResult } from '@/lib/checkoutReturn';
import { usePriceSummaryWhen } from '@/lib/prices';
import { chipFor, effectiveFinish, finishIsAskable, nextFinish } from '@/constants/printVariant';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BinderSurface, Fonts, Palette, Radius, Spacing, Weight, FontSize } from '@/constants/theme';
import {
  canPlaceSlot,
  firstFreePlacement,
  occupiedCells,
  pagesForCards,
  slotCells,
  uid,
  uuidv4,
  type DemoPage,
  type DemoSlot,
} from '@/data/binderTypes';
import { fetchLikeCount } from '@/data/binderRepo';
import { isPrivateArt } from '@/data/artAttributionCheck';
import { domainOf, type ArtAttribution } from '@/data/artworkLibrary';
import { ArtworkDock } from '@/components/binder/ArtworkDock';
import { pageSide } from '@/data/binderPhysics';
import { DOCK_PCT_MAX, LEGACY_MIN_WIDTH, MIN_PAGE_WIDTH, PANEL_GAP, PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, PEEK_MIN_WIDTH, panelLayout, PHONE_MAX_WIDTH } from '@/data/binderLayout';
import type { CaptionFieldKey } from '@/data/cardCaption';
import type { ComposePlacement } from '@/data/pageComposer';
import { isSupabaseConfigured } from '@/lib/env';
import { downloadBinderHiresImage, type ShareImageOptions } from '@/lib/appUrl';
import { track, type CardAddVia } from '@/lib/analytics';
import { dealToHand, HAND_QUICK_DEALS } from '@/data/handDeal';

/** The selection panel's buttons in the editor: 0 = the hand, 1 = this page. */
const HAND_PICK_ACTIONS = ['Add to hand', 'Add to page'] as const;
import { TrashCan, type TrashRect } from '@/components/binder/TrashCan';
import { parsePocketParam } from '@/data/firstOpenPocket';
import { HandSpread } from '@/components/binder/HandSpread';
import { DialogCard } from '@/components/ui/DialogCard';
import type { GridLift } from '@/components/binder/BinderGrid';
import { TopLayer } from '@/components/binder/TopLayer';
import { useLanguagePref } from '@/store/languagePref';
import { useAutoNames } from '@/hooks/use-auto-names';

/** MIC-034 auto names ('dev' flag): names and descriptions follow the cards until the owner's. */
const AUTO_NAMES = flag('auto-names');
/** MIC-017 piece 10 ('dev'): the page-limit offer in context. */
const PLANS_CONTEXT = flag('plans-context');
import { buildPageImage, canCopyPicture, copyPictureToClipboard, pageImageFileName, sharePageImage } from '@/lib/pageImage';
import { footprintForKind } from '@/data/cardSizing';
import { resolveCard } from '@/data/cardResolver';
import { addSavedSlices, removeSavedSlice, sliceSignature, slotSignature, useSavedSlices, useSavedSlicesSync, type SavedSlice } from '@/data/savedSlices';
import { usedSliceSignatures } from '@/data/sliceTidy';
import { artLimitMessage, artTrialMessage, binderLimitMessage, binderTrialMessage, limitCta, pageLimitMessage, pageTrialMessage } from '@/data/limitMessages';
import { useTrial } from '@/hooks/use-trial';

import { SliceThumb } from '@/components/binder/SliceTray';
import type { CatalogCard } from '@/lib/catalog';
import { useBinders } from '@/store/binders';
import { useTheme } from '@/hooks/use-theme';
import { useViewPrefs } from '@/hooks/use-view-prefs';

// Real side-load page grids only — 4 rows × 3 columns doesn't exist physically (binderPhysics).

/** Every free footprint on `page` where `slice` fits — the pockets highlighted while a tray slice
 *  is armed or dragged, and the set drops are validated against. Any free rectangle counts: the
 *  page holds whatever shape you like, and printing cuts it to what a real pocket takes. */
function computeDropTargets(
  slice: SavedSlice,
  page: DemoPage,
  pageIndex: number,
): { row: number; col: number; rs: number; cs: number }[] {
  const occupied = new Set(page.slots.flatMap((s) => slotCells(s)));
  const out: { row: number; col: number; rs: number; cs: number }[] = [];
  for (let r = 0; r + slice.rs <= page.rows; r += 1) {
    for (let c = 0; c + slice.cs <= page.cols; c += 1) {
      let free = true;
      for (let i = 0; i < slice.rs && free; i += 1)
        for (let j = 0; j < slice.cs && free; j += 1)
          if (occupied.has(`${r + i},${c + j}`)) free = false;
      if (free) out.push({ row: r, col: c, rs: slice.rs, cs: slice.cs });
    }
  }
  return out;
}

interface BinderScreenProps {
  binderId: string;
  onClose: () => void;
  onOpenBinder?: (id: string) => void;
  /** Open with the print sheet already up (`/binder/<id>?print=1`, from the print guide). */
  initialPrintOpen?: boolean;
  /** Arrive in edit mode (`?edit=1`). */
  initialEditing?: boolean;
  /**
   * This binder was just made for a tagged ad arrival with three themed cards on page one
   * (`?seeded=1`, my-binders open=seeded, data/seedPages): the walkthrough is the seeded variant,
   * pointing at Complete. Only the creating navigation sets it; a later open from the shelf meets
   * the ordinary rules. 'wizard' is the new-binder wizard's three-card binder (`?seeded=wizard`):
   * two steps, no search step; the payoff's cross or sign-up ends it on the celebration card.
   */
  seeded?: boolean | 'wizard';
  /** Arrive with the Slice Studio open on the current page (`?slice=1`, from the slice guide). */
  initialStudioOpen?: boolean;
  /** MIC-017 B1-A: arrived from the wizard's reveal, so the editor shows one tip, once. */
  firstRunTip?: boolean;
  /**
   * Arrive with a pocket selected and the Fill page sheet open (`?fill=<page>.<pocket>`, both
   * zero-based): the way back from a web sign-in a guest started inside that sheet (lib/authReturn).
   * A POSITION, not a slot id: the guest-to-account upgrade re-mints every id but keeps every pocket
   * where it was, so the position is the one thing that survives the round trip.
   */
  initialFillAt?: string | null;
  /**
   * `?pocket=<row>.<col>` (zero-based) with `?edit=1`: open on the editing page with the card
   * picker aimed at that pocket, so a new binder starts at its first open pocket (MIC-044).
   */
  initialPocketAt?: string | null;
  /**
   * Which page the binder opens on, zero-based (`?page=N` in the link is one-based; the route
   * converts). Only the starting value, and it is clamped by the render, so past the end is the
   * last page rather than an error.
   */
  initialPageIndex?: number;
}

/** Pinned above the page, clear of the action bar — visible whatever the binder is doing. */
const EYEDROPPER_BANNER = { position: 'absolute' as const, top: 8, left: 12, right: 12, alignItems: 'center' as const, zIndex: 40 };

/** Cards whose owned mark is mid-write, so a double tap cannot add two copies. Module-level on
 *  purpose: the screen returns early above where the handler sits, so a hook cannot live there. */
const owningBusy = new Set<string>();

/** The trash can's heat, which the dragged card shrinks with (owner, 2026-11-11). */
function setHeat(v: SharedValue<number>, hot: boolean) {
  v.value = withTiming(hot ? 1 : 0, { duration: 140 });
}

/** MIC-126 'free-tries-v2' (?dev=1): a try is spent without a toast. */
const QUIET_TRIES = flag('free-tries-v2');
/** MIC-126 starter guide (?dev=1): Fill this page + Later, account ask, look-alike, wizard opens the fill styles. */
const GUIDE_V2 = flag('starter-guide-v2');
/** Space above and below the desktop guide card in its band over the page (see guideBand). */
const GUIDE_BAND_PAD = 6;
/** Height under the page the guide band may push below the fold (see guideBand). */
const GUIDE_BAND_GIVE = 60;
const noSheetOpen = () => false;

export function BinderScreen({
  binderId,
  onClose,
  onOpenBinder,
  initialPrintOpen = false,
  initialEditing = false,
  seeded = false,
  initialStudioOpen = false,
  firstRunTip = false,
  initialFillAt = null,
  initialPocketAt = null,
  initialPageIndex = 0,
}: BinderScreenProps) {
  const store = useBinders();
  // Which of the user's physical cards each placement claims (see use-owned-copies): every
  // add path resolves it the same way, so what a pocket costs no longer depends on the screen
  // it was added from.
  const assignCopies = useCopyAssigner();
  const availableCopies = useAvailableCopies();
  const ownedCopies = useOwnedCopies();
  const { user, profile: ownProfile } = useAuth();
  /**
   * PRINT FINISH, pocket by pocket. Every other owned-copy lookup in this file is an O(n) find over
   * the whole collection; the chip layer asks once per pocket per render, so this one is a map.
   * Declared up here beside the hook that feeds it — everything past the not-found guard below is
   * after an early return, where a hook cannot go.
   */
  // The finish chip needs to know what a card COULD have been printed as, which lives in the price
  // summary's variant keys. Loaded on the same terms as the Price caption — only while the Finish
  // label is actually switched on — because it is several megabytes and most sessions never need
  // it. The label preference is per-account and shared, so reading it here costs nothing.
  const labelPrefs = useCardLabelPrefs();
  const finishOn = labelPrefs.on && labelPrefs.fields.includes('finish');
  const priceSummary = usePriceSummaryWhen(finishOn);

  const entryById = useMemo(
    () => new Map((ownedCopies ?? []).map((c) => [c.entryId, c])),
    [ownedCopies],
  );
  // MIC-041: the Want and Trade lists. A card shows TRADE when one of its copies is offered.
  const lists = useCollectionLists();
  // INSTANT TAPS (owner, 2026-11-26: "it first goes to blank and then a second later goes to owned").
  // A tapped circle shows its target at once and holds it until the real state agrees
  // (collectionLists.applyPending); a failed or refused write drops it and shows the truth.
  const [pendingMarks, setPendingMarks] = useState<Map<string, PocketState>>(() => new Map());
  const dropPending = useCallback((cardId: string, target?: PocketState) => {
    setPendingMarks((m) => {
      if (!m.has(cardId) || (target && m.get(cardId) !== target)) return m;
      const next = new Map(m);
      next.delete(cardId);
      return next;
    });
  }, []);
  const ownedNow = useOwnedCards();
  const tradeCardIds = useMemo(() => {
    const out = new Set<string>();
    for (const t of lists.trades) {
      const c = entryById.get(t.entryId)?.cardId;
      if (c) out.add(c);
    }
    return out;
  }, [lists.trades, entryById]);
  // A pending tap is done once the real state reaches its target.
  useEffect(() => {
    if (!pendingMarks.size || !ownedNow) return;
    const left = unsettled(pendingMarks, ownedNow, lists.wantedIds, tradeCardIds);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reconciling with the server's answer
    if (left.size !== pendingMarks.size) setPendingMarks(left);
  }, [pendingMarks, ownedNow, lists.wantedIds, tradeCardIds]);
  const theme = useTheme();
  const { width, height: windowH } = useWindowDimensions();
  /**
   * ONE COPY OF THE VIEW PREFERENCES FOR THE WHOLE EDITOR, passed down to BinderPages.
   *
   * `setPref` writes the whole bag from the instance's own resolved values, so two instances are
   * two writers, each stale about every field the other owns. This screen needs to write the dock
   * fractions and BinderPages needs to write the pills; with two hooks, dragging a dock edge here
   * would silently put the nav rail back wherever it was when this screen mounted.
   */
  const view = useViewPrefs();
  // MIC-060: ONE card-label preference for the header and the pages (BinderPages takes it as a prop).
  const chipLabels = useCardLabelPrefs();
  // Keep the saved-slice tray synced to the current (guest or signed-in) user while editing.
  useSavedSlicesSync();
  // Live tray size — the artUploads cap is a retention cap on slices KEPT in the account.
  const traySlices = useSavedSlices();
  // "Artworks kept" = distinct content signatures across the tray AND every placed artwork slot.
  // Placed art only reaches the tray on the NEXT sync (the import scan), so counting the tray
  // alone would let repeated placements in one session sail past the cap unseen. Same signature
  // vocabulary as the import scan, so a tray slice placed into a pocket counts once. Declared here
  // (before any early return) so the hook order is stable — see the `if (!binder)` guard below.
  const keptArtworks = useMemo(() => {
    const sigs = new Set(traySlices.map(sliceSignature));
    for (const b of store.userBinders) {
      for (const p of b.pages) {
        for (const s of p.slots) {
          if (s.type === 'artwork' && s.imageUrl) sigs.add(slotSignature(s));
        }
      }
    }
    return sigs.size;
  }, [traySlices, store.userBinders]);
  // What the user ASKED for, and what they actually get. The workbench opens only while this
  // tab may write: another tab of the same browser can hold the editing lease (see
  // store.canEdit), and losing it has to close the workbench on the very same render, or the
  // pockets stay draggable on a page whose saves are being refused. Derived rather than reset
  // in an effect, so getting the lease back also reopens the workbench where it was left.
  const [editingWanted, setEditingWanted] = useState(initialEditing);
  /**
   * CONTEST LOCK. At most sixty binders in the world are ever a locked finalist, so this is one
   * cheap read on mount rather than anything threaded through the store.
   *
   * It gates `editing` below rather than only `canEdit`, because the read is asynchronous: a
   * binder opened straight into the workbench (initialEditing) would otherwise be editable for
   * the length of one round trip, and every change made in that window is refused by the trigger
   * with a raw policy error. Better to close the workbench the moment we learn.
   */
  const [contestLock, setContestLock] = useState<Finalist | null>(null);
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let stale = false;
    fetchLockState(binderId)
      .then((f) => !stale && setContestLock(f))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [binderId]);
  const contestLocked = !!contestLock?.locked;
  // The binder-details / page-tools disclosure. Closed on entry, and session-only on purpose: the
  // default that matters is what you see the moment you tap Edit, and that should be the binder.
  /**
   * THE DETAILS DIALOG SPLIT INTO THE TWO THINGS IT EDITED, each opened by tapping what it names.
   *
   * One modal used to hold the binder's title and description, the page's title and description,
   * and a card of tools — reached from a chip on a row above the binder. Now the header title
   * opens the binder's own details, the page's title (which is the column label) opens the page's,
   * and the tools are icons in the header. Nothing to hunt for: you tap the words you want to
   * change.
   */
  const [binderInfoOpen, setBinderInfoOpen] = useState(false);
  const [pageInfoOpen, setPageInfoOpen] = useState(false);
  /** The selected pocket's own colour dialog (its sleeve, or its art backing). */
  const [slotStyleOpen, setSlotStyleOpen] = useState(false);
  /** The multi-selection's colour dialog: sleeves and backings for every selected pocket at once. */
  const [multiStyleOpen, setMultiStyleOpen] = useState(false);
  // The view chips (double-sided, labels, strip side, owned, scans) are rendered by BinderPages,
  // but the gear that opens them belongs up in this screen's header, where it costs no page height.
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** Q: the quick share image, and W: the move-this-page sheet (owner, 2026-09-16). */
  // Q and F go through THE EXTRA STEP first (owner, 2026-10-27): style and which cards, then the
  // quick look (`quick` holds its options while it is open) or the download.
  const [pictureStep, setPictureStep] = useState<'quick' | 'download' | null>(null);
  // The page picture is being drawn (lib/pageImage); the button says so and refuses a second tap.
  const [picturing, setPicturing] = useState(false);
  const [quick, setQuick] = useState<ShareImageOptions | null>(null);
  const quickOpen = quick !== null;
  const [movePageOpen, setMovePageOpen] = useState(false);
  /*
    THE PHONE TOOL ROW WRAPS (owner, 2026-10-29). It scrolled sideways with a fade at the cut-off
    edge, and the fade was not read as "more": tools past it were never found. Two rows show
    every tool at once, at the cost of one row's height.
  */
  /**
   * WHICH BINDER COVER IS BEING DECORATED — FC, IFC, IBC or BC — and which sticker on it.
   *
   * BinderPages used to own both and draw the cover's toolbar under the binder. Held here, the
   * toolbar can go in the Artwork panel instead, which is where art work belongs and, unlike the
   * space under the binder, costs the pages no height at all.
   */
  const [coverCtx, setCoverCtx] = useState<CoverToolsContext | null>(null);
  /**
   * STABLE, or the cover editor spins (owner, 2026-09-15: "the surface editor slows the nav").
   * This used to be an inline arrow: a new function every render, which re-ran BinderPages' report
   * effect every render, which set a new context object here, which rendered again. While a cover
   * was focused that was a render loop with nothing to stop it but React's batching. It also no
   * longer opens the Art dock: turning to a cover is turning a page, not a request to decorate it.
   */
  const onCoverContext = useCallback((ctx: CoverToolsContext | null) => setCoverCtx(ctx), []);
  const editing = editingWanted && store.canEdit && !contestLocked;
  // MIC-132: this browser has been in the binder editor (a new account made later goes home, not to the wizard).
  useEffect(() => {
    if (editing) markMadeVisited();
  }, [editing]);
  // `?fill=<slotId>`: the way back from a web sign-in a guest started inside the Fill page sheet
  // (lib/authReturn). Resolved ONCE, at mount, from the binder the route already found in the
  // store: which page holds the pocket, so pageIndex, selectedSlotId and autoFillOpen below start
  // there and the sheet reopens showing the catalog loading for the new account instead of the
  // guest gate the person left from. Initial state rather than an effect: nothing to flicker.
  const [fillResume] = useState(() => {
    const m = initialFillAt ? /^(\d+)\.(\d+)$/.exec(initialFillAt) : null;
    if (!m) return null;
    const at = Number(m[1]);
    const slotId = store.getBinder(binderId)?.pages[at]?.slots[Number(m[2])]?.id;
    return slotId ? { at, slotId } : null;
  });
  // Starts on the page the editor opens to (`?page=`), not page one: the seeded walkthrough latches
  // "arrived on a full page" from its first render, and a binder opened on its last, part-filled
  // page (MIC-054) was being judged by its full page one and retiring the walkthrough for good.
  const [pageIndex, setPageIndex] = useState(fillResume?.at ?? initialPageIndex ?? 0);
  // MIC-044: a new binder opens aimed at its first open pocket. On page one that is the first state;
  // further in, the book riffles to the page (each turn un-aims, see changePage), so the aim waits
  // here and lands when the riffle reaches its page.
  const pocketAim = useRef(
    parsePocketParam(initialPocketAt) && initialPageIndex > 0 ? { page: initialPageIndex, cell: parsePocketParam(initialPocketAt)! } : null,
  );
  /** The aim the last quick add left on a page it filled (see placeCardInPocket). */
  const spentAim = useRef<{ row: number; col: number } | null>(null);
  const [pickerCell, setPickerCell] = useState<{ row: number; col: number } | null>(() =>
    initialPageIndex > 0 ? null : parsePocketParam(initialPocketAt),
  );
  // MIC-017 hand: the picker is open to fill the hand (each pick lands in the tray, the sheet stays).
  const [pickToHand, setPickToHand] = useState(false);
  const [handFillOpen, setHandFillOpen] = useState(false);
  const [trashOn, setTrashOn] = useState(false);
  // The hand spread across the screen (phones, MIC-017).
  const [spreadOpen, setSpreadOpen] = useState(false);
  const trashHot = useRef(false);
  const trashRect = useRef<TrashRect | null>(null);
  // Over a hot trash can the dragged card shrinks toward it, so the red can shows around the card.
  const trashHeat = useSharedValue(0);
  const onTrashHot = useCallback(
    (h: boolean) => {
      trashHot.current = h;
      setHeat(trashHeat, h);
    },
    [trashHeat],
  );
  // A drag that ends anywhere without a drop handler (a cancelled gesture) still puts the can away.
  useEffect(() => {
    if (!trashOn || Platform.OS !== 'web' || typeof window === 'undefined') return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const up = () => {
      t = setTimeout(() => {
        trashHot.current = false;
        setTrashOn(false);
      }, 400);
    };
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointerup', up);
      if (t) clearTimeout(t);
    };
  }, [trashOn]);
  // MIC-017 hand part 2: the one-tap deal running now, and the pages already dealt to by itself.
  const [handDealing, setHandDealing] = useState<string | null>(null);
  // What the last deal did, shown in the hand's bar (no toast over the page).
  const [handNote, setHandNote] = useState<string | null>(null);
  // The browser's multi-select "Add all", waiting for hand-or-page (both browse paths).
  const [multiPick, setMultiPick] = useState<{ ids: string[]; first: HandOrPage } | null>(null);
  // MIC-091: every match of a search ("Add all N cards"), waiting on hand or binder.
  const [addAll, setAddAll] = useState<{ ids: string[]; total: number } | null>(null);
  const [handLanguages] = useLanguagePref();
  const [handH, setHandH] = useState(0);
  // A placement waiting on "which copy?" - held whole, because the answer arrives from a sheet
  // that does not know the pocket, the footprint, or whether we are still adding.
  const [copyChoice, setCopyChoice] = useState<{
    cardId: string;
    cardName?: string;
    row: number;
    col: number;
    rows: number;
    cols: number;
    copies: OwnedEntry[];
    /** True when an EXISTING pocket is changing hands rather than a new card being placed. */
    existing?: boolean;
    /** The copy that pocket holds right now, if any. */
    currentEntryId?: string;
  } | null>(null);

  // "Find similar to all" seed handed to the picker's card browser as an explicit prop (not via
  // the broadcast command bus, which a second mounted browser would steal — see kit initialSimilar).
  const [similarSeed, setSimilarSeed] = useState<string[] | null>(null);
  // A pocket's Colors button: the card whose palette the picker's colour sheet should open on.
  const [paletteSeed, setPaletteSeed] = useState<{ cardId: string } | null>(null);
  // WHICH TRAY PIECES ARE IN A BINDER, any binder of this account (owner, 2026-10-22): the Artwork
  // panel's filter and its Tidy up read this. Recomputed only when a binder changes.
  const usedSignatures = useMemo(() => usedSliceSignatures(store.userBinders), [store.userBinders]);
  // WARM THE COLOUR DATA with the editor (owner, 2026-10-22): a pocket's Colors button reads the
  // card's palette from the on-device blob, and the first press used to be what started that
  // download, so the sheet opened on the old mix. Load-once in the kit, about 900 KB per language,
  // cached after. English and Japanese both (lib/colorIndexes).
  // AFTER THE PAGE IS UP (MIC-017, 2026-11-07): on a phone over slow 4G these 1.3 MB competed with
  // the page's own card pictures, which took 37 s to appear. Six seconds, then the browser's next
  // idle moment: the cards are in by then, and the Colors button is rarely pressed sooner.
  useEffect(() => {
    let idle: number | null = null;
    const w = globalThis as typeof globalThis & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (h: number) => void;
    };
    const t = setTimeout(() => {
      if (typeof w.requestIdleCallback === 'function') idle = w.requestIdleCallback(() => void loadPokemonColorIndexes(), { timeout: 4000 });
      else void loadPokemonColorIndexes();
    }, 6000);
    return () => {
      clearTimeout(t);
      if (idle != null) w.cancelIdleCallback?.(idle);
    };
  }, []);
  // Held so a dismiss can commit unsaved framing before the studio unmounts.
  const studioRef = useRef<SliceStudioHandle>(null);
  // ADD ART (owner, 2026-10-22): the short way in. A picture chosen here lands on the page as one
  // pocket; the studio is behind its Advanced editing link.
  const [addArtOpen, setAddArtOpen] = useState(false);
  const [studio, setStudio] = useState<
    | {
        rows: number;
        cols: number;
        row: number;
        col: number;
        imageUrl?: string;
        /** Set when the studio is re-framing a placed pocket: Apply writes back to this slot. */
        editSlotId?: string;
        initial?: { crop?: DemoSlot['imageCrop'] | null; transform?: DemoSlot['imageTransform'] | null; fit?: DemoSlot['imageFit'] };
      }
    | null
  >(null);
  // The pocket selected for quick actions (action bar + resize handle); distinct from pickerCell.
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(fillResume?.slotId ?? null);
  // A pocket armed by Move, waiting for the tap that says where it goes (see armMove below).
  // A move in progress: a pocket armed from its bar (pageId set) or a card armed in the tray
  // (pageId null). The next pocket tapped, on any page, receives it.
  const [moving, setMoving] = useState<{ pageId: string | null; slotId: string } | null>(null);
  // "✨ Fill page" sheet (auto-curate around the selected card).
  const [autoFillOpen, setAutoFillOpen] = useState(!!fillResume);
  // The sheet opening on the way back from a sign-in is an open too (analytics-studio, 2026-10-29).
  useEffect(() => {
    if (fillResume) track('autofill.open', { guest: store.tier === 'guest', source: 'auth_return' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the arrival
  }, []);
  // Complete page: the empty pockets filled from what the page already holds (owner, 2026-10-22).
  const [completeOpen, setCompleteOpen] = useState(false);
  // Arrange: several finished seatings of the cards this page already has, stepped through ON
  // THE PAGE ITSELF (owner, 2026-10-22: "see them instantly in the binder page and iterate through
  // them, because full size is better to see"). While the bar is open the current page renders
  // the candidate being looked at, read-only; Keep commits it, Cancel or Esc puts the page back.
  const [arrangeOpen, setArrangeOpen] = useState(false);
  const [arrangePreview, setArrangePreview] = useState<Record<string, DemoPage> | null>(null);
  // Ctrl/Cmd multi-select (web): a set of pocket ids highlighted together; releasing the modifier
  // opens the bulk-action modal. `modifierHeld` is read at click time; `multiIdsRef` lets the
  // key-up handler read the latest selection without re-subscribing.
  const [multiIds, setMultiIds] = useState<Set<string>>(new Set());
  const [multiActionsOpen, setMultiActionsOpen] = useState(false);
  /**
   * MULTI-SELECT WITHOUT A KEYBOARD.
   *
   * Selecting several pockets was Ctrl/Cmd-click, and acting on them was RELEASING the modifier —
   * two behaviours advertised nowhere, in a product whose editor is meant to work under a thumb.
   * On touch there is no modifier at all, so the whole bulk-action path was unreachable; on the
   * web it was unreachable unless you already knew.
   *
   * The toggle is the same thing said out loud: while it is on, a tap adds to the selection, and a
   * second control opens the actions the modifier-release used to open. Ctrl/Cmd-click still works
   * exactly as before — this is a second door, not a replacement.
   */
  const [selectMode, setSelectMode] = useState(false);
  const modifierHeld = useRef(false);
  // Shift-click selects a RANGE (owner, 2026-11-11: "control + click ... should work everywhere";
  // Shift where the surface has an order): from the last pocket or hand card clicked.
  const shiftHeld = useRef(false);
  const pocketAnchor = useRef<string | null>(null);
  const handAnchor = useRef<string | null>(null);
  // Hand cards picked with Ctrl/Cmd/Shift-click; releasing the key offers what to do with them.
  const [handMulti, setHandMulti] = useState<Set<string>>(new Set());
  const handMultiRef = useRef(handMulti);
  const [handMultiOpen, setHandMultiOpen] = useState(false);
  // A PAGE card is being dragged (not a hand card): the hand shows that it takes cards.
  const [pageDrag, setPageDrag] = useState(false);
  const multiIdsRef = useRef(multiIds);
  // FILLING KEEPS GOING, ALWAYS. Placing a card moves to the next empty pocket and the browser
  // stays where it is; nothing the reader did not ask for closes it. This was a "Keep adding"
  // toggle, on by default wherever the picker docked, and it earned its removal twice over: the
  // off state closed the browser under people who had not asked for that, and the toggle sat
  // beside the button that closes the browser, which is the pair most easily confused (owner
  // decision 2026-09-09). The dock now closes exactly one way — Close Card Browser, or its rail.
  /**
   * THE ARTWORK PANEL, on the other side.
   *
   * Deliberately its own switch rather than another tab of the picker: the point of two panels is
   * having the card browser and your cut art on screen AT ONCE, and a tab can only be one of them.
   *
   * It is the artwork side and not a second card browser for a reason that is not a preference.
   * `browseState` in tcgscan-browse is a module-level singleton — every CatalogBrowser hydrates
   * from it on mount and writes back on every change, and `sendBrowseCommand` is a broadcast — so
   * two mounted browsers would inherit each other's position, clobber the same object, both write
   * the ?browse= URL, and a colour search in one would land in both. One browser, one tray.
   */
  const [artworkOpen, setArtworkOpen] = useState(false);
  // THE PHONE TOOL BAR (owner, 2026-11-05, option C): its More sheet, and its height, which the
  // page's height budget has to leave free.
  const [phoneBarH, setPhoneBarH] = useState(0);
  // The phone's pocket sheet, measured for whatever has to sit above it (the toast).
  const [pocketSheetH, setPocketSheetH] = useState(0);
  const [completeBannerH, setCompleteBannerH] = useState(96);
  /**
   * BOTH SIDES ARE ALWAYS THERE WHILE EDITING — collapsed to a rail, or open.
   *
   * They used to appear and disappear: the cards panel only existed while a pocket was targeted,
   * and the artwork panel only while its chip was on. That made the two most-used surfaces in the
   * editor things you had to summon, and it made the layout jump as they came and went. A rail is
   * 34px, always in the same place, and says what is behind it — the slice tray's old trick.
   */
  const [cardsCollapsed, setCardsCollapsed] = useState(!parsePocketParam(initialPocketAt));
  /**
   * THE SHORTCUTS CARD (owner, 2026-09-14). Opened by the ⌨ button, and once by itself: the first
   * time this device edits a binder with a keyboard in front of it. Web only, wide only: on a phone
   * there is no keyboard to learn. The account and the device remember it (MIC-122); a guest's private window
   * sees it again, which is the right way to be wrong.
   */
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // MIC-122: its one unprompted showing is a tip like the others: closed for good on the account as
  // well as the device, and only while it holds the one-tip-at-a-time turn (hooks/use-editor-hint).
  const [shortcutsAuto, setShortcutsAuto] = useState(false);
  const shortcutsTip = useTip('shortcuts', shortcutsAuto);
  const dismissShortcuts = useCallback(() => {
    setShortcutsOpen(false);
    setShortcutsAuto(false);
    shortcutsTip.dismiss();
  }, [shortcutsTip]);
  const shortcutsShown = shortcutsOpen || shortcutsTip.turn;
  // Where the scroller starts in the window: the only part of the page's height budget that lives
  // outside the scroller, so the only part BinderPages cannot measure for itself.
  // What the page settled on, reported up by BinderPages so the panel beside it can be sized from
  // the space the page did NOT take. Seeded at the page's preferred width so the very first frame
  // is close rather than zero.
  const [pageWidthUsed, setPageWidthUsedRaw] = useState(LEGACY_MIN_WIDTH);
  const setPageWidthUsed = (w: number) =>
    setPageWidthUsedRaw((cur: number) => (Math.abs(cur - w) > 2 ? Math.round(w) : cur));
  const [viewportTop, setViewportTopRaw] = useState(0);
  const setViewportTop = (y: number) =>
    setViewportTopRaw((cur) => (Math.abs(cur - y) > 2 ? Math.round(y) : cur));
  // What this screen stacks above the pages, INSIDE the scroller — measured as a height, because a
  // height is what react-native-web reports reliably. See the contentAbove note in BinderPages: an
  // element's onLayout there is a ResizeObserver on the element itself, so measuring a POSITION
  // silently misses anything above it growing.
  /**
   * How wide the header's right-hand group is. Measured, because its contents change with mode —
   * the page tools appear only while editing, the like chip only when there are likes. Rounded and
   * only accepted on a real change, exactly like the two guards above: the title's own width is not
   * an input to this, so nothing can loop, but a sub-pixel wobble would still re-render for free.
   */
  const [headerRightW, setHeaderRightWRaw] = useState(0);
  const setHeaderRightW = (w: number) =>
    setHeaderRightWRaw((cur: number) => (Math.abs(cur - w) > 2 ? Math.round(w) : cur));
  const [callerChrome, setCallerChromeRaw] = useState(0);
  const setCallerChrome = (h: number) =>
    setCallerChromeRaw((cur) => (Math.abs(cur - h) > 2 ? Math.round(h) : cur));
  // "Send page to…" — the destination picker, and whether it moves or copies.
  const [sendPageOpen, setSendPageOpen] = useState(false);
  /** Choosing which real binder these pages sit in. */
  const [sendAsMove, setSendAsMove] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  // The pocket whose PRINT FINISH is being changed. Holds the slot rather than an id because the
  // sheet needs the card and the owned copy behind it, and both are looked up once on open.
  const [variantChoice, setVariantChoice] = useState<{
    entryId: string;
    cardId: string;
    cardName?: string;
    current: string;
    updatedAt: string;
    quantity: number;
  } | null>(null);
  // Bulk multi-select "Add to another binder…" — the card ids awaiting a target binder.
  const [addElsewhereIds, setAddElsewhereIds] = useState<string[] | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  // PRINT, FROM THE BINDER ITSELF. Fill sheets were reachable only from the shelf on My binders,
  // so the page most people spend their time on — and every public binder a visitor opens —
  // never said the thing on screen could be printed at true size. Two people had ever tried
  // the free example. The sheet gates the paid path by entitlement as it always has; a visitor
  // gets the free sample and the pitch.
  // Back from Stripe with the print unlock (?checkout=success lands on this page): the print sheet
  // opens by itself, and it downloads the files by itself (owner, 2026-10-27; PrintPlaceholdersSheet).
  const [printOpen, setPrintOpen] = useState(
    () =>
      initialPrintOpen ||
      // MIC-084: read once and stripped from the address (lib/checkoutReturn), so Back, a reload or
      // a later open of this binder never reopens the sheet.
      (Platform.OS === 'web' && checkoutResult() === 'success'),
  );
  // P opens the print sheet with the preview already rendering (owner, 2026-10-16); the buttons
  // open it at rest, as before.
  const [printPreviewAtOpen, setPrintPreviewAtOpen] = useState(false);
  // F: THE POSTER-SCALE SHARE IMAGE AS A DOWNLOAD (owner, 2026-10-16), the Share panel's
  // "Download full-size image" without opening the panel. The render takes about half a minute
  // the first time, so the toasts say so, and one render at a time: a second F while one is
  // running is ignored. The server renders public binders only, so a private one gets the Share
  // panel (where it goes public) instead of a failed download.
  const hiresBusy = useRef(false);
  const [toast, setToast] = useState<ToastSpec | null>(null);
  // Likes this binder has received (owner view). Fetched on open; tapping opens the likers list.
  const [likeCount, setLikeCount] = useState<number | null>(null);
  const [likesOpen, setLikesOpen] = useState(false);
  // Handles to the three grids in the wide-screen edit spread, for cross-page drag hit-testing.
  const prevRef = useRef<BinderGridHandle>(null);
  const curRef = useRef<BinderGridHandle>(null);
  const nextRef = useRef<BinderGridHandle>(null);
  const toastId = useRef(0);

  // Which spread column (0 prev · 1 current · 2 next) has an active drag, so it renders ABOVE
  // its neighbours — otherwise a card dragged onto the next page paints behind it. Driven by a
  // shared value (set from the drag callbacks) so lifting the column never re-renders mid-drag
  // and cancels the gesture. -1 = no drag.
  const dragCol = useSharedValue(-1);

  // Saved-slice placement: a slice is either "armed" by a tap (then a pocket tap drops it) or
  // dragged; both surface the legal drop targets. The ghost shared values track the finger during
  // a drag so the floating preview follows without re-rendering.
  const [armedSlice, setArmedSlice] = useState<SavedSlice | null>(null);
  const [dragSlice, setDragSlice] = useState<SavedSlice | null>(null);
  // A tray card mid-drag (the ghost shows it) and the tray strip itself, measured at drop time so
  // a card dragged off a page can land on it.
  const [dragTray, setDragTray] = useState<DemoSlot | null>(null);
  const trayRef = useRef<View | null>(null);
  // VIP "Pages around this card": the fill sheet hands up the (evolution-enriched) seed and the
  // active collection pool, and this owns the preview sheet + the store write.
  const [composeAll, setComposeAll] = useState<{
    seed: CatalogCard;
    pool: ReadonlySet<string> | null;
  } | null>(null);
  const ghostOn = useSharedValue(0);
  const ghostX = useSharedValue(0);
  const ghostY = useSharedValue(0);
  const ghostStyle = useAnimatedStyle(() => ({
    opacity: ghostOn.value,
    transform: [{ translateX: ghostX.value - 34 }, { translateY: ghostY.value - 24 }],
  }));
  // A POCKET'S CARD, DRAGGED, IN THE TOP LAYER (owner, 2026-11-11): above the trash can, which is
  // above the page and the hand. The grids report the pointer here instead of drawing a ghost.
  const liftOn = useSharedValue(0);
  const liftX = useSharedValue(0);
  const liftY = useSharedValue(0);
  const liftGX = useSharedValue(0);
  const liftGY = useSharedValue(0);
  const lift = useMemo<GridLift>(() => ({ on: liftOn, x: liftX, y: liftY, grabX: liftGX, grabY: liftGY }), [liftOn, liftX, liftY, liftGX, liftGY]);
  const [lifted, setLifted] = useState<{ slot: DemoSlot; w: number; h: number } | null>(null);
  const onLift = useCallback((slot: DemoSlot, w: number, h: number) => setLifted({ slot, w, h }), []);
  const liftStyle = useAnimatedStyle(() => ({
    opacity: liftOn.value * (1 - trashHeat.value * 0.15),
    transform: [{ translateX: liftX.value - liftGX.value }, { translateY: liftY.value - liftGY.value }, { scale: 1.04 - trashHeat.value * 0.62 }],
  }));
  const trayGhostStyle = useAnimatedStyle(() => ({
    opacity: ghostOn.value,
    transform: [{ translateX: ghostX.value - 28 }, { translateY: ghostY.value - 39 }, { scale: 1 - trashHeat.value * 0.45 }],
  }));

  // NOTE: we deliberately do NOT prefetch the ~27MB catalog here. Viewing/editing a binder
  // never needs it — card images resolve from the id (cardThumbUrl), and only the badge
  // enrichment reads it passively. The catalog's synchronous JSON.parse freezes the main
  // thread for seconds, so we defer it to when the user actually browses cards: the
  // CardPicker's useCatalog(visible) loads it on open. Opening/creating a binder stays instant.

  // Mirror the multi-selection into a ref so the key-up handler (subscribed once per edit toggle)
  // reads the latest set without re-subscribing.
  useEffect(() => {
    multiIdsRef.current = multiIds;
  }, [multiIds]);
  useEffect(() => {
    handMultiRef.current = handMulti;
  }, [handMulti]);

  // Web: track the Ctrl/Cmd modifier so a click can extend a multi-selection, and pop the bulk
  // action modal when it's released with pockets selected. Gated to edit mode.
  useEffect(() => {
    if (Platform.OS !== 'web' || !editing || typeof window === 'undefined') return;
    const isMod = (e: KeyboardEvent) => e.key === 'Control' || e.key === 'Meta';
    const down = (e: KeyboardEvent) => {
      if (isMod(e)) modifierHeld.current = true;
      if (e.key === 'Shift') shiftHeld.current = true;
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftHeld.current = false;
      else if (isMod(e)) modifierHeld.current = false;
      else return;
      if (modifierHeld.current || shiftHeld.current) return; // another one still down
      if (multiIdsRef.current.size > 0) setMultiActionsOpen(true);
      if (handMultiRef.current.size > 0) setHandMultiOpen(true);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [editing]);

  const binder = store.getBinder(binderId);
  // Phone: the hand's controls, folded or open (HandTray shows them, HandCorner toggles them).
  const [handTools, setHandTools] = useHandTools(binder?.tray?.length ?? 0);
  // The facing page of the open spread (BinderPages pairs 2·3, 4·5, …; page 1 faces the cover),
  // offered to Arrange when the binder is double-sided. MEMOISED: a fresh object literal here was
  // a new prop every render, and the sheet re-read the cards, re-fetched depth words and re-ran
  // the arranger on each one (owner, 2026-10-27: "stalling the webapp"). Here, right after the
  // binder, before its guard returns; `idx` itself is derived after that guard.
  const arrangeFacing = useMemo<{ page: DemoPage; side: 'left' | 'right' } | null>(() => {
    if (!view.doubleSided || !binder) return null;
    const i = Math.min(pageIndex, binder.pages.length - 1);
    if (i <= 0) return null;
    const p = binder.pages[i % 2 === 1 ? i + 1 : i - 1];
    return p ? { page: p, side: i % 2 === 1 ? 'right' : 'left' } : null;
  }, [view.doubleSided, binder, pageIndex]);
  /**
   * THE FIRST-POCKET WALKTHROUGH (src/data/firstPocketWalkthrough.ts). One ring and one line,
   * shown once ever, to the people the analytics found: they open a new binder, tap a pocket, and
   * never place a card. Declared here, above every early return, so hook order cannot vary with
   * a binder that has not loaded.
   */
  const hasCard = useMemo(
    () => !!binder?.pages.some((p) => p.slots.some((sl) => sl.type === 'card' && sl.cardId)),
    [binder],
  );
  // Every card's catalogue id, for the seeded walkthrough's look-alike step (a new id is a card of their own).
  const binderCardIds = useMemo(
    () => binder?.pages.flatMap((p) => p.slots.filter((sl) => sl.type === 'card' && !!sl.cardId).map((sl) => String(sl.cardId))) ?? [],
    [binder],
  );
  const cardCount = binderCardIds.length;

  // ONE TRACK PER BINDER (owner, 2026-10-14): the binder's track or silence, and it stops when
  // the binder closes. Pages used to carry their own on top; any still stored are ignored.
  // Above the early return below, with the other hooks.
  const trackNow = binder?.track;
  useEffect(() => {
    setTrack(trackNow?.url ?? null, trackNow?.name ?? '');
  }, [trackNow?.url, trackNow?.name]);
  useEffect(() => () => stopPlayer(), []);
  // ARRIVING WITH THE STUDIO OPEN (the slice guide's button). Once, after the binder and its
  // page exist and editing is on; deferred a tick so it is an event, not a render-time write.
  // Above the early return below, with the other hooks.
  const studioArrived = useRef(false);
  useEffect(() => {
    const p = binder?.pages[Math.min(pageIndex, (binder?.pages.length ?? 1) - 1)];
    if (!initialStudioOpen || studioArrived.current || !editing || !p) return;
    studioArrived.current = true;
    const t = setTimeout(() => setStudio({ rows: p.rows, cols: p.cols, row: 0, col: 0, imageUrl: undefined }), 0);
    return () => clearTimeout(t);
  }, [initialStudioOpen, editing, binder, pageIndex]);

  // Load the like count for the owner's own (non-example) binder. Keyed on id + example-ness
  // (both stable across edits) so ordinary editing doesn't refetch it.
  useEffect(() => {
    // Examples/local binders never show the chip (gated on canEdit below), so there's no stale
    // count to clear here — only fetch for a real cloud binder, and set state in the callback.
    if (!isSupabaseConfigured || !binder || binder.isExample) return;
    let active = true;
    fetchLikeCount(binder.id)
      .then((n) => {
        if (active) setLikeCount(n);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [binderId, binder?.isExample]);

  // Hitting a cap ends the action the user was mid-way through, so every cap toast gets the
  // prominent tone and a button out. Which way out depends on the tier (see limitCta): the plans
  // page for accounts that can pay, the auth sheet for guests, whose cap is lifted by the free
  // tier rather than by a plan.
  const trial = useTrial();
  const showLimitToast = (message: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, message, tone: 'limit', cta: limitCta(store.tier, trial.state === 'eligible') });
  };
  // ONE FREE TASTE (store.taste, data/tastes): a free account's first tap on a locked PRO control
  // lifts that lock for the rest of the visit, says so, and the next tap works. Every lock flag
  // below reads the taste; every locked handler offers it before it shows the wall.
  // ONE FORMAT FOR EVERY ASK (owner, 2026-10-30: "one centralized toast format"): a taste toast
  // is the limit card, the same card as a cap hit, with the tier's button out (limitCta).
  // UNDER ?dev=1 A TRY IS SPENT QUIETLY (MIC-126 'free-tries-v2', owner 2026-12-30: no "FREE", no
  // "N uses remaining", no "PRO feature" before the limit: "let people discover the limits as they
  // reach the paywall or CTA"). The wall below each lock is still where the ask is made.
  const showTasteToast = (f: TasteFeature) => {
    if (QUIET_TRIES) return;
    showLimitToast(tasteToast(f, store.tier, store.taste.left(f)));
  };
  // A FILL'S TASTE RIDES THE FILL'S OWN TOAST. The Fill and Complete sheets take the fillPage taste
  // on the tap and then compose for a few seconds; a taste toast shown on the tap was replaced by
  // "Filled 8 pockets" before anyone read it, and for a guest that first toast is the only place
  // the free account is asked for. So the note waits here and lands on the placement toast.
  const fillTasteNote = useRef<{ left: number } | null>(null);
  const onSheetTasted = (f: TasteFeature) => {
    if (QUIET_TRIES) return;
    if (f === 'fillPage') fillTasteNote.current = { left: store.taste.left(f) };
    else showTasteToast(f);
  };
  // A GUEST IS NOT TOLD WHAT IS PRO (owner, 2026-10-29): at a wall a guest is asked for the free
  // account and nothing else; which features are PRO is learned as a member.
  const guestWall = store.tier === 'guest';
  const tracksLocked = !hasBinderTracks(store.tier) && !store.taste.active('binderTracks');
  const onTracksLocked = () => {
    if (store.taste.use('binderTracks', 'binder_editor')) showTasteToast('binderTracks');
    else showLimitToast(guestWall
      ? 'Binder soundtracks: your own track on a binder or a page, played on open and on every turn. Create a free account to use them.'
      : 'Binder soundtracks are a PRO feature: your own track on a binder or a page, played on open and on every turn.');
  };
  const artViewsLocked = !hasArtViews(store.tier) && !store.taste.active('artViews');
  const onArtViewsLocked = () => {
    if (store.taste.use('artViews', 'binder_editor')) showTasteToast('artViews');
    else showLimitToast(guestWall
      ? 'Art views: a page that shows its cards as their artwork, on a stock card or edge to edge. Create a free account to use them.'
      : 'Art views are a PRO feature: a page that shows its cards as their artwork, on a stock card or edge to edge.');
  };
  const coversLocked = !hasBinderCovers(store.tier) && !store.taste.active('binderCovers');
  const coversWall = (wall: string) => {
    if (store.taste.use('binderCovers', 'binder_editor')) showTasteToast('binderCovers');
    else showLimitToast(wall);
  };
  const onBinderLocked = () => coversWall(guestWall ? 'Named binders, hardware and covers need an account. Create a free account to use them.' : 'Named binders, hardware and covers are a PRO feature.');
  const onCoversLocked = () => coversWall(guestWall ? 'Binder covers: dress the binder and decorate all four cover surfaces. Create a free account to use them.' : 'Binder covers are a PRO feature: dress the binder and decorate all four cover surfaces.');
  // One wall, one report: a dialog on its first hit today, the toast after that.
  const capGate = useCapGate(showLimitToast);
  const capWallRef = useRef(false);
  useEffect(() => {
    capWallRef.current = !!capGate.wall;
  }, [capGate.wall]);
  /** The binder hit its page limit: the offer with its own next page (piece 10), else the toast. */
  const pageLimitHit = () => {
    if (PLANS_CONTEXT && binder && store.tier !== 'guest') {
      const last = binder.pages[binder.pages.length - 1];
      capGate.hit({
        limit: 'pagesPerBinder',
        surface: 'binder_editor',
        isGuest: false,
        title: `“${binder.title || 'This binder'}” wants page ${binder.pages.length + 1}`,
        message: pageLimitMessage(store.tier, store.limits),
        trialMessage: pageTrialMessage(store.limits),
        tier: store.tier,
        used: binder.pages.length,
        cap: store.limits.pagesPerBinder,
        ...(last ? { preview: { page: last, nextNo: binder.pages.length + 1 } } : {}),
      });
      return;
    }
    pageLimitHit();
  };

  // Hovering the binder title answers the same question the tap does, without taking the screen.
  //
  // IN BOTH MODES. Hover and click do not compete — the pointer asks what this binder is, the
  // click opens the fields to change it — and an editor who has to leave edit mode to read the
  // description they are editing is being asked to work around the app.
  //
  // Above the `if (!binder)` guard with the rest of the hooks, hence the optional chain: the hook
  // order has to hold on the render where the binder is missing too (see the note at the top).
  // Hover shows the description at once, and a placeholder when there is none — never a dead
  // title. The dialog being open is the one time the card would only get in the way.
  const binderHover = useHoverReveal(!binderInfoOpen);

  /**
   * THE FIRST-POCKET WALKTHROUGH. Above the `if (!binder)` return below, like every other hook
   * here, so its order can never vary with a binder that has not loaded yet.
   */
  // Seeded only: has a Fill or Complete placed cards this session (the payoff step)? Latched by
  // handleAutoFillPlaced. And is the page being edited full?
  const [fillPlaced, setFillPlaced] = useState(false);
  // The seeded payoff card opens account creation on a tap (owner, 2026-10-30).
  const [walkthroughAuthOpen, setWalkthroughAuthOpen] = useState(false);
  // B1-A's one tip: shown on arrival from the reveal, gone on its cross or the first change.
  const [tipOpen, setTipOpen] = useState(firstRunTip);
  // THE CELEBRATION (owner, 2026-11-05): a seeded arrival's own card lands, and a card says what
  // to try next. A beat after the "added" toast, so the two do not land in the same frame.
  const [doneOpen, setDoneOpen] = useState(false);
  // MIC-126 (QA 2026-12-31): "You built a page" and "Share your binders" opened in the same frame,
  // over the card browser. Under the guide v2 the share prompt waits until the first one closes,
  // and the browser closes before the celebration opens.
  const [doneHold, setDoneHold] = useState(false);
  const onWalkthroughEnded = useCallback(
    (via: string, last: string | null) => {
      if (!seeded) return;
      // MIC-126: a card of their own on step three ('placed') is the success; 'filled' is kept for
      // a session that retired on the account ask under the old two-step shape.
      if (via === 'placed' || last === 'filled') {
        if (GUIDE_V2) {
          setDoneHold(true);
          setPickerCell(null);
          setSimilarSeed(null);
          setPickToHand(false);
          setCardsCollapsed(true);
        }
        setTimeout(() => setDoneOpen(true), 900);
      }
    },
    [seeded],
  );
  const wtPage = binder?.pages[Math.max(0, Math.min(pageIndex, (binder?.pages.length ?? 1) - 1))];
  const wtPageFull = !!wtPage && wtPage.slots.reduce((n, s) => n + s.rowSpan * s.colSpan, 0) >= wtPage.rows * wtPage.cols;
  const walkthrough = useFirstPocketWalkthrough({
    hasCard,
    editing,
    studio: !!studio,
    pickerOpen: pickerCell !== null,
    fillOpen: autoFillOpen,
    width,
    tier: store.tier,
    variant: seeded ? 'seeded' : 'first-pocket',
    completed: fillPlaced,
    pageFull: wtPageFull,
    cardIds: binderCardIds,
    // Live guide (no ?dev): no search step for any seeded arrival (owner, 2026-11-06): two steps,
    // then the celebration. The MIC-126 guide reads cardIds instead.
    cardCount,
    searchStep: false,
    onEnded: onWalkthroughEnded,
  });
  /**
   * THE WIZARD LEADS TO THE FILL STYLES (MIC-126 G5, owner 2026-12-30: "It should always lead you to
   * pick fill style (similar, theme, etc.)"). A wizard binder arrives with the Complete sheet open on
   * its styles, once per visit; closing it leaves step one's card and its Fill this page button.
   */
  const wizardFillOffered = useRef(false);
  useEffect(() => {
    if (!GUIDE_V2 || seeded !== 'wizard' || wizardFillOffered.current || walkthrough.step !== 'complete') return;
    wizardFillOffered.current = true;
    track('walkthrough.fill_offered', { walkthrough: 'seeded', via: 'wizard' });
    const t = setTimeout(() => setCompleteOpen(true), 600);
    return () => clearTimeout(t);
  }, [seeded, walkthrough.step]);
  /**
   * A NEW PAGE WHEN THE LAST EMPTY POCKET GOES (owner, 2026-11-05: "always create a new page
   * automatically when the current page gets filled, and a new empty page doesn't exist already
   * somewhere in the binder"). Checked whenever the pages change while editing: no page with an
   * empty pocket anywhere, and room under the tier's page cap, and one is appended. Once per
   * page count, so a refused or slow append cannot loop. Example binders are read-only.
   */
  const fullKey = binder ? `${binder.id}:${binder.pages.length}` : '';
  const autoAddedFor = useRef('');
  useEffect(() => {
    if (!binder || !editing || studio || binder.isExample) return;
    // A page with room again (an Undo took the fill back) lets the same count grow once more.
    if (binder.pages.some((p) => occupiedCells(p).size < p.rows * p.cols)) {
      autoAddedFor.current = '';
      return;
    }
    if (autoAddedFor.current === fullKey || store.pageLimitReached(binder.id)) return;
    autoAddedFor.current = fullKey;
    // Folded into the edit that filled the page (verify QA 2027-01-01): the "Filled 6 pockets ·
    // Undo" toast's one Undo took back only this unseen empty page, and the cards stayed.
    store.addPage(binder.id, { fold: true });
  }, [binder, editing, studio, store, fullKey]);
  // THE TWO ONE-TIME HINTS that follow the walkthrough (data/editorHints): what the bar over a
  // selected card does, and that the bar along the page's bottom edge dresses it. Here with the
  // other hooks, above the `if (!binder)` return, hence the optional chains. The walkthrough has
  // the floor while it is speaking, and the pocket hint outranks the page one.
  const hintPage = binder?.pages[Math.max(0, Math.min(pageIndex, (binder?.pages.length ?? 1) - 1))];
  const hintSlot = selectedSlotId ? hintPage?.slots.find((s) => s.id === selectedSlotId) : undefined;
  // MIC-126 (?dev=1, verify QA 2027-01-01): the guide's last swap clears walkthrough.copy a beat
  // before "You built a page" opens (onWalkthroughEnded waits 900 ms), so "Dress the page" drew over
  // the page and then sat under the celebration. Both hints wait for it, as RightsPrompt does.
  const guideHold = GUIDE_V2 && (walkthrough.ending || doneOpen || doneHold);
  // MIC-126 (verify QA 2027-01-01): the pocket hint points at the pocket menu, so it steps aside
  // with the menu while a cap wall, any account sheet or Fill page is up (slotToolbar below,
  // BinderGrid's SlotToolbar), instead of pointing at a menu that is hidden.
  const accountSheetOpen = useSyncExternalStore(subscribeLanding, anySheetOpen, noSheetOpen);
  // MIC-126: while the account sheet, a cap wall or Fill page is up the pocket hint hides but KEEPS
  // the one-tip turn, so the shortcuts card (armed after "You built a page") cannot take it then.
  const pocketHintTurn = useEditorHint('pocket-bar', !shortcutsOpen && editing && !studio && !walkthrough.copy && !guideHold && !moving && !!hintSlot?.cardId);
  const pocketHintAside = !!capGate.wall || accountSheetOpen || autoFillOpen;
  const pocketHint = pocketHintAside ? { copy: null, dismiss: pocketHintTurn.dismiss } : pocketHintTurn;
  // NOT ON A PHONE (owner, 2026-10-30): the card sits at the top while the bar it names is at
  // the bottom, and the ring is lost on a small screen. Wide screens only.
  const pageHint = useEditorHint(
    'page-bar',
    !shortcutsOpen && editing && !studio && !walkthrough.copy && !guideHold && !moving && !tipOpen && !selectedSlotId && pickerCell === null && !!hintPage && pageHalfFull(hintPage) && width >= PHONE_MAX_WIDTH,
  );
  const editorHint = pocketHint.copy ? pocketHint : pageHint.copy ? pageHint : null;
  // The move banner, once (owner, 2026-11-28): Got it retires it for good on this device. A move is
  // still left by tapping the card again, Escape, or landing it.
  const moveHint = useEditorHint('move', !!moving);
  // The first-visit tip, once per device: Got it retires it for good (owner, 2026-11-28).
  const swapTip = useEditorHint('swap-tip', !shortcutsOpen && tipOpen && editing && !walkthrough.copy);
  /**
   * WHERE THE HINT CARD SITS (owner, 2026-11-05): just above the thing it names. The pocket bar
   * sits on the top edge of the selected pocket, so the card hangs above that pocket; the page
   * bar is measured through its own ref. Both are re-measured on a short interval while shown,
   * like the walkthrough's anchors, and the rest of the screen dims behind them.
   */
  const pageBarRef = useRef<View>(null);
  const [hintRect, setHintRect] = useState<PocketRect | null>(null);
  const [hintH, setHintH] = useState(0);
  const hintSlotRow = hintSlot?.row;
  const hintSlotCol = hintSlot?.col;
  const hintKind = pocketHint.copy ? 'pocket' : pageHint.copy ? 'page' : null;
  useEffect(() => {
    if (!hintKind) {
      // Cleared a tick later, not in the effect body (the React rule), so the next hint starts fresh.
      const clear = setTimeout(() => setHintRect(null), 0);
      return () => clearTimeout(clear);
    }
    const measure = () => {
      if (hintKind === 'pocket') {
        // The bar itself, not the pocket under it (owner, 2026-11-05).
        curRef.current?.measureToolbar((r) => setHintRect((prev) => sameRect(prev, r)));
      } else {
        pageBarRef.current?.measureInWindow((x, y, w, h) => setHintRect((prev) => sameRect(prev, w > 0 ? { x, y, width: w, height: h } : null)));
      }
    };
    const t = setTimeout(measure, 60);
    const every = setInterval(measure, 350);
    return () => {
      clearTimeout(t);
      clearInterval(every);
    };
  }, [hintKind, hintSlotRow, hintSlotCol]);

  // The shortcuts card's one unprompted showing: the first edit on this device, on a wide web
  // screen. Above the early returns with the other hooks, so hook order cannot vary. Deferred a
  // beat so it arrives after the editor has drawn, not in the same frame as the mode switch.
  useEffect(() => {
    // Not over a seeded arrival's walkthrough: an ad click on a wide screen was meeting the
    // shortcuts card and the Complete callout in the same second.
    // Nor over B1-A's first-run tip: that arrival gets ONE tip (QA 2026-11-11 found three at once).
    if (Platform.OS !== 'web' || !editing || width < PHONE_MAX_WIDTH || seeded || firstRunTip || shortcutsTip.seen !== false) return;
    const t = setTimeout(() => setShortcutsAuto(true), 400);
    return () => clearTimeout(t);
  }, [editing, width, seeded, firstRunTip, shortcutsTip.seen]);
  /**
   * WHERE THE RING GOES: the first empty pocket in reading order on the page being edited, in
   * window coords. Re-measured on everything that moves that grid - the window's width, either
   * dock opening or closing, and turning the page - because `cellRect` reads a measurement taken
   * at mount, and a stale one would ring the wrong pocket with total confidence.
   */
  const [ringRect, setRingRect] = useState<PocketRect | null>(null);
  /**
   * WHERE THE LAST STEP GOES: under the page tools in the header, pointing up at them.
   *
   * Measured rather than positioned by hand, because that group sits at the right-hand end of a
   * row whose width is the window's and whose contents come and go (the like chip, the select
   * toggle). A hard-coded offset would be right on one screen and wrong on the next.
   */
  const wantRing = walkthrough.step === 'ring';
  /**
   * THE SEEDED VARIANT'S ANCHOR: the Complete tool in the page bar, ringed for step one and the
   * place both callouts hang under. Measured in window coordinates like the pocket ring, a frame
   * late for the same reason, and re-measured on everything that moves the bar.
   */
  const completeRef = useRef<View>(null);
  const [completeRect, setCompleteRect] = useState<PocketRect | null>(null);
  // Where a floating callout's left edge goes: centred on its control, clamped to the window.
  // The window's width less 16 px each side, not 92% of it, which overran the clamp below and left
  // the card 16 px from the left and 15 (at 390) or 13 (at 360) from the right (verify QA 2027-01-01).
  const floatW = Math.min(440, width - Spacing.three * 2);
  const completeLeft = completeRect ? Math.max(Spacing.three, Math.min(completeRect.x + completeRect.width / 2 - floatW / 2, width - floatW - Spacing.three)) : 0;
  const ringLeft = ringRect ? Math.max(Spacing.three, Math.min(ringRect.x - 40, width - floatW - Spacing.three)) : 0;
  const wantComplete = walkthrough.step === 'complete' || walkthrough.step === 'lookalike' || walkthrough.step === 'filled';
  /**
   * THE SEARCH STEP (analytics-studio, 2026-11-05): the first page with an empty pocket (page two
   * of a seeded binder, empty beside page one) comes to the front, its first empty pocket is
   * ringed, and the card search opens aimed at it with the theme's query already typed, so the
   * first self-directed action is one click. Once per mount; the step's own effect reports it.
   */
  const wantSearch = walkthrough.step === 'search';
  // On a narrow screen the card browser is a sheet over the page: the step's line goes in it.
  const searchInSheet = width < 500;
  const searchStarted = useRef(false);
  useEffect(() => {
    if (!wantSearch || searchStarted.current || !binder) return;
    searchStarted.current = true;
    const idx = binder.pages.findIndex((p) => occupiedCells(p).size < p.rows * p.cols);
    if (idx < 0) return;
    const target = binder.pages[idx];
    const taken = occupiedCells(target);
    let cell: { row: number; col: number } | null = null;
    for (let r = 0; r < target.rows && !cell; r += 1) {
      for (let c = 0; c < target.cols && !cell; c += 1) {
        if (!taken.has(`${r},${c}`)) cell = { row: r, col: c };
      }
    }
    if (!cell) return;
    // The box starts empty: the step asks for the Theme button, whose example is the search.
    if (seeded) browseState.cardQuery = '';
    const at = cell;
    const t = setTimeout(() => {
      setPageIndex(idx);
      setPickerCell(at);
      setCardsCollapsed(false);
    }, 80);
    return () => clearTimeout(t);
  }, [wantSearch, binder, seeded]);
  /**
   * THE THEME BUTTON LIT (owner, 2026-11-05: "a focus fade bringing attention to the theme demo
   * button"). The card browser is the shared kit's, which gives no ref to its buttons, so on the
   * web the button is found by its accessible name (the kit labels it "Theme: <word>") and
   * measured on the same short interval as the other anchors. Native has no DOM; the ring on the
   * pocket and the words carry the step there.
   */
  const [themeRect, setThemeRect] = useState<PocketRect | null>(null);
  const [searchBannerRect, setSearchBannerRect] = useState<PocketRect | null>(null);
  useEffect(() => {
    if (!wantSearch || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const measure = () => {
      const el = document.querySelector('[aria-label^="Theme: "]');
      const r = el?.getBoundingClientRect();
      setThemeRect((prev) => sameRect(prev, r && r.width > 0 ? { x: r.left, y: r.top, width: r.width, height: r.height } : null));
      // The callout, wherever it is: floating under the pocket, or inside a phone's sheet.
      const b = document.querySelector('[data-testid="walkthrough-banner"]')?.getBoundingClientRect();
      setSearchBannerRect((prev) => sameRect(prev, b && b.width > 0 ? { x: b.left, y: b.top, width: b.width, height: b.height } : null));
    };
    const t = setTimeout(measure, 120);
    const every = setInterval(measure, 350);
    return () => {
      clearTimeout(t);
      clearInterval(every);
    };
  }, [wantSearch, pickerCell, cardsCollapsed, width]);
  /**
   * THE SHORTCUTS CARD AFTER THE CELEBRATION (owner, 2026-11-05: "if the user continues to edit
   * the binder after closing the modal, pop up the keyboard shortcuts"). Armed when the card
   * closes; the next edit (a card placed, a pocket selected) opens the card once, on a wide web
   * screen, where the shortcuts exist.
   */
  const shortcutsArmed = useRef(false);
  useEffect(() => {
    if (!shortcutsArmed.current) return;
    if (Platform.OS !== 'web' || width < PHONE_MAX_WIDTH) {
      shortcutsArmed.current = false;
      return;
    }
    shortcutsArmed.current = false;
    // After the celebration: the same one-time showing, so a member who closed it never sees it again.
    if (shortcutsTip.seen !== false) return;
    const t = setTimeout(() => {
      // MIC-126: a guest's 2nd Similar selects the pocket AND opens the account sheet (or a member's
      // cap wall). Not this edit, then: stay armed for the next one, so the card never opens beside
      // the sheet and the pocket hint keeps its turn when the sheet closes.
      if (anySheetOpen() || capWallRef.current) {
        shortcutsArmed.current = true;
        return;
      }
      setShortcutsAuto(true);
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the next edit after arming, not every render
  }, [cardCount, selectedSlotId]);
  useEffect(() => {
    if (!wantComplete) return;
    // MEASURED WHILE SHOWN, not once (owner, 2026-11-05: "sometimes it's up top, when the UI to
    // click on is near the bottom"). A measurement taken once goes stale the moment the window
    // scrolls, a picture finishes loading, or a dock opens; the deps below catch some of that and
    // a short interval catches the rest. State only changes when the box does, so the interval
    // costs no renders while nothing moves.
    const measure = () => {
      completeRef.current?.measureInWindow((x, y, w, h) => setCompleteRect((prev) => sameRect(prev, w > 0 ? { x, y, width: w, height: h } : null)));
    };
    const t = setTimeout(measure, 60);
    const every = setInterval(measure, 350);
    return () => {
      clearTimeout(t);
      clearInterval(every);
    };
  }, [wantComplete, walkthrough.step, width, binder?.pages.length, pageIndex, artworkOpen, cardsCollapsed]);
  // Step three points at the card that just landed, so the same measurement serves both: an EMPTY
  // pocket to ring, or the FIRST FILLED one to point at.
  const wantPlaced = walkthrough.step === 'placed';
  const ringPage = binder ? binder.pages[Math.min(pageIndex, binder.pages.length - 1)] : null;
  useEffect(() => {
    if ((!wantRing && !wantPlaced && !wantSearch) || !ringPage) return;
    // EVERYTHING INSIDE THE TIMER, including the decision that there is nothing to ring. A
    // re-measure taken in the same tick as a layout change reads the old box, and setting state
    // straight from an effect body is the pattern the React rules forbid; a frame's delay solves
    // both. Until it fires the render is gated on `wantRing`, so no stale ring is drawn.
    const measure = () => {
      let cell: { row: number; col: number } | null = null;
      if (wantPlaced) {
        const filled = ringPage.slots.find((sl) => sl.type === 'card' && sl.cardId);
        cell = filled ? { row: filled.row, col: filled.col } : null;
      } else {
        const taken = occupiedCells(ringPage);
        for (let r = 0; r < ringPage.rows && !cell; r += 1) {
          for (let c = 0; c < ringPage.cols && !cell; c += 1) {
            if (!taken.has(`${r},${c}`)) cell = { row: r, col: c };
          }
        }
      }
      if (!cell) {
        setRingRect(null);
        return;
      }
      curRef.current?.measureCell(cell.row, cell.col, (r) => setRingRect((prev) => sameRect(prev, r)));
    };
    // A frame late, then on a short interval while the ring shows (see the Complete anchor above):
    // the pocket moves when the window scrolls or the browser docks, and the ring has to follow.
    const t = setTimeout(measure, 60);
    const every = setInterval(measure, 350);
    return () => {
      clearTimeout(t);
      clearInterval(every);
    };
    // Anything that MOVES THE GRID has to re-measure, not just anything that changes the page:
    // adding a page brings in the page strip, which shifts the binder sideways and left a ring
    // hanging over empty space. Page count and index are in here for exactly that.
  }, [wantRing, wantPlaced, wantSearch, ringPage, binder?.pages.length, pageIndex, width, artworkOpen, cardsCollapsed]);

  /**
   * THE GUIDE'S OWN BAND (MIC-126 go-live, Triage QA 2027-01-01). On a desktop the three guide
   * steps hung under the Complete tool over the page title and the top row of cards (step one, and
   * step three once the card browser docked and there was no room beside the page), or stood off to
   * the right of the page (steps two and three). Now every step gets a band IN THE FLOW above the
   * page, as tall as the card: the page yields that height through the same measured chrome the
   * height budget already reads, so the card covers no title, meter or card, and it is centred on
   * the page's own grid whether or not a panel is docked. The card itself still floats (above the
   * walkthrough dim), pinned to the band. The phone keeps its one-line strip.
   */
  // ONLY WHERE THE PAGE CAN GIVE THE HEIGHT UP (verify QA 2027-01-01). Below its floor width the
  // page stops shrinking, so on a short window (1280x600, a sideways phone) the band pushed the page's
  // bottom row, dress bar and hand under the fold. BinderPages reports how much height the page has
  // spare above its floor; the band's own slice is added back when it is up, so the test does not
  // move with the band it decides. No room: the card hangs under the Complete tool as before.
  // GUIDE_BAND_GIVE: what the budget holds below the page that may go under the fold with the band
  // up: the Hand's one-line hint and the padding under it (measured at 1280x800, where a floor-size
  // page, its dress bar and the Hand's row still show whole: spare 126 + 55 = the band's 181).
  const guideBandSpace = completeBannerH + GUIDE_BAND_PAD * 2 - GUIDE_BAND_GIVE;
  const [spareNoBand, setSpareNoBand] = useState<number | null>(null);
  const guideBand =
    GUIDE_V2 && Platform.OS === 'web' && width >= PHONE_MAX_WIDTH && wantComplete && !!walkthrough.copy && spareNoBand !== null && spareNoBand >= guideBandSpace;
  const guideBandRef = useRef<View>(null);
  const [guideSpot, setGuideSpot] = useState<{ top: number; mid: number } | null>(null);
  useEffect(() => {
    if (!guideBand || !ringPage) return;
    const measure = () => {
      guideBandRef.current?.measureInWindow((_x, y) => {
        curRef.current?.measureCell(0, 0, (a) => {
          curRef.current?.measureCell(0, Math.max(0, ringPage.cols - 1), (z) => {
            const next = a && z && Number.isFinite(y) ? { top: Math.round(y), mid: Math.round((a.x + z.x + z.width) / 2) } : null;
            setGuideSpot((prev) => (prev && next && prev.top === next.top && prev.mid === next.mid ? prev : next));
          });
        });
      });
    };
    const t = setTimeout(measure, 60);
    const every = setInterval(measure, 350);
    return () => {
      clearTimeout(t);
      clearInterval(every);
    };
  }, [guideBand, ringPage, binder?.pages.length, pageIndex, width, artworkOpen, cardsCollapsed]);
  const guideLeft = guideSpot ? Math.max(Spacing.three, Math.min(guideSpot.mid - floatW / 2, width - floatW - Spacing.three)) : 0;
  const besideBinder = guideBand && guideSpot ? { top: guideSpot.top + GUIDE_BAND_PAD, left: guideLeft, w: floatW } : null;

  // NO AUTOMATIC DEAL (owner, 2026-11-11: "turn off the AUTO SUGGEST HAND thing ... it shouldnt be
  // constantly running and filling my hand for me"). It dealt into an empty hand on every page
  // turn and after the last card left; now the hand changes only when Suggest or Deal is tapped,
  // or a card is dragged in or out.
  const autoPage = binder ? binder.pages[Math.min(pageIndex, binder.pages.length - 1)] : undefined;
  // THE HAND'S ONE-TAP DEALS (MIC-017 part 2, desktop, members): a free fill straight into the
  // hand, no sheet (data/handDeal). `auto` tries each fill in turn until one finds cards.
  const handMember = store.tier !== 'guest';
  const dealHand = (methods: readonly string[], auto: boolean) => {
    if (!binder || !autoPage) return;
    const room = 24 - (binder.tray?.length ?? 0);
    if (room <= 0) {
      if (!auto) setHandNote('Your hand is full: 24 cards');
      return;
    }
    const have = new Set((binder.tray ?? []).map((s) => s.cardId).filter((id): id is string => !!id));
    const forPage = autoPage;
    const binderId = binder.id;
    setHandDealing(auto ? 'auto' : methods[0]);
    setHandNote(auto ? 'Dealing cards that fit this page…' : null);
    (async () => {
      for (const m of methods) {
        const ids = await dealToHand(m as (typeof HAND_QUICK_DEALS)[number]['key'], forPage, room, have, handLanguages).catch(() => [] as string[]);
        if (!ids.length) continue;
        const n = store.addCardsToTray(binderId, ids);
        track('autofill.run', { method: m, placed: n, guest: false, taste: false, source: 'server', sheet: auto ? 'hand_auto' : 'hand' });
        const label = HAND_QUICK_DEALS.find((q) => q.key === m)?.label.toLowerCase() ?? m;
        setHandNote(`${n} dealt: same ${label}`);
        return;
      }
      setHandNote(auto ? null : 'Nothing found for that; try Suggest');
    })().finally(() => setHandDealing(null));
  };

  // MIC-034: names and descriptions follow the cards while the editor is open.
  useAutoNames(binder, pageIndex, AUTO_NAMES && editing && store.canEdit && !!binder && !binder.isExample && !binder.isDemo);

  // MIC-125: the facts every card on the open page shares (published by BinderGrid), read with the
  // description. Above the early return: it is a hook.
  const pageFacts = usePageFactsLine(binder ? binder.pages[Math.min(pageIndex, binder.pages.length - 1)]?.id : undefined);
  if (!binder) {
    return (
      <ThemedView style={styles.flex}>
        <SafeAreaView style={styles.flex} edges={['top']}>
          <View style={styles.header}>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="link" accessibilityLabel="Back to My Binders">
              {/* SAYS WHERE IT GOES. Called "Close" it read as closing something ON this page —
                  the cards dock, the art dock — and people pressed it and lost the binder they
                  were editing (owner decision 2026-09-09). */}
              <Text style={[styles.headerAction, { color: theme.text }]}>← Back to My Binders</Text>
            </Pressable>
          </View>
          <View style={styles.notFound}>
            <ThemedText type="subtitle">Binder not found</ThemedText>
          </View>
        </SafeAreaView>
      </ThemedView>
    );
  }

  const idx = Math.min(pageIndex, binder.pages.length - 1);
  const page = binder.pages[idx];
  // Usable content width — BinderPages owns the spread/single layout; it just needs the breakpoint.
  // The picker DOCKS beside the binder on a wide screen rather than covering it, so the page has
  // to make room — otherwise the column would sit on top of the very pockets it is filling. The
  // two constants are one decision, so they are imported rather than repeated.
  /**
   * THE PANEL TAKES WHAT THE PAGE DOES NOT WANT.
   *
   * It used to be a fixed 460 whatever the window was — so a 1920 desktop, whose height-fitted page
   * is about 510px wide, kept hundreds of pixels of empty margin either side while the card grid
   * scrolled in a column too narrow for it.
   *
   * `pageNeed` is what the page area wants: the width the page actually settled on (reported up
   * from BinderPages, and decided by HEIGHT, which is what keeps this from being circular), but
   * never less than PEEK_MIN_WIDTH while there are neighbours to peek at — below that the spread
   * collapses to a single page, and trading the spread for a wider panel is the wrong way round.
   */
  const pageNeed = Math.max(pageWidthUsed, binder.pages.length > 1 ? PEEK_MIN_WIDTH : 0);
  // While editing there are always two sides. Each is EITHER a rail (a fixed 34px) or an open
  // panel (elastic), so the rails come off the top of the budget and panelLayout divides what is
  // left between however many are actually open.
  const sidesShown = editing;
  /**
   * A PHONE GETS NO DOCKS (owner, 2026-09-13, Safari on an iPhone). Two 56px rails on a 390pt
   * screen are more than a quarter of it gone before the page is drawn, for panels that could never
   * open beside the page there anyway. So below PHONE_MAX_WIDTH neither side keeps a rail and
   * neither docks: the card browser opens as its sheet when a pocket is tapped, and the art panel
   * opens as its modal from the Art button on the header's tool row.
   */
  const phone = width < PHONE_MAX_WIDTH;
  const cardsWantsPanel = sidesShown && !cardsCollapsed;
  const artWantsPanel = sidesShown && artworkOpen;
  const railCount = sidesShown && !phone ? (cardsWantsPanel ? 0 : 1) + (artWantsPanel ? 0 : 1) : 0;
  const railCost = railCount * CARD_PICKER_RAIL_WIDTH;
  const panelCount = (cardsWantsPanel ? 1 : 0) + (artWantsPanel ? 1 : 0);
  /**
   * A DOCK CAN BE TOLD HOW WIDE TO BE. Zero means nobody has ever dragged this edge, which is every
   * account until it happens, so the automatic split below is unchanged for them.
   *
   * The floor the panels are measured against is a CONSTANT, never `pageNeed`: `pageNeed` contains
   * the page's own measured width, so clamping against it would let a dragged panel squeeze the
   * page, which shrinks the measurement, which lets the panel grow again.
   */
  const pctPx = (pct: number) => (pct > 0 ? Math.round(pct * width) : undefined);
  const pageFloor = binder.pages.length > 1 ? PEEK_MIN_WIDTH : MIN_PAGE_WIDTH;
  const panels = panelLayout({
    availableWidth: width - 32 - railCost,
    pageNeed,
    panels: panelCount,
    // Same order the fits are read in below: the picker first, the artwork panel second.
    desired: [
      ...(cardsWantsPanel ? [pctPx(view.cardsDockPct)] : []),
      ...(artWantsPanel ? [pctPx(view.artDockPct)] : []),
    ],
    pageFloor,
  });
  // Asked for in priority order, and panelLayout keeps the earlier ones docked when only some fit.
  // The picker goes first because it is the one you just asked for by tapping a pocket; the artwork
  // panel is a standing choice and survives a spell as a modal better.
  let fitIdx = 0;
  const pickerFit = cardsWantsPanel ? panels.fits[fitIdx++] : 'modal';
  const artworkFit = artWantsPanel ? panels.fits[fitIdx++] : 'modal';
  /**
   * WHETHER IT DOCKS IS DECIDED HERE, not in the panel.
   *
   * It used to be a width breakpoint on each side — the screen checked one thing and the picker
   * checked another, and they disagreed on the Artwork tab: the screen shaved 460px off the page's
   * budget while the picker rendered as a full-screen sheet. There is one answer now, it comes from
   * the arithmetic that also decides the width, and the panel is told it.
   */
  const pickerDocked = sidesShown && !phone && (cardsWantsPanel ? pickerFit === 'docked' : true);
  const artworkDocked = sidesShown && !phone && (artWantsPanel ? artworkFit === 'docked' : true);
  // A side that is not open, or is open but too narrow to dock, still holds its rail.
  // Per side now, not one shared number: the two can be dragged to different widths.
  let widthIdx = 0;
  const pickerWidth =
    cardsWantsPanel && pickerFit === 'docked' ? panels.widths[widthIdx++] : CARD_PICKER_RAIL_WIDTH;
  const artworkWidth =
    artWantsPanel && artworkFit === 'docked' ? panels.widths[widthIdx++] : CARD_PICKER_RAIL_WIDTH;
  // MIC-017 phone-nav: the phone editor's page runs (nearly) edge to edge (owner, 2026-11-10).
  const phoneFull = PHONE_NAV && phone && editing;
  const available =
    width - (phoneFull ? 8 : 32) - (pickerDocked ? pickerWidth : 0) - (artworkDocked ? artworkWidth : 0);

  /**
   * WHAT A DRAGGED EDGE IS ALLOWED TO REACH, and what it stores.
   *
   * Stored as a FRACTION of the window, because the choice travels to a different monitor: "about a
   * third" survives that and "620px" does not. The stored value is never the clamped one — a window
   * too narrow to honour a choice must not quietly erase it — so widening the window brings the
   * original back whole.
   *
   * The live ceiling subtracts the page's floor and the other dock, so the edge under the finger
   * physically cannot reach the binder even before the layout gets a say.
   */
  const dockCeiling = (otherWidth: number) =>
    Math.max(
      PANEL_MIN_WIDTH,
      Math.min(
        PANEL_MAX_WIDTH,
        Math.round(DOCK_PCT_MAX * width),
        width - 32 - railCost - pageFloor - PANEL_GAP - otherWidth,
      ),
    );
  const commitDock = (key: 'cardsDockPct' | 'artDockPct') => (px: number) =>
    view.setPref(key, Math.min(Math.max(px / width, PANEL_MIN_WIDTH / width), DOCK_PCT_MAX));
  // Two taps hands the width back to the layout — 0 is already the "never dragged" sentinel.
  const resetDock = (key: 'cardsDockPct' | 'artDockPct') => () => view.setPref(key, 0);
  // prev/next are kept here for the cross-page drag hit-test (resolveSpreadHit below); the spread
  // layout that shows them lives in BinderPages.
  const prevPage = idx > 0 ? binder.pages[idx - 1] : null;
  const nextPage = idx < binder.pages.length - 1 ? binder.pages[idx + 1] : null;
  const slotAtCell = pickerCell
    ? (page.slots.find((s) => s.row === pickerCell.row && s.col === pickerCell.col) ?? null)
    : null;

  // The slice currently being placed (dragged wins over armed) and the pockets it may drop
  // into — computed for EVERY page in the visible spread (current + prev/next neighbours or the
  // double-sided partner), so all reachable pockets light up, not just the active page's.
  const activeSlice = dragSlice ?? armedSlice;
  const sliceTargets = (pg: DemoPage | null, pgIndex: number) =>
    activeSlice && pg ? computeDropTargets(activeSlice, pg, pgIndex) : undefined;
  const dropTargets = sliceTargets(page, idx);
  const prevDropTargets = sliceTargets(prevPage, idx - 1);
  const nextDropTargets = sliceTargets(nextPage, idx + 1);

  // Drop a saved slice into a pocket of any visible page, re-checking side-load physics and
  // occupancy (matches the highlighted targets). Placing keeps the slice in the tray, so it can
  // fill more pockets.
  const placeSliceOnPage = (slice: SavedSlice, pg: DemoPage, pgIndex: number, row: number, col: number) => {
    // PRIVATE art (pulled from a URL, or any non-bucket hotlink) can never enter a shared binder —
    // deny, don't silently drop.
    if (binder.isPublic && isPrivateArt(slice.attribution, slice.imageUrl)) {
      showToast('This is a shared binder, private art (added from a link) can’t go in it. Upload your own art instead.', true);
      return;
    }
    if (row + slice.rs > pg.rows || col + slice.cs > pg.cols) {
      showToast('That slice doesn’t fit there.');
      return;
    }
    const occupied = new Set(pg.slots.flatMap((s) => slotCells(s)));
    for (let i = 0; i < slice.rs; i += 1)
      for (let j = 0; j < slice.cs; j += 1)
        if (occupied.has(`${row + i},${col + j}`)) {
          showToast('That pocket is already filled.');
          return;
        }
    store.placeArtPanels(binder.id, pg.id, row, col, [
      {
        r: 0,
        c: 0,
        rs: slice.rs,
        cs: slice.cs,
        imageUrl: slice.imageUrl,
        crop: slice.crop ?? { x: 0, y: 0, w: 1, h: 1 },
        fit: slice.fit ?? 'cover',
        transform: slice.transform,
        attribution: slice.attribution,
      },
    ]);
    // ARMING ENDS WHEN THE SLICE LANDS. It never did, so after tap-placing a slice every later
    // pocket tap placed ANOTHER copy of the same art instead of opening the picker — the binder
    // filling with one picture, with nothing on screen explaining why. The refusals above return
    // before this and leave it armed, which is right: you did not place it, so you are still
    // holding it.
    setArmedSlice(null);
  };
  const placeSliceAt = (slice: SavedSlice, row: number, col: number) =>
    placeSliceOnPage(slice, page, idx, row, col);
  const handleSliceDragStart = (slice: SavedSlice) => {
    // Fresh bounds for every visible grid before the drop hit-test (scroll-safe) — a tray slice
    // can land on the neighbours too.
    prevRef.current?.remeasure();
    curRef.current?.remeasure();
    nextRef.current?.remeasure();
    setArmedSlice(null);
    setDragSlice(slice);
  };
  const handleSliceDrop = (slice: SavedSlice, windowX: number, windowY: number) => {
    setDragSlice(null);
    const hit = resolveSpreadHit(windowX, windowY);
    if (hit) {
      const pgIndex = binder.pages.findIndex((p) => p.id === hit.pageId);
      if (pgIndex < 0) return;
      placeSliceOnPage(slice, binder.pages[pgIndex], pgIndex, hit.row, hit.col);
      return;
    }
    // NOT A POCKET. If a cover surface is being decorated and the drop landed on it, the piece
    // becomes a decoration where it was dropped — the same ghost, the same gesture, a different
    // destination. Measured at drop time, because the surface's window rect moves with the scroll.
    const ctx = coverCtx;
    if (!ctx) return;
    void ctx.measureSurface().then((r) => {
      if (!r || windowX < r.x || windowY < r.y || windowX > r.x + r.width || windowY > r.y + r.height) return;
      const items = ctx.cover.surfaces?.[ctx.surface] ?? [];
      const d = { ...sliceToDecoration(slice), x: (windowX - r.x) / r.width, y: (windowY - r.y) / r.height };
      const next = addDecoration(items, d);
      if (next === items) {
        showToast(`This surface already holds ${MAX_DECORATIONS_PER_SURFACE} — remove one first.`);
        return;
      }
      ctx.onChange(withSurface(ctx.cover, ctx.surface, next));
      ctx.onSelect(d.id);
    });
  };
  // Removing a tray slice also clears its placed copies everywhere (same content signature).
  // If any exist, confirm first — this reaches into other binders, not just the open one.
  const handleRemoveSlice = (slice: SavedSlice) => {
    const sig = sliceSignature(slice);
    const placed = store.userBinders.reduce(
      (n, b) =>
        n +
        b.pages.reduce(
          (m, p) =>
            m +
            p.slots.filter((s) => s.type === 'artwork' && !!s.imageUrl && slotSignature(s) === sig)
              .length,
          0,
        ),
      0,
    );
    if (placed === 0) {
      removeSavedSlice(slice.id);
      quietToast('Slice removed from your tray', true);
      return;
    }
    setConfirm({
      title: 'Delete this slice?',
      message: `This piece fills ${placed} pocket${placed === 1 ? '' : 's'} across your binders. Deleting it clears ${placed === 1 ? 'that pocket' : 'those pockets'} too.`,
      confirmLabel: 'Delete slice',
      destructive: true,
      onConfirm: () => {
        const cleared = store.removeArtworkBySignature(sig);
        removeSavedSlice(slice.id);
        showToast(`Slice deleted, ${cleared} pocket${cleared === 1 ? '' : 's'} cleared`, true);
      },
    });
  };

  /** The studio's Place on page. True when the studio can close: the art is on the page or in the tray. */
  const placeStudioPieces = (pieces: StudioPiece[]): boolean => {
    const first = pieces[0]?.slice;
    if (!first) return false;
    // RE-FRAMING A PLACED POCKET: one piece goes back into the pocket it came from, same place,
    // same span, new window. A cut of several pieces falls through and is placed as new art.
    const editing = studio?.editSlotId ? page.slots.find((s) => s.id === studio.editSlotId) : undefined;
    if (editing && pieces.length === 1) {
      if (binder.isPublic && isPrivateArt(first.attribution, first.imageUrl)) {
        showToast('This is a shared binder, private art (added from a link) can’t go in it. Upload your own art instead.', true);
        return false;
      }
      store.setSlotArt(binder.id, page.id, editing.id, {
        imageUrl: first.imageUrl,
        imageCrop: first.crop ?? { x: 0, y: 0, w: 1, h: 1 },
        imageFit: first.fit ?? 'cover',
        imageTransform: first.transform,
        attribution: first.attribution,
      });
      setStudio(null);
      showToast('Pocket updated.', true);
      return true;
    }
    if (artCapBlocks(pieces.length)) return false;
    if (binder.isPublic && isPrivateArt(first.attribution, first.imageUrl)) {
      showToast('This is a shared binder, private art (added from a link) can’t go in it. Upload your own art instead.', true);
      return false;
    }
    const spanR = Math.max(...pieces.map((p) => p.r + p.slice.rs));
    const spanC = Math.max(...pieces.map((p) => p.c + p.slice.cs));
    const occupied = new Set(page.slots.flatMap((s) => slotCells(s)));
    const free = (row: number, col: number) => {
      if (row + spanR > page.rows || col + spanC > page.cols) return false;
      for (const p of pieces)
        for (let i = 0; i < p.slice.rs; i += 1)
          for (let j = 0; j < p.slice.cs; j += 1)
            if (occupied.has(`${row + p.r + i},${col + p.c + j}`)) return false;
      return true;
    };
    const wanted = pickerCell ?? { row: 0, col: 0 };
    const at = free(wanted.row, wanted.col) ? wanted : firstFreePlacement(page, spanR, spanC);
    if (!at || !free(at.row, at.col)) {
      addSavedSlices(pieces.map((p) => p.slice));
      showToast(`No room on this page for ${pieces.length === 1 ? 'that piece' : 'that cut'}. Saved to your tray instead.`);
      setStudio(null);
      return true;
    }
    store.placeArtPanels(
      binder.id,
      page.id,
      at.row,
      at.col,
      pieces.map((p) => ({
        r: p.r,
        c: p.c,
        rs: p.slice.rs,
        cs: p.slice.cs,
        imageUrl: p.slice.imageUrl,
        crop: p.slice.crop ?? { x: 0, y: 0, w: 1, h: 1 },
        fit: p.slice.fit ?? 'cover',
        transform: p.slice.transform,
        attribution: p.slice.attribution,
      })),
    );
    // The tray mirrors every placed piece (savedSlices sync imports it), so keep it in step now.
    addSavedSlices(pieces.map((p) => p.slice));
    setStudio(null);
    showToast(pieces.length === 1 ? 'Art placed. Drag its corner to make it bigger.' : `${pieces.length} pieces placed.`, true);
    return true;
  };

  // Open the studio (Advanced editing), with a picture when one was already chosen.
  const openStudioForPage = (imageUrl?: string) =>
    setStudio({ rows: page.rows, cols: page.cols, row: 0, col: 0, imageUrl });
  const openAddArt = () => setAddArtOpen(true);
  /** Edit on an art pocket's toolbar: the studio, on this pocket's picture, framed as placed. */
  const editSelectedArt = () => {
    if (!selectedSlot || selectedSlot.type !== 'artwork' || !selectedSlot.imageUrl) return;
    setStudio({
      rows: page.rows,
      cols: page.cols,
      row: selectedSlot.row,
      col: selectedSlot.col,
      imageUrl: selectedSlot.imageUrl,
      editSlotId: selectedSlot.id,
      initial: { crop: selectedSlot.imageCrop, transform: selectedSlot.imageTransform, fit: selectedSlot.imageFit },
    });
    setSelectedSlotId(null);
  };
  /** The Add art sheet chose a picture: one whole piece, seated where the studio would seat it. */
  const placeQuickArt = (imageUrl: string, attribution: ArtAttribution) => {
    if (placePictureInsert(imageUrl, attribution, 1, 1)) setAddArtOpen(false);
  };
  /**
   * A PICTURE INSERT (owner, 2026-11-03): the Inserts tab's upload or artist piece, at the shape
   * the tab chose. The same path as Add art, so the cap, the shared-binder rights check, the
   * credit and the tray mirror all apply; side-load physics splits an illegal footprint.
   */
  const placePictureInsert = (imageUrl: string, attribution: ArtAttribution, rs: number, cs: number): boolean => {
    const slice: SavedSlice = {
      id: uuidv4(),
      imageUrl,
      crop: null,
      fit: 'cover',
      rs,
      cs,
      groupId: uid('slicegrp'),
      label: domainOf(imageUrl),
      attribution,
    };
    return placeStudioPieces([{ r: 0, c: 0, slice }]);
  };
  // What the free-photo search starts on: the page's cards, by id.
  const pageCardIds = page.slots.flatMap((s) => (s.cardId ? [s.cardId] : []));

  // Example binders are read-only: they can't be edited in place, only duplicated into the
  // user's own binders (where the copy is fully editable). Demo binders (the "Try it out!"
  // showcase) are likewise read-only and not shareable — canEdit gates both the edit toggle and
  // the share button, so a demo binder can only be viewed or deleted.
  //
  // store.canEdit joins them for a different reason: another tab of this browser holds the
  // editing lease, so nothing saved here would stick. Offering an Edit button that quietly
  // discards the work would be worse than not offering one.
  const canEdit = !binder.isExample && !binder.isDemo && store.canEdit && !contestLocked;


  const handleDuplicate = () => {
    // The server refuses pages past the cap at insert, so a copy with too many would half-save
    // and show the banner (owner, 2026-09-17). Say so first.
    if (!store.pagesFit(binder.pages.length)) {
      pageLimitHit();
      return;
    }
    const copy = store.duplicateBinder(binder.id);
    if (copy) {
      onOpenBinder?.(copy.id);
      return;
    }
    // The store refuses past the binder cap. This used to be a bare toast with no event, which is
    // exactly the drift useCapGate exists to stop: a wall that a user meets and the stream cannot
    // see. Through the gate it gets the same dialog-then-toast pacing and the same impression as
    // every other binder cap.
    capGate.hit({
      limit: 'binders',
      surface: 'binder_editor',
      isGuest: store.tier === 'guest',
      title: 'You are at your binder limit',
      message: binderLimitMessage(store.tier, store.limits),
      trialMessage: binderTrialMessage(store.limits),
      tier: store.tier,
      used: store.binderCount,
      cap: store.limits.binders,
    });
  };

  // Structural page edits re-space the binder with blank pages when folded 1×2 art would land
  // on the wrong side of the spine (see binderPhysics.requiredPageSide) — say so in the toast.
  const parityNote = (base: string, blanks: number | undefined) =>
    blanks
      ? `${base}. ${blanks > 1 ? 'Blank pages were' : 'A blank page was'} added so folded art stays on its pocket pairs.`
      : base;

  // A new page at the end: the `+ Page` button and the N key (owner, 2026-10-12). The "insert an
  // empty page after this one" button that sat beside it was removed the same day: two ways to add
  // a page, one of them a bare arrow glyph, read as one feature twice. store.insertPage remains for
  // the day it is wanted again.
  const handleAddPage = () => {
    if (store.pageLimitReached(binder.id)) {
      pageLimitHit();
      return;
    }
    store.addPage(binder.id);
  };

  /**
   * Send the current page to another binder. `move` also removes it here, so the page ends up in
   * exactly one binder; a plain send leaves this one untouched. Every refusal the store can
   * return is explained in a toast rather than failing silently.
   */
  const handleSendPage = (toBinderId: string, move: boolean) => {
    setSendPageOpen(false);
    const target = store.getBinder(toBinderId);
    const result = store.sendPageToBinder(binder.id, page.id, toBinderId, { move });
    if (result.status !== 'ok') {
      // A full target is the page cap like any other, so it gets the same prominent tone and
      // route out rather than being flattened into the generic "couldn't send" line.
      if (result.status === 'target-full') pageLimitHit();
      else {
        showToast(
          result.status === 'size-mismatch'
            ? `“${target?.title ?? 'That binder'}” uses a different pocket layout, so this page won’t fit.`
            : result.status === 'last-page'
              ? 'This is the binder’s only page. Send a copy instead of moving it.'
              : 'Could not send that page.',
        );
      }
      return;
    }
    if (move) {
      setSelectedSlotId(null);
      setPageIndex(0);
    }
    showToast(
      parityNote(
        `Page ${move ? 'moved' : 'copied'} to “${target?.title ?? 'binder'}”`,
        result.blanksInserted,
      ),
    );
  };

  const selectedSlot = selectedSlotId
    ? (page.slots.find((s) => s.id === selectedSlotId) ?? null)
    : null;
  // The phone's pocket sheet is up: the grid's bar is off and the pocket hint lives in the sheet.
  const phoneSheetShown = phone && editing && canEdit && !!selectedSlot && !moving;
  /**
   * ON A PHONE, ONE LINE (MIC-126 phone QA, 2026-12-31): with the pocket tray up, the full guide
   * card covered the tray and the Similar button it names; at the look-alike step it hid a third of
   * the cards it asks to tap. Then it is a one-line strip just above the tray or the tool bar.
   * The account ask keeps its full card when no tray is up (the owner accepts it over the page).
   */
  const slimGuide = GUIDE_V2 && phone && (phoneSheetShown || walkthrough.step === 'lookalike');
  /**
   * THE TOAST CLEARS THE GUIDE (Triage QA 2027-01-01, MIC-126): on a phone the guide card or strip
   * floats just above the tool bar (or the pocket tray), which is where the toast lands too, so
   * "Filled 6 pockets · Undo" covered step 2 of 3 for its five seconds. While the guide is down
   * there the toast sits 8 px above it instead, its Undo still one tap away. Layout only, for everyone.
   */
  const phoneGuideTop =
    phone && editing && canEdit && wantComplete && completeRect && walkthrough.copy && !guideBand
      ? slimGuide
        ? windowH - phoneBarH - (phoneSheetShown ? pocketSheetH : 0) - completeBannerH - 6
        : completeRect.y >= windowH / 2
          ? completeRect.y - completeBannerH - 4
          : null
      : null;
  // Toast's bottom is 28 + inset: 28 + (windowH - top - 20) puts its lower edge 8 px above the guide.
  const toastInset =
    phone && editing && canEdit
      ? Math.max(phoneBarH + (phoneSheetShown ? pocketSheetH : 0), phoneGuideTop != null ? windowH - phoneGuideTop - 20 : 0)
      : !editing
        ? VIEW_DOCK_CLEAR
        : 0;

  /**
   * DELETE THIS PAGE. Today: a confirm, then the delete and an Undo toast. On the one modal shell
   * (MIC-086, 'dev'): the delete is one Undo away, so it happens at once and the toast offers Undo
   * ("Undo over are-you-sure"). Deleting a whole binder keeps its typed confirm.
   */
  const askDeletePage = () => {
    const del = () => {
      const result = store.removePage(binder.id, page.id);
      changePage(0);
      showToast(parityNote(MODAL_SHELL ? `Page ${idx + 1} deleted` : 'Page deleted', result?.blanksInserted), true);
    };
    if (MODAL_SHELL) {
      del();
      return;
    }
    setConfirm({ title: 'Delete this page?', message: 'The page and everything on it will be removed.', confirmLabel: 'Delete page', destructive: true, onConfirm: del });
  };
  const showToast = (message: string, withUndo = false) => {
    toastId.current += 1;
    setToast(
      withUndo
        ? { id: toastId.current, message, actionLabel: 'Undo', onAction: store.undo }
        : { id: toastId.current, message },
    );
  };

  // PHONE: no toast for an ordinary edit (a card placed, moved, removed, to or from the tray or
  // hand). They covered the page while up, and Undo now sits in the bottom bar (owner, 2026-11-10).
  // Errors and bigger results still use showToast.
  const quietToast = (message: string, withUndo = false) => {
    if (PHONE_NAV && phone) return;
    showToast(message, withUndo);
  };

  const clearMulti = () => setMultiIds((cur) => (cur.size ? new Set() : cur));


  // Change page and drop any pocket selection (selection is per-page).
  //
  // THE PICKER'S AIM IS PER-PAGE TOO, and it was not being dropped. `pickerCell` is a bare
  // {row, col} with no page identity, and the same row/col exists on every page, so turning the
  // page left the browser aimed at the SAME CELL ON THE NEW PAGE. Picking a card then wrote
  // there, over whatever was already in it (store.upsertSlot merges onto the occupant). The
  // owner's "clicking a pocket targets another" is this: the aim followed the page, not the
  // pocket. Turning the page now un-aims, which is also what the ring on screen implies.
  const changePage = (i: number) => {
    setSelectedSlotId(null);
    const next = Math.max(0, Math.min(i, binder.pages.length - 1));
    const aim = pocketAim.current;
    if (aim && aim.page === next) pocketAim.current = null;
    setPickerCell(aim && aim.page === next ? aim.cell : null);
    clearMulti();
    setPageIndex(next);
  };

  /**
   * Aim the picker at a pocket AND bring the cards side forward.
   *
   * THE TWO HALVES BELONG TOGETHER. `setPickerCell` only says which pocket the picker is for; the
   * cards side spends most of its life collapsed to a 34px rail, so aiming it without this reads
   * as the button doing nothing at all. Every path that aims the picker goes through here, because
   * the ones that did it by hand kept forgetting the second line — Replace, "Find similar to all"
   * and a tap on the facing page each shipped without it.
   */
  const openPickerAt = (cell: { row: number; col: number }) => {
    setPickerCell(cell);
    setCardsCollapsed(false);
  };

  const closePicker = () => {
    setPickerCell(null);
    setPickToHand(false);
    setSimilarSeed(null); // consume the one-shot seed so a later normal open doesn't re-run it
    // THE COLOUR SEED TOO (owner, 2026-11-06, phone): it stayed set after Colors, and the sheet
    // remounts the browser on every open, so Replace kept reopening the colour picker. And an
    // eyedropper armed inside a sheet that has since gone would swallow the next card tap.
    setPaletteSeed(null);
    cancelEyedropper();
    // "Done" on the cards panel folds it back to its rail rather than removing it. The panel is a
    // permanent side of the editor now; closing it means putting it away, not making it vanish.
    setCardsCollapsed(true);
  };

  // Tapping a filled pocket selects it (for the action bar + resize handle); tapping an empty
  // pocket opens the picker to add. Ctrl/Cmd-click instead toggles the pocket in a multi-selection
  // (seeding from any single selection so it extends). Selecting never opens the sheet.
  /**
   * THE EYEDROPPER GETS THE TAP FIRST.
   *
   * Same shape as `armedSlice` above — arm somewhere, and the next relevant tap means something
   * else until it is consumed — except the dropper is armed from a sheet that has to CLOSE to let
   * you reach these pockets, so its armed flag lives in lib/eyedropper rather than in this
   * component's state. Only a real card can hand over a palette: artwork and insert pockets fall
   * through and behave normally.
   */
  const takeColourFrom = (slot: DemoSlot): boolean =>
    slot.type === 'card' ? pickWithEyedropper(slot.cardId) : false;

  const handleSelectSlot = (slot: DemoSlot) => {
    if (landMove(page, slot.row, slot.col)) return;
    if (takeColourFrom(slot)) return;
    if (shiftHeld.current && Platform.OS === 'web') {
      // A RANGE in reading order, from the last pocket clicked (or the selected one) to this one.
      const anchorId = pocketAnchor.current ?? selectedSlotId;
      const order = [...page.slots].sort((a, b) => a.row - b.row || a.col - b.col);
      const ai = order.findIndex((x) => x.id === anchorId);
      const bi = order.findIndex((x) => x.id === slot.id);
      setMultiIds((cur) => {
        const next = new Set(cur);
        if (ai < 0) next.add(slot.id);
        else for (const x of order.slice(Math.min(ai, bi), Math.max(ai, bi) + 1)) next.add(x.id);
        return next;
      });
      setSelectedSlotId(null);
      return;
    }
    if (modifierHeld.current || selectMode) {
      setMultiIds((cur) => {
        const next = new Set(cur);
        if (next.size === 0 && selectedSlotId) next.add(selectedSlotId);
        if (next.has(slot.id)) next.delete(slot.id);
        else next.add(slot.id);
        return next;
      });
      pocketAnchor.current = slot.id;
      setSelectedSlotId(null);
      return;
    }
    pocketAnchor.current = slot.id;
    clearMulti();
    setSelectedSlotId(slot.id);
    // RE-AIM. Tapping a FILLED pocket never called setPickerCell, so with the browser aimed at
    // one cell you could click pocket after pocket and every card you picked still landed on the
    // first one: "I can't get it to change targets", exactly. Only an empty pocket re-aimed it,
    // and only the toolbar's Replace button re-aimed it onto a filled one.
    //
    // Guarded on the picker already being aimed, so this changes nothing when the browser is not
    // pointed anywhere: selecting a pocket to use its toolbar does not silently arm a placement.
    if (pickerCell) setPickerCell({ row: slot.row, col: slot.col });
  };
  const handleAddCell = (row: number, col: number) => {
    if (landMove(page, row, col)) return;
    // A slice armed from the tray drops here instead of opening the picker (tap-to-place).
    if (armedSlice) {
      placeSliceAt(armedSlice, row, col);
      return;
    }
    setSelectedSlotId(null);
    clearMulti();
    // The picker points at ONE pocket, so tap-to-select has to stand down with it. Left armed it
    // is a mode whose selection the next pocket tap wipes, under a "Selecting" pill with no toggle
    // beside it to turn off.
    setSelectMode(false);
    // The cards side comes forward for the pocket you just tapped — it is a rail the rest of the
    // time, not absent, so this is an expand rather than an appearance.
    openPickerAt({ row, col });
  };

  // Drag-to-resize commit: re-place the slot at its fixed top-left with the new footprint. Any
  // shape goes (owner, 2026-09-17); the print sheet says what a real pocket makes of it.
  const handleResizeSlot = (row: number, col: number, rowSpan: number, colSpan: number) => {
    store.upsertSlot(binder.id, page.id, { row, col, rowSpan, colSpan });
  };

  // The next empty pocket in reading order, treating the just-placed footprint as filled.
  const nextEmptyCell = (r: number, c: number, fr: number, fc: number) => {
    const occ = occupiedCells(page);
    for (let i = 0; i < fr; i += 1) for (let j = 0; j < fc; j += 1) occ.add(`${r + i},${c + j}`);
    for (let rr = 0; rr < page.rows; rr += 1) {
      for (let cc = 0; cc < page.cols; cc += 1) {
        if (!occ.has(`${rr},${cc}`)) return { row: rr, col: cc };
      }
    }
    return null;
  };

  // Placing a card: its footprint comes from its real-world kind (standard 1×1, jumbo 2×2),
  // so a piece's shape always matches its pocket. In "keep adding" mode the sheet stays open
  // and advances to the next empty pocket until the page is full. The browser passes the full
  // card along; for guests (no catalog → resolveCard misses) that carried kind is what keeps a
  // jumbo landing as 2×2 instead of collapsing to 1×1.
  /** Place the card, then keep the picker moving. Both answers to "which copy?" land here. */
  // Which path of the picker produced this pick, read from the kit's browse state at the moment of
  // placing (the kit has no onSearch / onSetChange callbacks). Fixed enum: see CardAddVia.
  const pickVia = (): CardAddVia => {
    const s = browseState;
    if (s.similarTo?.ids?.length) return 'browse_similar';
    if (s.themeFrame || (s.themeTypes?.length ?? 0) > 0) return 'browse_theme';
    if (s.cardQuery?.trim()) return 'browse_search';
    if (s.setId || s.seriesId) return 'browse_set';
    return 'browse_all';
  };

  const placeCardInPocket = (
    cardId: string,
    row: number,
    col: number,
    rows: number,
    cols: number,
    sourceEntryId: string | undefined,
    cardName?: string,
    note?: string,
  ) => {
    // Occupied before the write: the toast says "swapped", and the store tags card.add the same.
    const swapped = page.slots.some((s) => s.row === row && s.col === col && (s.type !== 'card' || s.cardId !== cardId));
    store.upsertSlot(
      binder.id,
      page.id,
      {
        row,
        col,
        cardId,
        type: 'card',
        rowSpan: rows,
        colSpan: cols,
        sourceEntryId,
      },
      pickVia(),
    );
    // On to the next empty pocket that fits. When the page has none left the browser stays open
    // on the pocket just filled: there is nowhere to advance to, and closing it here would be the
    // same unasked-for disappearance the old toggle's off state caused.
    const next = nextEmptyCell(row, col, rows, cols);
    if (next) setPickerCell(next);
    else {
      // THE PAGE IS NOW FULL (MIC-118, browse-dock-d-01). The browser stays aimed at this pocket,
      // but as a fresh object marked spent, so the next quick add says the page is full instead of
      // silently replacing the card just placed. A tap on any pocket aims anew and clears it.
      const stay = { row, col };
      spentAim.current = stay;
      setPickerCell(stay);
    }
    // SAY WHERE IT WENT (owner, 2026-10-30: "fire a toast on card add or swap to pocket on
    // mobile"). On a phone the card sheet covers the page, so a placed card changed nothing anyone
    // could see; the Reddit lane saw 4 phones open the browser and 1 place a card. The toast sits
    // above every modal (TopLayer), names the card and the pocket, says add or swap, says where
    // the next pick goes, and carries Undo. Phones only: on a wide screen the pocket is in view.
    // The name comes from the caller: a guest has no catalog, so resolveCard misses for them.
    if (phone || note) {
      const name = cardName ?? resolveCard(cardId)?.name ?? 'Card';
      // Two words (owner, 2026-10-30: "on phone just: Pikachu added"). The pocket number and the
      // next pocket went: the sheet already advances to the next pocket on its own.
      quietToast(phone ? `${name} ${swapped ? 'swapped' : 'added'}${note ?? ''}` : note!, true);
    }
  };

  // Whether the user owns ANY copy of this card, placed or not - the line between "aspirational
  // by choice" (never warn) and "ran out of free copies" (say so).
  const ownsCard = (cardId: string) => !!ownedCopies?.some((c) => c.cardId === cardId);

  /**
   * The finish to badge a pocket with, or undefined for no chip.
   *
   * Keyed off THE LOOKUP SUCCEEDING, never off `slot.sourceEntryId` merely being present: that
   * stamp is persisted and handed to every viewer, so on someone else's binder it is an opaque id
   * that joins to nothing here. A pocket whose copy sits in an archived collection also resolves
   * to nothing, and quietly showing no chip is the right answer in both cases.
   */
  const variantOf = (slot: DemoSlot): string | undefined => {
    if (!slot.cardId) return undefined;
    const owned = slot.sourceEntryId ? entryById.get(slot.sourceEntryId)?.variant : undefined;
    return effectiveFinish(slot.finish, owned, priceSummary?.[slot.cardId]?.variants);
  };

  /**
   * Tapping the finish chip.
   *
   * TWO DIFFERENT ACTS WEAR THE SAME CHIP, and they are not equally consequential. On a pocket
   * that claims an owned copy, the finish is a fact about a card someone physically has: it edits
   * the collection, it reaches the phone, and it keeps its confirmation. On every other pocket it
   * is a property of the pocket — cheap, private, instantly reversible — so it cycles on the tap
   * with no ceremony, which is what makes marking up a page of reverse holos bearable.
   */
  /** A pocket whose card could be more than one finish, and has not been told which. */
  const finishAskable = (slot: DemoSlot): boolean =>
    !!slot.cardId && finishIsAskable(priceSummary?.[slot.cardId]?.variants);

  const onFinishPress = (slot: DemoSlot) => {
    if (!slot.cardId) return;
    if (slot.sourceEntryId && entryById.get(slot.sourceEntryId)) {
      openVariantPicker(slot);
      return;
    }
    if (!store.canEdit) {
      showToast('Editing is open in another tab, so changes are paused here');
      return;
    }
    const priced = priceSummary?.[slot.cardId]?.variants;
    const next = nextFinish(variantOf(slot), priced);
    if (!next) {
      // Said plainly rather than by doing nothing: a chip that ignores a tap reads as broken.
      showToast(`${resolveCard(slot.cardId)?.name ?? 'This card'} was only printed one way`);
      return;
    }
    store.setSlotFinish(binder.id, page.id, slot.id, next);
  };

  /**
   * Tapping the owned mark (owner, 2026-10-26): one copy in or out of the michi-marked portfolio
   * (collectionRepo.markOwned). The tick itself follows the `user_cards` realtime feed, so nothing
   * is set optimistically here; the toast says what happened, and why a tick stayed lit.
   */
  // MIC-041: one tap moves the circle one step, NO > WANT > OWNED > TRADE > NO (collectionLists).
  // Guests have no lists to keep, so for them it stays the old owned on/off.
  const onOwnedPress = (slot: DemoSlot, ownedSet: ReadonlySet<string>) => {
    if (!slot.cardId || !user) return;
    const cardId = slot.cardId;
    if (owningBusy.has(cardId)) return;
    owningBusy.add(cardId);
    const name = resolveCard(cardId)?.name ?? 'This card';
    // From what the pocket SHOWS (a pending tap included), to the next state, drawn at once.
    const shown = applyPending(ownedSet, lists.wantedIds, tradeCardIds, pendingMarks);
    const from = pocketStateOf(cardId, shown.owned, shown.wanted, shown.traded);
    const owned = from === 'owned' || from === 'trade';
    const target: PocketState = user.is_anonymous ? (owned ? 'no' : 'owned') : nextPocketState(from);
    const steps: PocketStep[] = user.is_anonymous ? [{ kind: owned ? 'unmarkOwned' : 'markOwned' }] : stepsFor(from);
    setPendingMarks((m) => new Map(m).set(cardId, target));
    // Never stuck: if the feed never confirms, the real state shows again after 10 seconds.
    setTimeout(() => dropPending(cardId, target), 10000);
    (async () => {
      try {
        let said = '';
        for (const step of steps) {
          if (step.kind === 'addWant') {
            await lists.addWant([cardId]);
            said = `${name} added to your Want list`;
          } else if (step.kind === 'removeWant') {
            await lists.removeWant(cardId);
          } else if (step.kind === 'markOwned') {
            await markOwned(cardId);
            said = `${name} marked as owned`;
          } else if (step.kind === 'markTrade') {
            const copy = tradeCopyFor(cardId, slot.sourceEntryId, ownedCopies ?? []);
            if (!copy) {
              dropPending(cardId);
              refreshAllOwnedCopies();
              said = `${name} is still loading, try again in a moment`;
              break;
            }
            await lists.markTrade(copy.entryId);
            said = `${name} marked for trade`;
          } else if (step.kind === 'unmarkTrade') {
            const ids = (ownedCopies ?? []).filter((c) => c.cardId === cardId).map((c) => c.entryId);
            await lists.unmarkTrade(ids);
            said = `${name} is no longer for trade`;
          } else {
            const r = await unmarkOwned(cardId);
            // Still owned through a tcgscan portfolio: the target cannot happen, show the truth.
            if (r !== 'removed') dropPending(cardId);
            said =
              r === 'elsewhere'
                ? `${name} is still in a tcgscan portfolio, so it stays owned. Remove it there.`
                : r === 'removed'
                  ? `${name} unmarked`
                  : `${name} is owned through a tcgscan portfolio. Remove it there.`;
          }
        }
        if (said) showToast(said);
        if (steps.some((s) => s.kind === 'markOwned' || s.kind === 'unmarkOwned')) {
          invalidateOwnedEntries(user.id);
          refreshAllOwnedCopies();
        }
      } catch (e) {
        dropPending(cardId);
        showToast(e instanceof Error ? e.message : 'That did not save');
      } finally {
        owningBusy.delete(cardId);
      }
    })();
  };
  /** The grid prop: only while the Owned view is on and someone is signed in. */
  const ownedToggle = (ids: ReadonlySet<string> | undefined) =>
    ids && user ? (slot: DemoSlot) => onOwnedPress(slot, ids) : undefined;

  const openVariantPicker = (slot: DemoSlot) => {
    if (!slot.sourceEntryId || !slot.cardId) return;
    const entry = entryById.get(slot.sourceEntryId);
    if (!entry) return;
    // The edit lease covers binder writes; this one goes to the COLLECTION, which the lease knows
    // nothing about. Without this check a read-only tab — the one showing "editing is open in
    // another tab" — could still change a real card detail, which is the exact failure the lease
    // exists to end, reintroduced through a table it does not cover.
    if (!store.canEdit) {
      showToast('Editing is open in another tab, so collection changes are paused here');
      return;
    }
    setVariantChoice({
      entryId: entry.entryId,
      cardId: slot.cardId,
      cardName: resolveCard(slot.cardId)?.name,
      current: entry.variant,
      updatedAt: entry.updatedAt,
      quantity: entry.quantity,
    });
  };

  /**
   * Write the finish to the collection row, optimistically.
   *
   * Optimistic because the confirm dialog closes the instant it calls back, so the write settles
   * with nothing on screen to hold a spinner. The cache is patched first so every pocket claiming
   * that lot repaints at once, and rolled back on failure — a chip that silently kept a value the
   * server rejected would be the same silence that made a lost binder undiagnosable.
   */
  const applyVariant = (
    entryId: string,
    next: string,
    previous: { variant: string; updatedAt: string },
  ) => {
    const userId = user?.id;
    if (!userId) return;
    const patch = (variant: string, updatedAt: string) => {
      invalidateOwnedEntries(userId, (entries) =>
        entries.map((e) => (e.entryId === entryId ? { ...e, variant, updatedAt } : e)),
      );
      refreshAllOwnedCopies();
    };
    patch(next, new Date().toISOString());
    setEntryVariant(entryId, next, previous)
      .then((saved) => {
        patch(saved.variant, saved.updatedAt);
        toastId.current += 1;
        setToast({
          id: toastId.current,
          message: `Set to ${chipFor(next).label}`,
          actionLabel: 'Undo',
          // A REAL undo of the collection row. Deliberately not showToast(msg, true), whose Undo
          // is wired to the binder's in-memory snapshot stack — that would revert an unrelated
          // binder edit and leave the collection row changed.
          onAction: () => applyVariant(entryId, previous.variant, saved),
        });
      })
      .catch((error: unknown) => {
        patch(previous.variant, previous.updatedAt);
        showToast(
          error instanceof EntryChangedElsewhereError
            ? 'That copy changed somewhere else, so nothing was altered here'
            : 'Couldn’t change the finish — your collection is unchanged',
        );
      });
  };

  /**
   * A card chosen in the dock (quick add, or the sheet's Place in pocket). Returns whether it was placed, so the
   * kit's quick button shows its check only then (MIC-104).
   *
   * MIC-104 (Brian, 2026-12-24: quick add and Add to pocket "do nothing"): this returned in silence whenever no
   * pocket was aimed, and a held art slice is the usual reason none is: while a slice is held, an empty-pocket tap
   * goes to the slice and never aims the dock, and turning the page un-aims it. Now choosing a card puts the slice
   * down, and with no pocket aimed the card goes in the first empty pocket it fits on this page. A full page says
   * so. A card the member did not aim at is never replaced.
   */
  const handlePickCard = (cardId: string, card?: CatalogCard): boolean => {
    if (armedSlice) setArmedSlice(null);
    if (pickToHand) {
      const n = store.addCardsToTray(binder.id, [cardId]);
      if (TOAST_V2 && n && !(PHONE_NAV && phone)) {
        // MIC-045 M5: the card's picture, its name, the hand's new count and Undo, in the success tone.
        const count = (binder.tray?.length ?? 0) + n;
        toastId.current += 1;
        setToast({
          id: toastId.current,
          message: `${card?.name ?? 'That card'} is in your hand · ${count} card${count === 1 ? '' : 's'}`,
          kind: 'success',
          thumbUri: cardThumbUrl(cardId, 245),
          actionLabel: 'Undo',
          onAction: store.undo,
        });
        return true;
      }
      quietToast(n ? `In your hand${card?.name ? `: ${card.name}` : ''}` : 'Already in your hand', !!n);
      return !!n;
    }
    const { rows, cols } = footprintForKind(card?.kind ?? resolveCard(cardId)?.kind);
    // Aimed only by the last quick add on a page it filled: nothing was asked to be replaced.
    const spent = pickerCell !== null && pickerCell === spentAim.current;
    const aim = spent ? firstFreePlacement(page, rows, cols) : (pickerCell ?? firstFreePlacement(page, rows, cols));
    if (!aim) {
      showToast(rows > 1 || cols > 1 ? 'No room on this page for a card this big. Turn to a page with space, or tap a pocket to replace its card.' : 'This page is full. Turn to a page with an empty pocket, or tap a pocket to replace its card.');
      return false;
    }
    const { row, col } = aim;
    // ASK ONLY WHEN THERE IS A QUESTION. Own an unplaced copy of this card and the pocket could
    // mean either "here is my card" or "here is one I want" - and those are different facts about
    // the collection, so the user says which. Own none and there is nothing to ask about.
    const copies = availableCopies(cardId);
    if (copies.length > 0) {
      // A question, not a placement yet: no check on the button (cancelling it places nothing).
      setCopyChoice({ cardId, cardName: card?.name, row, col, rows, cols, copies });
      return false;
    }
    // Owned but every copy is spoken for: still place it (an aspirational pocket is the design
    // default), but say why it will wear catalogue art - this used to happen in silence. It rides
    // the placement toast, which would otherwise replace it before it could be read.
    const note = ownsCard(cardId) ? 'Your copies are all in pockets, so this one shows catalogue art' : undefined;
    placeCardInPocket(cardId, row, col, rows, cols, undefined, card?.name, note);
    return true;
  };

  /**
   * "My card" on a filled pocket: change which copy it holds, or hand the copy back.
   *
   * The pocket's OWN copy is not in `availableCopies` — it is unavailable precisely because this
   * pocket has it — so it is put back at the top of the list, where it reads as the current answer
   * rather than as a missing option.
   */
  const pickCopyForSelected = () => {
    const slot = selectedSlot;
    if (!slot?.cardId) return;
    const held = slot.sourceEntryId
      ? ownedCopies?.find((c) => c.entryId === slot.sourceEntryId)
      : undefined;
    const copies = [...(held ? [held] : []), ...availableCopies(slot.cardId)];
    if (copies.length === 0) {
      // Nothing to choose between - but WHY matters: owning none is different from owning copies
      // that are all claimed by other pockets, and the old single message called owners liars.
      showToast(
        ownsCard(slot.cardId)
          ? 'Your copies of this card are all in other pockets'
          : 'You don’t own a copy of this card yet',
      );
      return;
    }
    setCopyChoice({
      cardId: slot.cardId,
      row: slot.row,
      col: slot.col,
      rows: slot.rowSpan,
      cols: slot.colSpan,
      copies,
      existing: true,
      currentEntryId: slot.sourceEntryId,
    });
  };

  const replaceSelected = () => {
    if (!selectedSlot) return;
    // BRING FORWARD THE SIDE THAT ANSWERS THE TAP, which depends on what is in the pocket and
    // matches the tab CardPicker already defaults to for this slot: art is replaced from the
    // Artwork panel (the Slice Studio), a card or a colour insert from the cards panel. Opening
    // both would answer one tap with two panels and take the width from the page.
    if (selectedSlot.type === 'artwork') {
      setPickerCell({ row: selectedSlot.row, col: selectedSlot.col });
      setArtworkOpen(true);
    } else {
      openPickerAt({ row: selectedSlot.row, col: selectedSlot.col });
    }
  };

  const duplicateSelected = () => {
    if (!selectedSlot) return;
    const dest = firstFreePlacement(page, selectedSlot.rowSpan, selectedSlot.colSpan);
    if (!dest) {
      showToast('No empty pocket to duplicate into');
      return;
    }
    store.upsertSlot(binder.id, page.id, {
      row: dest.row,
      col: dest.col,
      rowSpan: selectedSlot.rowSpan,
      colSpan: selectedSlot.colSpan,
      type: selectedSlot.type,
      cardId: selectedSlot.cardId,
      insertColor: selectedSlot.insertColor,
      imageUrl: selectedSlot.imageUrl,
    }, 'duplicate');
    showToast('Duplicated');
  };

  /**
   * What Delete clears, which is whatever is actually selected.
   *
   * It was wired straight to removeSelected, which acts on the SINGLE selected pocket — and
   * `handleSelectSlot` sets that to null the moment a multi-selection starts. So selecting five
   * pockets and pressing Delete did nothing at all: the key had no idea the other selection
   * existed, while the actions sheet beside it did.
   */
  const deleteSelection = () => {
    if (multiIds.size > 0) removeMany();
    else removeSelected();
  };

  const removeSelected = () => {
    if (!selectedSlot) return;
    store.removeSlot(binder.id, page.id, selectedSlot.id);
    track('pocket.clear', { count: 1 });
    setSelectedSlotId(null);
    quietToast('Pocket cleared', true);
  };

  // MERGE AND SPLIT ON THE PAGE (owner, 2026-09-17): two neighbouring pieces of one picture become
  // one pocket, a spanning piece becomes its cells, with no trip back to Slice Studio. The
  // geometry and the refusals live in data/sliceMerge; this is the wiring.
  const splitSelected = () => {
    if (!selectedSlot || !canSplitSlice(selectedSlot)) return;
    const n = store.splitSlot(binder.id, page.id, selectedSlot.id);
    if (n) showToast(`Split into ${n} pockets`, true);
  };
  // The two selected pockets, when there are exactly two and both are art: what Merge would join.
  const mergePair = (() => {
    if (multiIds.size !== 2) return null;
    const [a, b] = page.slots.filter((s) => multiIds.has(s.id));
    if (!a || !b || !isSlicedArt(a) || !isSlicedArt(b)) return null;
    return { a, b, result: mergeSlices(a, b) };
  })();
  const mergeMany = () => {
    if (!mergePair || !('merged' in mergePair.result)) return;
    const r = store.mergeSlots(binder.id, page.id, mergePair.a.id, mergePair.b.id);
    closeMultiActions();
    if (r && 'merged' in r) {
      setSelectedSlotId(r.merged.id);
      showToast('Merged into one piece', true);
    }
  };
  // ✨ Fill page: place the composer's picks (one commit → one Undo) and report the result.
  const handleComposeAll = (seed: CatalogCard, pool: ReadonlySet<string> | null) => {
    setAutoFillOpen(false);
    setComposeAll({ seed, pool });
  };
  const handleKeepComposed = (
    kept: { title: string; seedCardId: string; placements: ComposePlacement[] }[],
  ) => {
    const { added, skipped } = store.appendComposedPages(binder.id, kept);
    setSelectedSlotId(null);
    if (added === 0) {
      showToast('This binder is at its page limit');
      return;
    }
    showToast(
      skipped > 0
        ? `Added ${added} page${added === 1 ? '' : 's'}, ${skipped} left out at the page limit`
        : `Added ${added} page${added === 1 ? '' : 's'}`,
      true,
    );
  };

  const handleAutoFillPlaced = (placements: ComposePlacement[], methodLabel: string) => {
    // A fill from the owned pool places the user's actual cards, so each pocket claims one -
    // resolved here rather than in the sheet, which has the card ids but not the placed set.
    const copies = assignCopies(placements.map((p) => p.cardId ?? ''));
    const withCopies = placements.map((p, i) =>
      p.cardId && p.fromCollection ? { ...p, sourceEntryId: copies[i] } : p,
    );
    const { placed, placedUnclaimed } = store.placeCards(binder.id, page.id, withCopies);
    setSelectedSlotId(null);
    if (placed > 0) setFillPlaced(true);
    const tasteNote = fillTasteNote.current;
    fillTasteNote.current = null;
    // A fill FROM the owned pool that could not claim a copy for every pocket says so: either the
    // assigner ran dry (copies already placed elsewhere) or the store's guard refused a stale
    // claim. placedUnclaimed is counted by the store over pockets actually CREATED, so a
    // placement skipped for an occupied cell never inflates the note.
    if (placed === 0) return showToast('Nothing placed');
    const filled = `Filled ${placed} pocket${placed === 1 ? '' : 's'}`;
    // A tasted fill's toast is the LIMIT CARD, like every other ask (one format, owner 2026-10-30).
    if (tasteNote) showLimitToast(`${filled} · ${tasteToast('fillPage', store.tier, tasteNote.left, `Fill ${methodLabel}`)}`);
    else showToast(`${filled} · ${methodLabel}${catalogArtNote(placedUnclaimed, placed)}`, true);
  };

  // --- Bulk actions on the Ctrl/Cmd multi-selection ---
  const closeMultiActions = () => {
    setMultiActionsOpen(false);
    clearMulti();
  };

  // The colour dialog keeps the selection (the pockets stay ringed while their colour changes);
  // Done drops it, as every other bulk action does.
  const styleMany = () => {
    setMultiActionsOpen(false);
    setMultiStyleOpen(true);
  };
  const closeMultiStyle = () => {
    setMultiStyleOpen(false);
    clearMulti();
  };

  const removeMany = () => {
    const ids = [...multiIds];
    for (const id of ids) store.removeSlot(binder.id, page.id, id);
    if (ids.length) track('pocket.clear', { count: ids.length });
    closeMultiActions();
    if (ids.length) quietToast(`Cleared ${ids.length} pocket${ids.length === 1 ? '' : 's'}`, true);
  };

  const duplicateMany = () => {
    // Compute every destination up front against an evolving page copy, so the copies land in
    // DISTINCT free pockets (a naive loop would re-find the same "first free" cell — the collision
    // that 409'd batch-add). Then place them. Stops early if the page runs out of room.
    const chosen = page.slots.filter((s) => multiIds.has(s.id));
    const working: DemoPage = { ...page, slots: [...page.slots] };
    const dests: { slot: DemoSlot; row: number; col: number }[] = [];
    for (const slot of chosen) {
      const dest = firstFreePlacement(working, slot.rowSpan, slot.colSpan);
      if (!dest) break;
      working.slots.push({ ...slot, id: uuidv4(), row: dest.row, col: dest.col });
      dests.push({ slot, row: dest.row, col: dest.col });
    }
    for (const { slot, row, col } of dests) {
      store.upsertSlot(binder.id, page.id, {
        row,
        col,
        rowSpan: slot.rowSpan,
        colSpan: slot.colSpan,
        type: slot.type,
        cardId: slot.cardId,
        insertColor: slot.insertColor,
        imageUrl: slot.imageUrl,
      }, 'duplicate');
    }
    closeMultiActions();
    const n = dests.length;
    const short = chosen.length - n;
    showToast(short > 0 ? `Duplicated ${n}, ${short} didn’t fit` : `Duplicated ${n}`);
  };

  // Card ids of the selected pockets (card slots only) — the seed for "Find similar to all".
  const selectedCardIds = () =>
    page.slots
      .filter((s) => multiIds.has(s.id) && s.type === 'card' && s.cardId)
      .map((s) => s.cardId as string);

  // Bulk "Add to another binder": copy the selected cards into a chosen (or new) binder.
  const addSelectionToBinder = () => {
    const cardIds = selectedCardIds();
    setMultiActionsOpen(false);
    clearMulti();
    if (cardIds.length > 0) setAddElsewhereIds(cardIds);
  };
  const addElsewhereTo = (targetId: string) => {
    if (!addElsewhereIds?.length) return;
    const ids = addElsewhereIds;
    const entryIds = assignCopies(ids);
    const { added, unplaced, droppedClaims } = store.addCardsToBinder(targetId, ids, { entryIds });
    const title = store.getBinder(targetId)?.title ?? 'binder';
    setAddElsewhereIds(null);
    // Anything the target binder's page cap left out is named, never dropped in silence — and
    // so are owned cards whose free copies ran out (they land as catalogue-art pockets).
    if (unplaced > 0) pageLimitHit();
    else if (added > 0) {
      const short =
        droppedClaims + ids.filter((id, i) => entryIds[i] === undefined && ownsCard(id)).length;
      showToast(`Added ${added} card${added === 1 ? '' : 's'} to ${title}${catalogArtNote(short, added)}`);
    }
  };
  const addElsewhereNew = () => {
    if (!addElsewhereIds?.length) return;
    const ids = addElsewhereIds;
    const entryIds = assignCopies(ids);
    const copy = store.createBinder({
      title: 'New binder',
      pages: pagesForCards(ids, entryIds),
    });
    const count = ids.length;
    setAddElsewhereIds(null);
    // The store refuses past the binder cap — say so instead of silently doing nothing.
    if (!copy) {
      showLimitToast(binderLimitMessage(store.tier, store.limits));
      return;
    }
    const short = ids.filter((id, i) => entryIds[i] === undefined && ownsCard(id)).length;
    showToast(`Added ${count} card${count === 1 ? '' : 's'} to ${copy.title}${catalogArtNote(short, count)}`);
  };

  // MOVE, TO ANY POCKET ON ANY PAGE (owner, 2026-09-19). Dragging already moves and swaps within
  // the spread on screen; page 1 to page 9 had no way at all. Move arms the pocket, the way a tray
  // slice is armed: flip to wherever it should go and tap. An empty pocket takes it; a pocket
  // holding the same shape trades places with it, so one verb covers "move" and "swap". The store
  // already had both operations for the drag; this is only another way to ask for them.
  const armMove = () => {
    if (!selectedSlot) return;
    setMoving({ pageId: page.id, slotId: selectedSlot.id });
    setSelectedSlotId(null);
    clearMulti();
  };
  // THE TRAY. "Tray" on a card's bar takes it off the page; a tray chip arms like Move does
  // (tap a pocket to land it) or drags onto a pocket with the same ghost the slices use.
  const trayToSelected = () => {
    if (!selectedSlot) return;
    if (store.moveSlotToTray(binder.id, page.id, selectedSlot.id)) {
      setSelectedSlotId(null);
      quietToast(HAND ? 'To your hand' : 'To the tray', true);
    }
  };
  const handleTrayArm = (slotId: string | null) => {
    if (HAND && slotId && Platform.OS === 'web' && (modifierHeld.current || shiftHeld.current)) {
      const order = [...(binder.tray ?? [])].sort((a, b) => a.col - b.col);
      setHandMulti((cur) => {
        const next = new Set(cur);
        if (shiftHeld.current && handAnchor.current) {
          const ai = order.findIndex((x) => x.id === handAnchor.current);
          const bi = order.findIndex((x) => x.id === slotId);
          if (ai >= 0 && bi >= 0) for (const x of order.slice(Math.min(ai, bi), Math.max(ai, bi) + 1)) next.add(x.id);
          else next.add(slotId);
        } else if (next.has(slotId)) next.delete(slotId);
        else next.add(slotId);
        return next;
      });
      if (!shiftHeld.current) handAnchor.current = slotId;
      setMoving(null);
      return;
    }
    handAnchor.current = slotId;
    setMoving(slotId ? { pageId: null, slotId } : null);
    setSelectedSlotId(null);
    clearMulti();
  };
  // THE TRASH CAN (owner, 2026-11-11): shown while a card is dragged; a release over it throws the
  // card away (a hand card leaves the hand, a page card empties its pocket), with Undo.
  const armTrash = () => {
    if (HAND) setTrashOn(true);
  };
  const endTrash = () => {
    trashHot.current = false;
    setTrashOn(false);
    setPageDrag(false);
    setLifted(null);
  };
  /** Is this release over the trash? The pointer's hot state (web), else the drop point. */
  const overTrash = (x?: number, y?: number) => {
    if (!HAND) return false;
    if (trashHot.current) return true;
    const r = trashRect.current;
    return x != null && y != null && !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  };
  const trashFromPage = (pageId: string, slotId: string) => {
    endTrash();
    store.removeSlot(binder.id, pageId, slotId);
    setSelectedSlotId(null);
    showToast('Thrown away', true);
  };
  const handleTrayDragStart = (slot: DemoSlot) => {
    armTrash();
    prevRef.current?.remeasure();
    curRef.current?.remeasure();
    nextRef.current?.remeasure();
    setMoving(null);
    setDragTray(slot);
  };
  const handleTrayDrop = (slot: DemoSlot, windowX: number, windowY: number) => {
    setDragTray(null);
    if (overTrash(windowX, windowY)) {
      endTrash();
      store.removeTraySlot(binder.id, slot.id);
      showToast('Thrown away', true);
      return;
    }
    endTrash();
    const hit = resolveSpreadHit(windowX, windowY);
    if (!hit) return;
    const toPage = binder.pages.find((p) => p.id === hit.pageId);
    if (toPage) landFromTray(slot.id, toPage, hit.row, hit.col);
  };
  const handleTrayRemove = (slot: DemoSlot) => {
    store.removeTraySlot(binder.id, slot.id);
    quietToast(HAND ? 'Removed from your hand' : 'Removed from the tray', true);
  };
  /** A tray card into a pocket: a free pocket takes it, a one-by-one occupant trades places with it. */
  const landFromTray = (slotId: string, toPage: DemoPage, row: number, col: number) => {
    const r = store.moveSlotFromTray(binder.id, slotId, toPage.id, row, col);
    if (r === 'moved') quietToast(HAND ? 'Placed from your hand' : 'Placed from the tray', true);
    else if (r === 'swapped') quietToast(HAND ? 'Swapped with your hand' : 'Swapped with the tray', true);
    else showToast('It does not fit there.');
  };
  /** A tap while a move is armed. True when the tap was spent on the move (landed or refused). */
  const landMove = (toPage: DemoPage, row: number, col: number): boolean => {
    if (!moving) return false;
    if (moving.pageId === null) {
      setMoving(null);
      landFromTray(moving.slotId, toPage, row, col);
      return true;
    }
    const fromPage = binder.pages.find((p) => p.id === moving.pageId);
    const slot = fromPage?.slots.find((s) => s.id === moving.slotId);
    setMoving(null);
    if (!fromPage || !slot) return true;
    const occupant = toPage.slots.find((s) => slotCells(s).includes(`${row},${col}`));
    if (occupant?.id === slot.id) return true; // tapped itself: that is a cancel
    const samePage = toPage.id === fromPage.id;
    if (occupant) {
      if (occupant.rowSpan !== slot.rowSpan || occupant.colSpan !== slot.colSpan) {
        showToast('That pocket holds a different shape, so the two cannot trade places.');
        return true;
      }
      if (samePage) store.swapSlots(binder.id, toPage.id, slot.id, occupant.id);
      else store.moveSlotAcrossPages(binder.id, fromPage.id, slot.id, toPage.id, occupant.row, occupant.col);
      quietToast('Swapped', true);
      return true;
    }
    if (!canPlaceSlot(toPage, { row, col, rowSpan: slot.rowSpan, colSpan: slot.colSpan }, samePage ? slot.id : undefined)) {
      showToast('It does not fit there.');
      return true;
    }
    if (samePage) store.moveSlot(binder.id, toPage.id, slot.id, row, col);
    else store.moveSlotAcrossPages(binder.id, fromPage.id, slot.id, toPage.id, row, col);
    quietToast('Moved', true);
    return true;
  };

  // ONE CARD'S "Similar" (owner, 2026-09-19): the same seeded search the multi-select runs, with a
  // single id, from the pocket's own bar. Same tier gate, same reason the picker has to be open.
  const findSimilarToSelected = () => {
    const cardId = selectedSlot?.cardId;
    if (!cardId || !selectedSlot) return;
    const open = store.taste.pass('findSimilar', hasFindSimilar(store.tier), 'binder_editor');
    if (!open) {
      capGate.hit(similarityWall(store.tier, 'binder_editor'));
      return;
    }
    if (open === 'tasted') showTasteToast('findSimilar');
    track('card.search', { kind: 'similar', count: 1, surface: 'binder_editor' });
    setSimilarSeed([cardId]);
    const cell = firstFreePlacement(page, 1, 1) ?? { row: selectedSlot.row, col: selectedSlot.col };
    setSelectedSlotId(null);
    openPickerAt(cell);
  };

  // ONE CARD'S "Colors" (owner, 2026-09-19): cards in this card's colours. Opens the picker with
  // the colour sheet already on this card's palette, which is the eyedropper's result without the
  // eyedropper. The tier decides inside CardBrowse, exactly as it does for the Tri-Color button.
  const findColorsOfSelected = () => {
    const cardId = selectedSlot?.cardId;
    if (!cardId || !selectedSlot) return;
    track('card.search', { kind: 'color', surface: 'binder_editor' });
    setPaletteSeed({ cardId });
    const cell = firstFreePlacement(page, 1, 1) ?? { row: selectedSlot.row, col: selectedSlot.col };
    setSelectedSlotId(null);
    openPickerAt(cell);
  };

  const findSimilarToAll = () => {
    const cardIds = selectedCardIds();
    if (cardIds.length === 0) return;
    // PRO and above (see TierLimits.findSimilar). The action stays on the multi-select bar at
    // every tier and answers the tap here, rather than opening the picker and refusing inside it.
    const open = store.taste.pass('findSimilar', hasFindSimilar(store.tier), 'binder_editor');
    if (!open) {
      setMultiActionsOpen(false);
      capGate.hit(similarityWall(store.tier, 'binder_editor'));
      return;
    }
    if (open === 'tasted') showTasteToast('findSimilar');
    const chosen0 = page.slots.find((s) => multiIds.has(s.id));
    // Hand the seed to the picker as an explicit prop, then open it: the picker's CatalogBrowser
    // runs the multi-similar search on mount. A fresh array each call re-triggers it (kit
    // initialSimilar is ref-guarded). Not the command bus — the home browser would intercept that.
    track('card.search', { kind: 'similar', count: cardIds.length, surface: 'binder_editor' });
    setSimilarSeed(cardIds);
    const cell = firstFreePlacement(page, 1, 1) ?? (chosen0 ? { row: chosen0.row, col: chosen0.col } : null);
    setMultiActionsOpen(false);
    clearMulti();
    setSelectedSlotId(null);
    // The results land in the picker's browser, so the picker has to be open to run the search at
    // all. Collapsed, the search never started: the action looked inert, and the PRO wall it
    // raises only appeared later, when opening the dock finally mounted the browser.
    if (cell) openPickerAt(cell);
  };

  const handlePickVUnion = (pieces: readonly string[]) => {
    if (!pickerCell) return;
    store.placeVUnion(binder.id, page.id, pickerCell.row, pickerCell.col, pieces);
    closePicker();
  };

  // Batch "Add all to a binder" (multi-select): fill THIS page, then keep going on fresh pages
  // inserted directly behind it, and report the result in one toast.
  const handlePickCards = (cardIds: string[], _cards?: unknown, action?: number) => {
    if (armedSlice) setArmedSlice(null);
    // The selection panel's own buttons (owner, 2026-11-11): 0 = Add to hand, 1 = Add to page.
    if (HAND && editing && canEdit && (action === 0 || action === 1)) {
      if (action === 0) addSelectionToHand(cardIds);
      else addSelectionToPage(cardIds);
      return;
    }
    // MIC-017 hand: the cards may go to the hand OR this page, from either browse path (owner
    // 2026-11-10); the path the search started from leads.
    if (HAND && editing && canEdit) {
      setMultiPick({ ids: cardIds, first: pickToHand ? 'hand' : 'page' });
      return;
    }
    placeCardsInBinder(cardIds);
  };
  const handHeld = new Set((binder.tray ?? []).map((s) => s.cardId).filter((id): id is string => !!id));
  const handRoom = Math.max(0, 24 - (binder.tray?.length ?? 0));
  const pageRoom = page.rows * page.cols - occupiedCells(page).size;
  const multiFresh = multiPick ? multiPick.ids.filter((id) => !handHeld.has(id)) : [];
  const pickHandOrPage = (to: HandOrPage) => {
    const sel = multiPick;
    setMultiPick(null);
    if (!sel) return;
    if (to === 'hand') {
      const n = store.addCardsToTray(binder.id, multiFresh.slice(0, handRoom));
      closePicker();
      const left = multiFresh.length - n;
      const dup = sel.ids.length - multiFresh.length;
      const msg =
        `${n} card${n === 1 ? '' : 's'} added to your hand` +
        (left > 0 ? `; ${left} didn't fit (a hand holds 24)` : '') +
        (dup > 0 ? `; ${dup} already in it` : '');
      if (left > 0) showToast(msg);
      else quietToast(msg, true);
      return;
    }
    const take = sel.ids.slice(0, Math.max(0, pageRoom));
    placeCardsInBinder(take, sel.ids.length - take.length);
  };
  /** A selection into the hand: what fits (a hand holds 24), skipping cards it already holds. */
  const addSelectionToHand = (ids: string[]) => {
    const fresh = ids.filter((id) => !handHeld.has(id));
    const n = store.addCardsToTray(binder.id, fresh.slice(0, handRoom));
    closePicker();
    const left = fresh.length - n;
    const dup = ids.length - fresh.length;
    const msg = `${n} card${n === 1 ? '' : 's'} added to your hand` + (left > 0 ? `; ${left} didn't fit (a hand holds 24)` : '') + (dup > 0 ? `; ${dup} already in it` : '');
    if (left > 0) showToast(msg);
    else quietToast(msg, true);
  };
  /**
   * A selection onto THIS page: its empty pockets in reading order. What does not fit goes to the
   * hand (owner's rule, 2026-11-11), so nothing picked is lost and no page is added unasked.
   */
  const addSelectionToPage = (ids: string[]) => {
    const onPage = ids.slice(0, Math.max(0, pageRoom));
    const over = ids.slice(onPage.length).filter((id) => !handHeld.has(id));
    if (onPage.length) {
      const entryIds = assignCopies(onPage);
      store.addCardsToBinder(binder.id, onPage, { startPageIndex: pageIndex, entryIds });
    }
    const toHand = over.length ? store.addCardsToTray(binder.id, over.slice(0, handRoom)) : 0;
    closePicker();
    const lost = over.length - toHand;
    const msg =
      `${onPage.length} card${onPage.length === 1 ? '' : 's'} added to this page` +
      (toHand ? `; ${toHand} went to your hand` : '') +
      (lost > 0 ? `; ${lost} didn't fit anywhere` : '');
    if (toHand || lost) showToast(msg, true);
    else quietToast(msg, true);
  };
  /**
   * ADD ALL (MIC-091, owner 2026-12-21: "add all to HAND or to BINDER"). Both take the cards in the
   * order shown and skip what they already hold. The hand takes the first that fit its 24 and the
   * rest are left out, said before and after: nothing spills into the binder unasked. The binder
   * takes them at the BACK, as /browse does, so no arranged page moves, up to the plan's pages.
   */
  const addAllBack = backOfBinder(binder.pages, LIMITS_ENFORCED ? store.limits.pagesPerBinder : Infinity);
  const addAllHand = planAddAll(addAll?.ids ?? [], handHeld);
  const addAllBinder = planAddAll(addAll?.ids ?? [], addAll ? cardsInBinder(binder.pages) : undefined);
  const pagesLimit = `${store.limits.pagesPerBinder} pages a binder on your plan`;
  const pickAddAll = (to: 'hand' | 'binder') => {
    setAddAll(null);
    if (to === 'hand') {
      const n = store.addCardsToTray(binder.id, addAllHand.add.slice(0, handRoom));
      closePicker();
      showToast(addAllResult(n, 'your hand', addAllHand.add.length - n, 'a hand holds 24', addAllHand.skipped), n > 0);
      return;
    }
    const ids = addAllBinder.add;
    const entryIds = assignCopies(ids);
    const { added, unplaced, droppedClaims } = store.addCardsToBinder(binder.id, ids, { entryIds });
    closePicker();
    if (added > 0) {
      setSelectedSlotId(null);
      setPageIndex(addAllBack.startPage);
    }
    const said = addAllResult(added, 'this binder', unplaced, pagesLimit, addAllBinder.skipped);
    if (unplaced > 0) {
      capGate.hit({
        limit: 'pagesPerBinder',
        surface: 'binder_editor',
        isGuest: store.tier === 'guest',
        title: 'This binder is full',
        message: `${said}. ${pageLimitMessage(store.tier, store.limits)}`,
        trialMessage: `${said}. ${pageTrialMessage(store.limits)}`,
        tier: store.tier,
        used: binder.pages.length,
        cap: store.limits.pagesPerBinder,
      });
      return;
    }
    const short = droppedClaims + ids.filter((id, i) => entryIds[i] === undefined && ownsCard(id)).length;
    showToast(`${said}, from page ${addAllBack.startPage + 1}${catalogArtNote(short, added)}`, added > 0);
  };
  /** Cards into the binder from this page on; `notFit` cards were left out for want of pockets. */
  const placeCardsInBinder = (cardIds: string[], notFit = 0) => {
    // One batch pass, so the cards never collide on a cell — a per-card loop re-read stale state
    // and 409'd on every card but the first.
    //
    // `startPageIndex` is what makes a batch land where the user is looking. Without it placement
    // scans from page 1 for any gap and appends the rest at the very end, so picking nine cards
    // while on page 4 could scatter them across pages 1, 2 and the back of the binder.
    const entryIds = assignCopies(cardIds);
    const { added, unplaced, blanksInserted, droppedClaims } = store.addCardsToBinder(binder.id, cardIds, {
      startPageIndex: pageIndex,
      entryIds,
    });
    closePicker();
    // The binder can run out of pages at the tier cap — name it (with the upgrade route) rather
    // than quietly placing fewer cards than the user picked.
    if (unplaced > 0) {
      capGate.hit({
        limit: 'pagesPerBinder',
        surface: 'binder_editor',
        isGuest: store.tier === 'guest',
        title: 'This binder is full',
        message: pageLimitMessage(store.tier, store.limits),
        trialMessage: pageTrialMessage(store.limits),
        tier: store.tier,
        used: binder.pages.length,
        cap: store.limits.pagesPerBinder,
      });
    } else if (added > 0) {
      // parityNote names any blank page the insertion forced, same as duplicate/send do, so a
      // page appearing out of nowhere is explained rather than looking like a bug. The catalogue
      // note names pockets for OWNED cards that ran out of free copies (assigner came up empty,
      // or the store's guard refused a stale claim) - never the never-owned, which are
      // aspirational by choice.
      const short =
        droppedClaims + cardIds.filter((id, i) => entryIds[i] === undefined && ownsCard(id)).length;
      showToast(
        parityNote(`Added ${added} card${added === 1 ? '' : 's'}`, blanksInserted) +
          catalogArtNote(short, added) +
          (notFit > 0 ? ` ${notFit} didn't fit on this page.` : ''),
      );
    } else if (notFit > 0) {
      showToast(`This page has no empty pockets; ${notFit} card${notFit === 1 ? '' : 's'} not added.`);
    }
  };

  // The artworks-kept cap covers EVERY way new art enters the account: studio saves are gated
  // in the studio, and direct placements are gated here — each placed piece is mirrored into
  // the tray by the import scan, so an unchecked placement would grow the tray past the cap
  // silently. `newPieces` is the footprint's piece count (an upper bound: folded pairs merge).
  const artCapBlocks = (newPieces: number): boolean => {
    if (keptArtworks + newPieces <= store.limits.artUploads) return false;
    // This is the single choke point for art entering the account, so one event here covers
    // every path (tray import, direct placement, studio save).
    capGate.hit({
      limit: 'artUploads',
      surface: 'binder_editor',
      isGuest: store.tier === 'guest',
      title: 'Your artwork shelf is full',
      message: artLimitMessage(store.tier, store.limits),
      trialMessage: artTrialMessage(store.limits),
      tier: store.tier,
      used: keptArtworks,
      cap: store.limits.artUploads,
    });
    return true;
  };

  const handlePickArtwork = (imageUrl: string, rowSpan: number, colSpan: number) => {
    if (!pickerCell) return;
    if (artCapBlocks(rowSpan * colSpan)) {
      closePicker();
      return;
    }
    // Through placeArtPanels so side-load physics applies: a footprint that isn't a single
    // insertable piece (1×1, or a folded 1×2 on an inside-edge pair) is split into legal
    // pieces with proportional crops — the assembled picture looks the same.
    store.placeArtPanels(binder.id, page.id, pickerCell.row, pickerCell.col, [
      { r: 0, c: 0, rs: rowSpan, cs: colSpan, imageUrl, crop: { x: 0, y: 0, w: 1, h: 1 }, fit: 'cover' },
    ]);
    closePicker();
  };

  const handlePickInsert = (insertColor: string, rowSpan: number, colSpan: number) => {
    if (!pickerCell) return;
    const { row, col } = pickerCell;
    store.upsertSlot(binder.id, page.id, { row, col, type: 'insert', insertColor, rowSpan, colSpan });
    // Jump to the next empty pocket that fits this insert's footprint, exactly as cards do, so a
    // run of dividers can be laid down without reopening anything. No next pocket: stay put.
    const next = nextEmptyCell(row, col, rowSpan, colSpan);
    if (next) setPickerCell(next);
  };

  const handleClear = () => {
    if (pickerCell && slotAtCell) {
      store.removeSlot(binder.id, page.id, slotAtCell.id);
      track('pocket.clear', { count: 1, from: 'picker' });
    }
    closePicker();
  };

  // Drag-and-drop onto a target cell of `pageId`: same-footprint occupant → swap; empty → move;
  // otherwise it springs back. Shared by the single-page editor and every page in the spread.
  const handleDropOnPage = (pageId: string, slotId: string, toRow: number, toCol: number) => {
    const pgIndex = binder.pages.findIndex((p) => p.id === pageId);
    const pg = pgIndex >= 0 ? binder.pages[pgIndex] : undefined;
    const moving = pg?.slots.find((s) => s.id === slotId);
    if (!pg || !moving) return;
    const r = Math.max(0, Math.min(toRow, pg.rows - moving.rowSpan));
    const c = Math.max(0, Math.min(toCol, pg.cols - moving.colSpan));
    if (r === moving.row && c === moving.col) return;
    const occupant = pg.slots.find((s) => s.id !== slotId && slotCells(s).includes(`${r},${c}`));
    if (
      occupant &&
      occupant.row === r &&
      occupant.col === c &&
      occupant.rowSpan === moving.rowSpan &&
      occupant.colSpan === moving.colSpan
    ) {
      store.swapSlots(binder.id, pageId, slotId, occupant.id);
    } else {
      store.moveSlot(binder.id, pageId, slotId, r, c);
    }
  };
  const handleDropSlot = (slotId: string, toRow: number, toCol: number) => {
    if (overTrash()) return trashFromPage(page.id, slotId);
    endTrash();
    handleDropOnPage(page.id, slotId, toRow, toCol);
  };

  // Spread cross-page drag: re-measure the grids at drag start, then on drop convert the reported
  // drop point (source-grid-local) into the shared window frame and resolve a page + cell. Keeping
  // the drop point and every page's bounds in ONE measured frame is what makes it reliable — the
  // earlier version mixed the gesture's screen coords with measured origins and misfired.
  // A drag started in `col` (0 prev · 1 current · 2 next): re-measure every grid so the drop
  // hit-test has fresh bounds, and lift that column above its neighbours. Defined as a plain
  // function (not an inline JSX arrow) so mutating the `dragCol` shared value — which the column
  // z-index styles read — doesn't trip react-hooks/immutability.
  const startColumnDrag = (col: number) => {
    armTrash();
    if (HAND) setPageDrag(true);
    prevRef.current?.remeasure();
    curRef.current?.remeasure();
    nextRef.current?.remeasure();
    dragCol.value = col;
  };
  // The grid a drag started in — its localToWindow maps the drop point into the hit-test frame.
  const sourceRefFor = (pageId: string) =>
    pageId === prevPage?.id ? prevRef : pageId === nextPage?.id ? nextRef : curRef;
  const resolveSpreadHit = (winX: number, winY: number) => {
    const check = (pg: DemoPage | null, r: typeof curRef) => {
      if (!pg) return null;
      const cell = r.current?.hitTest(winX, winY);
      return cell ? { pageId: pg.id, row: cell.row, col: cell.col } : null;
    };
    return check(prevPage, prevRef) ?? check(page, curRef) ?? check(nextPage, nextRef);
  };
  // localX/localY: the drop point in the SOURCE grid's inner-content coords (see BinderGrid's
  // onCrossDrop). Convert via that grid to window coords, then resolve the page + cell.
  const handleCrossDrop = (fromPageId: string, slotId: string, localX: number, localY: number) => {
    dragCol.value = -1; // drag ended → drop the column back to its normal stacking
    const win = sourceRefFor(fromPageId).current?.localToWindow(localX, localY);
    if (overTrash(win?.x, win?.y)) return trashFromPage(fromPageId, slotId);
    endTrash();
    if (!win) return; // source grid not measured yet → springs back
    const hit = resolveSpreadHit(win.x, win.y);
    if (!hit) {
      // Not a pocket. Onto the tray strip, the card leaves the page for the tray; anywhere else
      // it springs back. Measured at drop time, because the dock scrolls and resizes.
      trayRef.current?.measureInWindow((x, y, w, h) => {
        if (!w || win.x < x || win.x > x + w || win.y < y || win.y > y + h) return;
        if (store.moveSlotToTray(binder.id, fromPageId, slotId)) quietToast(HAND ? 'To your hand' : 'To the tray', true);
      });
      return;
    }
    if (hit.pageId === fromPageId) handleDropOnPage(fromPageId, slotId, hit.row, hit.col);
    else store.moveSlotAcrossPages(binder.id, fromPageId, slotId, hit.pageId, hit.row, hit.col);
  };

  // Build the grid for one slot of the shared BinderPages layout. Inspecting → read-only. Editing →
  // wire slot editing + cross-page drag; neighbours are drag-only surfaces (no per-slot editing),
  // the current page and the single (narrow) view are fully editable. Refs stay here so the drag
  // hit-test above (localToWindow / resolveSpreadHit) keeps measuring these exact grids.
  /** The edge away from the spine, for a page style that decorates it (binderPhysics.pageSide). */
  const outerEdgeOf = (p: DemoPage): 'left' | 'right' => (pageSide(binder.pages.findIndex((pg) => pg.id === p.id)) === 'left' ? 'left' : 'right');
  const renderGrid = ({
    page: p,
    width,
    role,
    captionFields,
    ownedIds,
    scanUrlOf,
    decorative,
  }: {
    page: DemoPage;
    width: number;
    role: GridRole;
    captionFields: CaptionFieldKey[];
    ownedIds?: ReadonlySet<string>;
    scanUrlOf?: (slot: DemoSlot) => string | undefined;
    decorative?: boolean;
  }) => {
    // What each pocket's circle shows: the real sets with any just-tapped card at its target.
    const marks = ownedIds ? applyPending(ownedIds, lists.wantedIds, tradeCardIds, pendingMarks) : null;
    // A COPY FOR THE PAGE TURN IS INERT. Every editable branch below attaches prevRef / nextRef and
    // registers drop targets, so handing the animation a live grid let a decorative duplicate take
    // the ref the editor was holding — the reason turning misbehaved in one's own binders only.
    if (decorative) {
      return (
        <BinderGrid
          page={p}
          width={width}
          pageStyle={binder.pageStyle} cutLines={view.cutLines}
          outerEdge={outerEdgeOf(p)}
          editable={false}
          captionFields={captionFields}
          ownedIds={marks?.owned ?? ownedIds} wantIds={marks?.wanted} tradeIds={marks?.traded}
          scanUrlOf={scanUrlOf}
          variantOf={variantOf}
          instantImages
        />
      );
    }
    if (!editing) {
      return (
        <BinderGrid page={p} width={width} pageStyle={binder.pageStyle} cutLines={view.cutLines} outerEdge={outerEdgeOf(p)} editable={false} captionFields={captionFields} ownedIds={marks?.owned ?? ownedIds} wantIds={marks?.wanted} tradeIds={marks?.traded} scanUrlOf={scanUrlOf} onOwnedPress={ownedToggle(ownedIds)} variantOf={variantOf} onVariantPress={onFinishPress} finishAskable={finishAskable} eagerImages={role !== 'prev' && role !== 'next'} />
      );
    }
    if (role === 'prev' || role === 'next') {
      const nIdx = role === 'prev' ? idx - 1 : idx + 1;
      return (
        <BinderGrid
          ref={role === 'prev' ? prevRef : nextRef}
          page={p}
          width={width}
          pageStyle={binder.pageStyle} cutLines={view.cutLines}
          outerEdge={outerEdgeOf(p)}
          editable
          captionFields={captionFields}
          ownedIds={marks?.owned ?? ownedIds} wantIds={marks?.wanted} tradeIds={marks?.traded} scanUrlOf={scanUrlOf}
          onOwnedPress={ownedToggle(ownedIds)}
          variantOf={variantOf} onVariantPress={onFinishPress} finishAskable={finishAskable}
          // A tray slice reaches the neighbours too: show its legal pockets here, and let an
          // armed slice tap-place onto them (drags resolve via resolveSpreadHit regardless).
          dropTargets={role === 'prev' ? prevDropTargets : nextDropTargets}
          {...(armedSlice
            ? { onCellPress: (row: number, col: number) => placeSliceOnPage(armedSlice, p, nIdx, row, col) }
            : {})}
          onCrossDrop={(slotId, x, y) => handleCrossDrop(p.id, slotId, x, y)}
          onDragStart={() => startColumnDrag(role === 'prev' ? 0 : 2)}
          lift={HAND ? lift : undefined}
          onLift={onLift}
        />
      );
    }
    if (role === 'partner') {
      // The facing page of a double-sided spread — fully interactive: tapping a pocket makes
      // this page the active one (same spread stays on screen, so it's seamless) and performs
      // the tap. It's always the page directly before/after the active page, so it reuses the
      // prev/next refs and the existing cross-page drag machinery.
      const isPrev = p.id === prevPage?.id;
      const pIdx = binder.pages.findIndex((pg) => pg.id === p.id);
      return (
        <BinderGrid
          ref={isPrev ? prevRef : nextRef}
          // Arrange on the spread previews its take on this half too, read-only while it is looked at.
          page={arrangePreview?.[p.id] ?? p}
          width={width}
          pageStyle={binder.pageStyle} cutLines={view.cutLines}
          outerEdge={outerEdgeOf(p)}
          editable={!arrangePreview}
          captionFields={captionFields}
          ownedIds={marks?.owned ?? ownedIds} wantIds={marks?.wanted} tradeIds={marks?.traded} scanUrlOf={scanUrlOf}
          onOwnedPress={ownedToggle(ownedIds)}
          variantOf={variantOf} onVariantPress={onFinishPress} finishAskable={finishAskable}
          // The facing page is a first-class drop surface for tray slices too.
          dropTargets={isPrev ? prevDropTargets : nextDropTargets}
          onCellPress={(row, col) => {
            if (landMove(p, row, col)) return;
            // An armed tray slice places here directly — without stealing the page focus.
            if (armedSlice) {
              placeSliceOnPage(armedSlice, p, pIdx, row, col);
              return;
            }
            changePage(pIdx);
            openPickerAt({ row, col });
          }}
          onSlotPress={(slot) => {
            if (landMove(p, slot.row, slot.col)) return;
            if (takeColourFrom(slot)) return;
            changePage(pIdx);
            setSelectedSlotId(slot.id);
          }}
          onCrossDrop={(slotId, x, y) => handleCrossDrop(p.id, slotId, x, y)}
          onDragStart={() => startColumnDrag(isPrev ? 0 : 2)}
          lift={HAND ? lift : undefined}
          onLift={onLift}
        />
      );
    }
    return (
      // THE PAGE BAR rides the bottom edge of the page being edited (see PageWearBar). The wrapper
      // is sized by the grid and positions nothing else, so the grid's own measurements stand.
      <View style={{ width }}>
      <BinderGrid
        eagerImages
        // The active-page grid in both the spread ('current') and the narrow single view — curRef
        // must point to it either way so a tray slice can hit-test its drop cell.
        ref={curRef}
        page={arrangePreview?.[p.id] ?? p}
        width={width}
        pageStyle={binder.pageStyle} cutLines={view.cutLines}
        outerEdge={outerEdgeOf(p)}
        editable={!arrangePreview}
        captionFields={captionFields}
        ownedIds={marks?.owned ?? ownedIds} wantIds={marks?.wanted} tradeIds={marks?.traded} scanUrlOf={scanUrlOf}
        onOwnedPress={ownedToggle(ownedIds)}
        variantOf={variantOf} onVariantPress={onFinishPress} finishAskable={finishAskable}
        selectedSlotId={selectedSlotId}
        // Which pocket the panels are pointed at. Only on the ACTIVE page: pickerCell is a cell
        // reference, and the same row/col exists on every page.
        activeCell={p.id === page.id ? pickerCell : null}
        multiSelectedIds={multiIds}
        onCellPress={handleAddCell}
        onSlotPress={handleSelectSlot}
        onResizeSlot={handleResizeSlot}
        onReplaceSlot={replaceSelected}
        onEditArtSlot={editSelectedArt}
        onDuplicateSlot={duplicateSelected}
        onRemoveSlot={removeSelected}
        onDeselectSlot={() => setSelectedSlotId(null)}
        onStyleSlot={() => setSlotStyleOpen(true)}
        onMoveSlot={armMove}
        onTraySlot={selectedSlot?.type === 'card' && selectedSlot.rowSpan === 1 && selectedSlot.colSpan === 1 ? trayToSelected : undefined}
        hintToolbar={!!pocketHint.copy}
        // MIC-126: the pop-over lights Similar while the guide asks for a look-alike, as the phone sheet does.
        pocketHot={GUIDE_V2 && walkthrough.step === 'lookalike' ? 'similar' : 'fill'}
        toolbarPlacement={view.pocketBar}
        // MIC-135 / MIC-126 (live for everyone, verify QA 2027-01-01): the pocket's menu steps aside
        // while Fill page is open over it (the previews, or the older dialog, whose description and
        // line options it covered at 1280), and while a cap wall's dialog is up (the account sheet it
        // hides itself for). It comes back when they close if the pocket is still picked.
        slotToolbar={!(phone && editing && canEdit) && !autoFillOpen && !capGate.wall}
        pageNumber={binder.pages.findIndex((x) => x.id === p.id) + 1 || undefined}
        onSplitSlot={selectedSlot && canSplitSlice(selectedSlot) ? splitSelected : undefined}
        onSimilarSlot={similarAvailable() ? findSimilarToSelected : undefined}
        onColorsSlot={findColorsOfSelected}
        onAutoFillSlot={() => {
          track('autofill.open', { guest: store.tier === 'guest', source: 'card_bar' });
          setAutoFillOpen(true);
        }}
        onPickCopySlot={pickCopyForSelected}
        dropTargets={p.id === page.id ? dropTargets : undefined}
        lift={HAND ? lift : undefined}
        onLift={onLift}
        // The phone's single page drops through the same path when the hand is on (owner,
        // 2026-11-11: "unable to drag a card back from page into my hand").
        {...(role === 'current' || (role === 'single' && HAND)
          ? {
              onCrossDrop: (slotId: string, x: number, y: number) => handleCrossDrop(p.id, slotId, x, y),
              onDragStart: () => startColumnDrag(1),
            }
          : { onDropSlot: handleDropSlot, onDragStart: armTrash })}
      />
      {p.id === page.id ? (
        <PageWearBar
          binder={binder}
          page={p}
          // In beta (betaFeatures.ts): the page bar's Art view chip is offered to the testing accounts only.
          artViews={canEditArtView(user?.id) ? { locked: artViewsLocked, onLocked: onArtViewsLocked } : undefined}
          hint={!pocketHint.copy && !!pageHint.copy}
          barRef={p.id === page.id ? pageBarRef : undefined}
          // SELECT SEVERAL POCKETS acts on a SELECTION on this page. Gone while the picker is
          // aimed at a pocket (the two modes are mutually exclusive in code) and on an empty
          // page, which has nothing to select.
          select={
            !pickerCell && p.slots.length > 0
              ? {
                  on: selectMode,
                  count: multiIds.size,
                  onToggle: () => {
                    setSelectMode((v) => {
                      if (v) clearMulti();
                      return !v;
                    });
                    setSelectedSlotId(null);
                  },
                  onActions: () => setMultiActionsOpen(true),
                }
              : undefined
          }
        />
      ) : null}
      </View>
    );
  };

  // Page-level editing tools, sat beside the title/description fields at the top so the bottom of
  // the editor is free for the slice tray.
  /**
   * THE EDITING TOOLS, AS ICONS, IN THE HEADER.
   *
   * They used to be a card of labelled pills inside the details dialog: two clicks and a scroll to
   * reach Undo. As symbols they fit in chrome this screen already draws, which is the only place a
   * control is free — anything in the flow above the binder pushes the binder down and shrinks it.
   *
   * Each one keeps its old behaviour exactly; only the label became a glyph, and every button
   * carries its words in `accessibilityLabel` so the meaning is not lost with the text.
   */
  /**
   * THE EDITING TOOLS, AS ICONS, IN THE HEADER — but in three scopes, not one row.
   *
   * They arrived as six glyphs at a 2px gap with no separator, no container and no label, and the
   * eye groups by adjacency: everything read as "things that act on this page". Two of them do not.
   *
   *   - Undo and redo swap a whole binder-list snapshot (see store/binders.tsx's history), so one
   *     press can roll back an edit made on a different page. Session-wide, the widest scope here,
   *     and it sat first in a run that read as "page".
   *   - "+" appends a page at the END of the binder and does not navigate. On a twelve-page binder
   *     it makes page thirteen and leaves you on page four.
   *   - Duplicate, send and delete are the only true current-page operations.
   *
   * So: a hairline after history, then one bordered group whose first element is the page's own
   * number. The container is the cheapest true statement of scope — no prose, no extra row — and
   * on a two-page spread the badge is the only thing on screen that answers "which of these two
   * would the ✕ delete".
   */
  const editIcons = (
    <View style={styles.iconBar}>
      <IconBtn glyph="↶" label="Undo" onPress={store.undo} disabled={!store.canUndo} testID="tool-undo" />
      <IconBtn glyph="↷" label="Redo" onPress={store.redo} disabled={!store.canRedo} testID="tool-redo" />
      <View style={styles.groupRule} />
      <View style={styles.pageGroup}>
        {/* THE PAGE BADGE ("1/3") AND DUPLICATE ARE GONE (owner, 2026-10-30, from an iPhone 13
            mini): the row wrapped, which left the Art chip and the gear each alone on a row of
            its own. The badge opened the page's details, which the title over the page still
            opens, and the page number is on the strip; duplication was unused. */}
        <IconBtn
          glyph="+"
          // THE ONE THAT CARRIES ITS WORDS. People were reported not to find this at all: a bare
          // `+` in a row of six symbols is only legible to someone who already knows it is there,
          // and its meaning lived in a tooltip that needs a pointer and a guess to reach.
          word="Page"
          // Named for what it does. "Add a page", beside three this-page tools, read as "insert one
          // here" — which it has never done.
          label="Add a page at the end"
          testID="tool-add-page"
          onPress={handleAddPage}
        />
        {/* Arrange: the cards this page has, seated several ways (docs/ARRANGE.md). Carries its
            word like "+ Page" does: a bare glyph for a feature nobody has seen yet is a riddle. */}
        <IconBtn glyph="☷" word="Arrange" wordOnly={phone} label="Arrange the cards on this page (G)" onPress={() => setArrangeOpen(true)} testID="tool-arrange" />
        {/* Complete: fill the empty pockets from what the page holds. C on a keyboard. Wrapped so
            the seeded walkthrough can measure it (completeRef); collapsable={false} keeps the
            wrapper a real view on Android. */}
        <View ref={completeRef} collapsable={false}>
          <IconBtn
            glyph="✦"
            word="Complete"
            wordOnly={phone}
            label="Complete this page: fill the empty pockets from the cards already here (C)"
            onPress={() => setCompleteOpen(true)}
            disabled={!page.slots.some((s) => s.cardId) || page.slots.length >= page.rows * page.cols}
            testID="tool-complete"
          />
        </View>
        {/* Send this page into ANOTHER of your binders (copy, or move it out of this one). */}
        {store.userBinders.some((b) => b.id !== binder.id) ? (
          <IconBtn
            glyph="➦"
            label="Send this page to another binder"
            onPress={() => setSendPageOpen(true)}
            testID="tool-send-page"
          />
        ) : null}
        {binder.pages.length > 1 ? (
          <IconBtn
            glyph="✕"
            label="Delete this page"
            tone="danger"
            testID="tool-delete-page"
            onPress={() =>
              askDeletePage()
            }
          />
        ) : null}
      </View>
    </View>
  );

  /**
   * HOW THE WHOLE BINDER LOOKS — shown under the view chips, behind the gear.
   *
   * Page size was already binder-wide; background now is too. A binder is one object, and letting
   * each page carry its own colour let one drift into a patchwork nobody chose — invisible until
   * you flipped onto the odd page out. Both live with the other "how this binder shows itself"
   * choices instead of in a per-page tools card.
   */
  const binderLookSettings = editing ? <BinderLook
      binder={binder}
      page={page}
      showToast={showToast}
      binderLocked={coversLocked}
      onBinderLocked={onBinderLocked}
      tracksLocked={tracksLocked}
      onTracksLocked={onTracksLocked}
    /> : null;

  /**
   * ONE SOURCE OF TRUTH FOR THE HEADER'S CONTENT BOX. The header row and the floating title take
   * the same insets, so the title's centre IS the centre of the space the pages get — which is the
   * whole point of floating it.
   */
  const headerInset = {
    paddingLeft: (artworkDocked ? artworkWidth : 0) + Spacing.three,
    paddingRight: (pickerDocked ? pickerWidth : 0) + Spacing.three,
  };
  // How much the title may claim before it would sit under a side group. Symmetric by construction
  // — any equal inset keeps the centre — so it is the WIDER side, doubled, that has to clear.
  const headerContentW = width - headerInset.paddingLeft - headerInset.paddingRight;
  const titleMaxW = Math.max(120, headerContentW - 2 * (headerRightW + Spacing.three));

  /**
   * THE HEADER'S PIECES, built once and arranged twice: one row on a wide screen, two on a phone
   * (see the phone branch in the render). Splitting what a control IS from where it sits is what
   * lets the phone layout move things without a second copy of every handler to keep in step.
   */
  /** The one mode switch, shared by the button and the E key. */
  const toggleEditing = () => {
    setEditingWanted((e) => !e);
    setSelectedSlotId(null);
    clearMulti();
    setMultiActionsOpen(false);
  };
  const titleWords = binder.title || (editing ? 'Untitled binder' : '');
  const titleA11y = editing ? 'Binder details \u2014 edit the title and description' : 'About this binder';
  const backLink = (
    <Pressable onPress={onClose} hitSlop={10} accessibilityRole="link" accessibilityLabel="Back to My Binders">
      {/* SAYS WHERE IT GOES. Called "Close" it read as closing something ON this page (the cards
          dock, the art dock) and people pressed it and lost the binder they were editing (owner
          decision 2026-09-09). On a phone the arrow alone carries it; the words stay in the label. */}
      {phone ? (
        <Text style={[styles.headerAction, styles.phoneBack, { color: theme.text }]}>{'\u2190'}</Text>
      ) : (
        // A chip, like the mode button across from it (owner, 2026-11-05): outlined, so the one
        // filled pill in the header stays the primary action.
        <View style={styles.backChip}>
          <Text style={styles.backChipText}>{'\u2190 Back to My Binders'}</Text>
        </View>
      )}
    </Pressable>
  );
  /** A guest can sign in or sign up at any time (owner, 2026-11-05), not only when a wall asks. */
  const signInChip = user?.is_anonymous ? (
    <Pressable onPress={() => setWalkthroughAuthOpen(true)} hitSlop={8} accessibilityRole="button" testID="binder-sign-in">
      <View style={[styles.signInChip, phone && styles.signInChipPhone]}>
        <Text style={[styles.signInChipText, phone && styles.signInChipTextPhone]}>Sign in</Text>
      </View>
    </Pressable>
  ) : null;
  /** The art panel's own button, phone only: with no rail there is nothing else to press. */
  const artToggle =
    phone && editing ? (
      <Pressable
        onPress={() => setArtworkOpen((v) => !v)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityState={{ expanded: artworkOpen }}
        accessibilityLabel={artworkOpen ? 'Close your artwork and inserts' : 'Open your artwork and inserts'}
        testID="phone-art-toggle">
        <View style={[pillChip.base, artworkOpen && pillChip.active]}>
          <Text style={[pillChip.text, artworkOpen && pillChip.textActive]}>Art</Text>
        </View>
      </Pressable>
    ) : null;
  const printLink = (
    <Pressable onPress={() => setPrintOpen(true)} hitSlop={10} accessibilityLabel="Print fill sheets">
      <Text style={[styles.headerAction, { color: theme.text }]}>Print</Text>
    </Pressable>
  );
  /**
   * THIS PAGE AS A PICTURE (owner, 2026-11-05): drawn here at full resolution, our mark bottom
   * right, and handed to the phone's share sheet (or the clipboard, or a download). Private
   * binders too: nothing leaves the device until the person posts it.
   */
  const pictureInput = () => ({ page, title: binder.title, pageNo: idx + 1, mat: BinderSurface.mat });
  /**
   * A DESKTOP COPIES (owner, 2026-11-06: 'Copy page to Clipboard ... quickly copy to clipboard for
   * pasting elsewhere'). The clipboard write is made inside the tap with a promise of the picture,
   * because a write made after the drawing is refused; see copyPictureToClipboard. A browser whose
   * clipboard takes no pictures saves the file instead.
   */
  const copyPicture = () => {
    if (picturing) return;
    if (!canCopyPicture()) {
      void sharePicture('clipboard');
      return;
    }
    setPicturing(true);
    showToast('Copying the page…');
    void copyPictureToClipboard(() => buildPageImage(pictureInput(), 'image/png')).then((ok) => {
      setPicturing(false);
      if (ok) {
        track('page.picture', { via: 'copied', cards: page.slots.filter((s) => s.cardId).length });
        showToast('Page copied. Paste it anywhere.');
      } else {
        // Refused (Safari without a gesture, a blocked permission): the file is the fallback.
        void sharePicture('clipboard');
      }
    });
  };
  const sharePicture = async (prefer: 'share' | 'clipboard' = 'share') => {
    if (picturing) return;
    setPicturing(true);
    try {
      const blob = await buildPageImage(pictureInput());
      const out = await sharePageImage(blob, pageImageFileName(binder.title, idx + 1), `${binder.title} · page ${idx + 1} · https://michi-maker.com`, prefer);
      track('page.picture', { via: out, cards: page.slots.filter((s) => s.cardId).length });
      if (out === 'copied') showToast('Page copied. Paste it anywhere.');
      else if (out === 'saved') showToast('Picture saved.');
    } catch {
      showToast('The picture did not draw. Try again in a moment.');
    } finally {
      setPicturing(false);
    }
  };
  /**
   * THE TOOLS ROW (owner, 2026-09-14). The header used to hold every control in one strip: back,
   * title, history, the page group, likes, settings, select, the track, Print, Share and the mode
   * button, fourteen things with no priority among them. Now the header row is navigation only
   * (back, title, mode) and everything that ACTS sits on a row of its own under it, in scope
   * order: history, this page, then the binder (settings, select, likes, track, Print, Share).
   * The phone already laid it out this way; the wide screen now does the same.
   */
  let toolItems: ReactNode = null;
  let primaryAction: ReactNode = null;
  if (canEdit) {
    toolItems = (
      <>
        {artToggle}
        {editing ? editIcons : null}
        {editing ? <View style={styles.groupRule} /> : null}
        {/* LIKES, PRINT AND SHARE ARE FOR LOOKING, NOT MAKING (owner, 2026-09-15): they show while
            viewing and step aside while editing, so the editing row holds only editing. Selecting
            several pockets lives on the page bar now, beside the page's other controls. */}
        {!editing && isSupabaseConfigured && likeCount !== null ? (
          <Tipped text="See who liked this binder">
            <Pressable
              onPress={() => setLikesOpen(true)}
              hitSlop={8}
              accessibilityLabel="See who liked this binder"
              style={styles.likeChip}>
              <Text style={styles.likeChipHeart}>{'\u2665'}</Text>
              <Text style={styles.likeChipText}>{likeCount}</Text>
            </Pressable>
          </Tipped>
        ) : null}
        <TrackPill />
        {!editing ? printLink : null}
        {/* PUBLIC OR PRIVATE, SAID OUT LOUD (owner, 2026-10-13): the owner's binders carry a chip
            beside Share, so which way a binder faces is read at a glance rather than found inside
            the sheet. Owner only: to anyone else a binder they can see is public by definition. */}
        {!editing && isSupabaseConfigured && store.canEdit && !phone ? (
          <Tipped text={visibilityChip(shareVisibility(!!binder.isPublic, ownProfile?.is_public)).tip}>
            <Pressable
              onPress={() => setShareOpen(true)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`${visibilityChip(shareVisibility(!!binder.isPublic, ownProfile?.is_public)).label} binder, open sharing`}
              testID="visibility-chip"
              // Public only when others can really see it (MIC-025): a public binder of a private
              // profile reads HIDDEN, in the private colours.
              style={[styles.visChip, shareVisibility(!!binder.isPublic, ownProfile?.is_public) === 'public' ? styles.visChipPublic : styles.visChipPrivate]}>
              <Text style={[styles.visChipText, shareVisibility(!!binder.isPublic, ownProfile?.is_public) === 'public' ? styles.visChipTextPublic : styles.visChipTextPrivate]}>
                {visibilityChip(shareVisibility(!!binder.isPublic, ownProfile?.is_public)).label.toUpperCase()}
              </Text>
            </Pressable>
          </Tipped>
        ) : null}
        {!editing && isSupabaseConfigured ? (
          <Pressable onPress={() => setShareOpen(true)} hitSlop={10}>
            <Text style={[styles.headerAction, { color: theme.text }]}>Share</Text>
          </Pressable>
        ) : null}
        {/* The shortcuts card, on request. A keyboard thing, so only where there is one, and an
            editing thing, so only while editing. */}
        {editing && Platform.OS === 'web' && !phone ? (
          <Tipped text="Keyboard shortcuts">
            <Pressable
              onPress={() => (shortcutsShown ? dismissShortcuts() : setShortcutsOpen(true))}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Keyboard shortcuts"
              testID="binder-shortcuts-btn">
              <Text style={[styles.headerAction, { color: theme.textSecondary }]}>{'⌨'}</Text>
            </Pressable>
          </Tipped>
        ) : null}
        {/* The view settings, in both modes, and LAST in both (owner, 2026-10-16): it used to sit
            before the viewing-only items, so it changed neighbours with every mode switch. Named,
            not a bare gear: a gear in a row of glyphs was one more thing to guess at. */}
        <Tipped text="How this binder looks: page size, background, page style, sleeves">
          <Pressable
            onPress={() => setSettingsOpen(true)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="View settings"
            testID="binder-settings-btn">
            {/* On a phone while editing the row is full, and the name is what pushed it past the
                edge; the gear keeps its accessible name. Everywhere else it is named. */}
            <Text style={[styles.headerAction, { color: theme.text }]}>{phone ? '⚙' : '⚙ Settings'}</Text>
          </Pressable>
        </Tipped>
      </>
    );
    primaryAction = (
      <Pressable onPress={toggleEditing} hitSlop={10} testID="binder-mode-btn">
        {/* A filled pill so entering/leaving the workbench reads as a real mode change. NAMES THE
            MODE IT SWITCHES TO, both ways round. */}
        <View style={[styles.modeBtn, phone && PHONE_NAV && styles.modeBtnPhone]}>
          {/* Phone (phone-nav): "View" / "Edit", so the binder's name has room (QA 2026-11-11). */}
          <Text style={styles.modeBtnText}>{phone && PHONE_NAV ? (editing ? 'View' : 'Edit') : editing ? 'Viewing Mode' : 'Edit Mode'}</Text>
        </View>
      </Pressable>
    );
  } else if (binder.locked) {
    // A locked reference (the print sampler): view only, no edit, no Duplicate. Print is the whole
    // point of it, though: the sheet's free example is this binder.
    primaryAction = (
      <Pressable onPress={() => setPrintOpen(true)} hitSlop={10} accessibilityLabel="Print fill sheets">
        <View style={styles.modeBtn}>
          <Text style={styles.modeBtnText}>Print</Text>
        </View>
      </Pressable>
    );
    toolItems = <Text style={[styles.headerAction, { color: theme.textSecondary }]}>View only</Text>;
  } else {
    toolItems = (
      <>
        <TrackPill />
        {printLink}
      </>
    );
    primaryAction = (
      <Pressable onPress={handleDuplicate} hitSlop={10}>
        <View style={styles.modeBtn}>
          <Text style={styles.modeBtnText}>Duplicate</Text>
        </View>
      </Pressable>
    );
  }

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex} edges={['top']}>
          {/* Header */}
          {phone ? (
            /**
             * THE PHONE HEADER (owner, 2026-09-13). The wide header is one row with the title floated
             * over all of it. At 390pt that drew the title over "Back to My Binders", pushed Print,
             * Share and the mode button off the right edge, and left undo and redo as the only tools
             * in reach. Two rows here: back, title and the one primary action on top, where they
             * cannot collide; every other tool on a row of its own that scrolls sideways rather
             * than hiding.
             */
            <View style={styles.phoneHeader}>
              <View style={styles.phoneHeaderTop}>
                {backLink}
                <Pressable
                  onPress={() => setBinderInfoOpen(true)}
                  hitSlop={6}
                  style={styles.phoneTitlePress}
                  accessibilityRole="button"
                  testID="binder-title"
                  accessibilityLabel={titleA11y}>
                  <ThemedText type="subtitle" numberOfLines={PHONE_NAV ? 2 : 1} style={[styles.phoneTitleText, PHONE_NAV && styles.phoneTitleTextTwo]}>
                    {titleWords}
                    {editing ? <Text style={styles.titlePen}> ✎</Text> : null}
                  </ThemedText>
                </Pressable>
                {/* UNDO LIVES UP HERE while editing on a phone: the bar below holds the five
                    tools, and undo is the one a slip needs within one tap. Redo is under More. */}
                {editing && canEdit && PHONE_NAV ? (
                  // MIC-017 phone-nav: Undo went down to the bottom bar; Settings and Redo live here.
                  <>
                    <Pressable onPress={store.redo} disabled={!store.canRedo} hitSlop={8} accessibilityRole="button" accessibilityLabel="Redo" testID="tool-redo">
                      <Text style={[styles.phoneUndo, !store.canRedo && styles.phoneUndoOff]}>↷</Text>
                    </Pressable>
                    <Pressable onPress={() => setSettingsOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Settings: this page's tools and how the binder looks" testID="binder-settings-btn">
                      <Text style={styles.phoneUndo}>⚙</Text>
                    </Pressable>
                  </>
                ) : editing && canEdit ? (
                  <Pressable onPress={store.undo} disabled={!store.canUndo} hitSlop={8} accessibilityRole="button" accessibilityLabel="Undo" testID="tool-undo">
                    <Text style={[styles.phoneUndo, !store.canUndo && styles.phoneUndoOff]}>↶</Text>
                  </Pressable>
                ) : null}
                {/* A GUEST'S WAY IN (owner, 2026-11-05): beside the mode pill. The title gives way first. */}
                {signInChip}
                {primaryAction}
              </View>
              {/* While editing, the tools are the bar at the bottom of the screen (PhoneToolBar). */}
              {toolItems && !(editing && canEdit) ? (
                <View style={styles.phoneToolRow} testID="binder-tool-row">
                  {toolItems}
                </View>
              ) : null}
            </View>
          ) : (
            // The picker is a full-height column on the right edge, so the header's own controls
            // have to step aside for it too, otherwise the panel clips the mode button and Share.
            <View style={styles.headerWrap}>
            <View style={[styles.header, headerInset]}>
              {backLink}
              {/* TAP THE TITLE TO EDIT IT. Tapping opens the binder's details while editing (its name
                  and description) and, while reading, the description on its own. Keyed to MODE,
                  not permission. Floated so it centres on the pages, not on what the buttons leave. */}
              <View pointerEvents="box-none" style={[styles.titleFloat, headerInset]}>
                <Pressable
                  onPress={() => setBinderInfoOpen(true)}
                  onHoverIn={binderHover.onHoverIn}
                  onHoverOut={binderHover.onHoverOut}
                  hitSlop={6}
                  style={[styles.titlePress, { maxWidth: titleMaxW }]}
                  accessibilityRole="button"
                  testID="binder-title"
                  accessibilityLabel={titleA11y}>
                  {/* THE PEN SAYS IT OPENS (owner, 2026-10-14). A plain title gave no sign that a
                      tap renames the binder, so people hunted the settings for the field. */}
                  <ThemedText type="subtitle" numberOfLines={1} style={styles.titleText}>
                    {titleWords}
                    {editing ? <Text style={styles.titlePen}> ✎</Text> : null}
                  </ThemedText>
                </Pressable>
                {binderHover.shown ? (
                  <AboutHoverCard
                    kicker={binder.title || 'This binder'}
                    text={binder.description?.trim() || BINDER_DESCRIPTION_PLACEHOLDER}
                    style={styles.titleHover}
                  />
                ) : null}
              </View>
              {/* Navigation only: the one primary action sits here, every tool is on the row below. */}
              <View style={styles.headerRight} onLayout={(e) => setHeaderRightW(e.nativeEvent.layout.width)}>
                {signInChip}
                {primaryAction}
              </View>
            </View>
            {toolItems ? (
              <View style={[styles.toolbar, headerInset]} testID="binder-tool-row">
                {toolItems}
              </View>
            ) : null}
            </View>
          )}

          {/* Pad the page over by whatever the picker occupies, so the binder sits centred in the
              space it actually has rather than centred in the window with a panel parked on top of
              its right-hand third. The rail's 34px is padded too, for the same reason. */}
          <ScrollView
            // Named, because "does the binder need scrolling" is a question a test has to be able
            // to ask about THIS scroller — the filmstrip and the two panels scroll on purpose.
            testID="binder-scroll"
            // Its own position in the window: the header and any safe-area inset sit above it, and
            // this is the one term of the page's height budget that BinderPages cannot see.
            onLayout={(e) => setViewportTop(e.nativeEvent.layout.y)}
            contentContainerStyle={[
              styles.scroll,
              // A phone's page is width-bound, so the height budget leaves a band under the strip;
              // the page and strip sit in the middle of it rather than pressed up under the header
              // (owner, 2026-11-05).
              phone && editing && canEdit && !phoneFull && styles.scrollPhoneCentred,
              // Edge to edge, and up under the header: no centring band above the page.
              phoneFull && styles.scrollPhoneFull,
              pickerDocked && { paddingRight: pickerWidth },
              artworkDocked && { paddingLeft: artworkWidth },
            ]}>
            {/* Everything this screen stacks above the pages, measured as one height. */}
            <View onLayout={(e) => setCallerChrome(e.nativeEvent.layout.height)}>
            {/* The guide's band (see guideBand): room for the card, so it never lies over the page. */}
            {guideBand ? <View ref={guideBandRef} style={{ height: completeBannerH + GUIDE_BAND_PAD * 2 }} testID="walkthrough-band" /> : null}
            {/* Read-only because another tab of this browser owns editing — see EditLockBanner. */}
            <EditLockBanner />
            {/* Read-only because the contest froze it. A different lock, so a different banner:
                one of these you can take back with a click, the other you cannot. */}
            <ContestLockBanner finalist={contestLock} />
            <SaveErrorBanner />
            {/* THE EDITOR'S ROW OF CHIPS IS GONE - all four of its buttons now live elsewhere.

                Edit mode used to open with a wall of forms above the art; that became this one row
                of chips, which was better but still a row. A row above the binder pushes the binder
                DOWN, and the space above the page feeds the height budget, so every control parked
                here costs page size in the mode where the page matters most.

                Where they went: "Artwork" is redundant - that panel is a permanent rail on the left
                now, so the rail IS the button. "Select" and its Actions moved into the details
                dialog. "Binder details & tools" is a Tools button in the header above, which is
                chrome this screen already draws. The header is also where the gear lives, holding
                the view chips that used to sit on their own row inside BinderPages. */}
            {/* THE DETAILS PANEL IS A DIALOG NOW, not a row that opens here.
                Anything that expands in the flow above the binder pushes the binder DOWN, and the
                space above the page is measured and feeds the height budget — so opening this used
                to move the pages and re-size them at the same time. A dialog changes neither.
                See the ConfirmDialog-style overlay near the other sheets below.

                The description does not print here either. It was a permanent line of centred grey
                text answering a question most visits are not asking, paid for out of the height
                the binder is short of. It lives behind the title now (AboutPopup), which is where
                edit mode already kept it: one home for the words, in both modes. */}
            </View>

            {/* MIC-029: the owner's note on a page the image check holds from visitors. */}
            {store.canEdit && page?.moderationHold ? (
              <View style={styles.holdBanner} testID="page-moderation-hold" accessibilityRole="alert">
                <Text style={styles.holdBannerText}>
                  This page is private because an image on it was flagged for review. It stays visible to you.
                </Text>
              </View>
            ) : null}

            {/* One shared page-browsing surface, arrows · prev·current·next spread · filmstrip ·
                Card labels, identical to the public viewer. Only what each grid *does* differs by
                mode, injected through renderGrid; edit adds the value badge, page-detail inputs and
                filmstrip reordering. */}
            <BinderPages
              binder={binder}
              pageIndex={idx}
              openTo={initialPageIndex}
              onPageChange={changePage}
              coversLocked={coversLocked}
              onCoversLocked={onCoversLocked}
              availableWidth={available}
              // The header, plus the title fields and tools card that edit mode stacks above the
              // art. Until those move beside the page (audit A3) they are simply a cost the page
              // has to be told about, or it fits itself to a window taller than it really has.
              // Edit mode costs a single disclosure row now, not a wall of forms — unless the
              // user opens it, in which case the page yields the space it asked for.
              // Measured, not guessed. This was `editing ? (toolsOpen ? 330 : 130) : 88` — an
              // estimate of chrome the page component cannot see, wrong by about a hundred pixels,
              // and silently wrong again every time anything was added to the editor's header.
              viewportTop={viewportTop + callerChrome}
              viewportBottom={(phone && editing && canEdit ? phoneBarH : 0) + (HAND && editing && canEdit ? (width < 600 ? handH : Math.min(handH, HAND_RESERVE_DESKTOP)) : 0)}
              // A TURN PAST THE LAST PAGE ADDS ONE (owner, 2026-11-05: "moving to the right
              // creates a new page ... up to 1 empty page at the end"): only while editing, and
              // only when the last page holds something, so the binder never trails two blanks.
              growReady={editing && binder.pages.length > 0 && occupiedCells(binder.pages[binder.pages.length - 1]).size > 0}
              onGrow={() => {
                if (store.pageLimitReached(binder.id)) {
                  pageLimitHit();
                  return false;
                }
                store.addPage(binder.id);
                // Straight to the new page: changePage would clamp to the count it still holds.
                setSelectedSlotId(null);
                setPickerCell(null);
                clearMulti();
                setPageIndex(binder.pages.length);
                return true;
              }}
              onPageWidth={setPageWidthUsed}
              onHeightSpare={setSpareNoBand}
              heightSpareAddBack={guideBand ? completeBannerH + GUIDE_BAND_PAD * 2 : 0}
              editable={editing}
              // Binders reachable here come from the signed-in user's own store (userBinders) or
              // are bundled examples, so the viewer is the owner. The public route decides for
              // itself by comparing owner_id (see app/binder/[id].tsx).
              viewerIsOwner
              dragCol={dragCol}
              onReorderPages={
                editing
                  ? (from, to) => {
                      const result = store.reorderPages(binder.id, from, to);
                      // Follow the moved page to where it actually landed — a parity spacer can
                      // shift it past the raw drop index.
                      changePage(result ? result.pageIndex : to);
                      if (result?.blanksInserted)
                        showToast(parityNote('Pages reordered', result.blanksInserted));
                    }
                  : undefined
              }
              // No page header in the flow at all: naming a page happens in the details dialog,
              // and the read-only title line BinderPages draws for itself is a fixed height.
              //
              // Live in BOTH modes: editing, the title opens the page's fields; reading, it opens
              // the page's description. Not offered when there is nothing to read, because a title
              // that opens an empty card is worse than one that does not respond.
              onEditPage={editing || page.description?.trim() || pageFacts ? () => setPageInfoOpen(true) : undefined}
              settingsOpen={settingsOpen}
              onCloseSettings={() => setSettingsOpen(false)}
              settingsExtras={binderLookSettings}
              // THIS PAGE'S TOOLS, IN THE SETTINGS SHEET ON A PHONE (owner, 2026-11-05: Settings
              // "will have everything"): what the bar has no room for, one row of pills.
              // MIC-086 round 6 (27): the same four actions as list rows in the shell sheet, same order.
              settingsActionRows={
                phone && editing && canEdit
                  ? [
                      { key: 'redo', label: 'Redo', glyph: '↷', disabled: !store.canRedo, onPress: () => { setSettingsOpen(false); store.redo(); }, testID: 'phone-more-redo' },
                      { key: 'art', label: 'Your art and inserts', onPress: () => { setSettingsOpen(false); setArtworkOpen(true); }, testID: 'phone-more-art' },
                      ...(store.userBinders.some((b) => b.id !== binder.id)
                        ? [{ key: 'send', label: 'Send page to another binder', onPress: () => { setSettingsOpen(false); setSendPageOpen(true); }, testID: 'phone-more-send' }]
                        : []),
                      ...(binder.pages.length > 1
                        ? [{ key: 'delete', label: 'Delete this page', danger: true, onPress: () => { setSettingsOpen(false); askDeletePage(); }, testID: 'phone-more-delete' }]
                        : []),
                    ]
                  : undefined
              }
              settingsActions={
                phone && editing && canEdit ? (
                  <>
                    <Pressable onPress={() => { setSettingsOpen(false); store.redo(); }} disabled={!store.canRedo} accessibilityRole="button" testID="phone-more-redo" style={[pillChip.base, !store.canRedo && styles.pillOff]}>
                      <Text style={pillChip.text}>↷ Redo</Text>
                    </Pressable>
                    <Pressable onPress={() => { setSettingsOpen(false); setArtworkOpen(true); }} accessibilityRole="button" testID="phone-more-art" style={pillChip.base}>
                      <Text style={pillChip.text}>Your art and inserts</Text>
                    </Pressable>
                    {store.userBinders.some((b) => b.id !== binder.id) ? (
                      <Pressable onPress={() => { setSettingsOpen(false); setSendPageOpen(true); }} accessibilityRole="button" testID="phone-more-send" style={pillChip.base}>
                        <Text style={pillChip.text}>Send page to another binder</Text>
                      </Pressable>
                    ) : null}
                    {binder.pages.length > 1 ? (
                      <Pressable
                        onPress={() => {
                          setSettingsOpen(false);
                          askDeletePage();
                        }}
                        accessibilityRole="button"
                        testID="phone-more-delete"
                        style={[pillChip.base, styles.pillDanger]}>
                        <Text style={[pillChip.text, styles.pillDangerText]}>Delete this page</Text>
                      </Pressable>
                    ) : null}
                  </>
                ) : null
              }
              view={view}
              labels={chipLabels}
              onCoverContext={onCoverContext}
              renderGrid={renderGrid}
            />

            {HAND && editing && canEdit ? (
              <HandTray
                slots={binder.tray ?? []}
                armedId={moving?.pageId === null ? moving.slotId : null}
                markedIds={handMulti}
                onArm={handleTrayArm}
                onDragStart={handleTrayDragStart}
                onDrop={handleTrayDrop}
                onRemove={handleTrayRemove}
                onClear={() => {
                  const n = store.clearTray(binder.id);
                  if (n) quietToast(`Hand cleared, ${n} card${n === 1 ? '' : 's'} removed`, true);
                }}
                onSuggest={() => {
                  if ((binder.tray?.length ?? 0) >= 24) showToast('Your hand is full: 24 cards. Place or clear some first.');
                  else setHandFillOpen(true);
                }}
                onSearch={() => {
                  setPickToHand(true);
                  openPickerAt({ row: 0, col: 0 });
                }}
                ghostOn={ghostOn}
                ghostX={ghostX}
                ghostY={ghostY}
                trayRef={trayRef}
                onHeight={setHandH}
                tools={handTools}
                dropCue={pageDrag}
                quick={handMember ? HAND_QUICK_DEALS : undefined}
                onQuick={(k) => dealHand([k], false)}
                dealing={handDealing}
                note={handNote}
              />
            ) : null}

            {/* DELETING THE BINDER IS NOT AN EDITING TOOL. It sat at the foot of the editor,
                below the pages, where the only reason to scroll past your own binder was to find
                the one control that destroys it. /my-binders already offers it from each tile's
                ⋯ menu, which is the right place: you delete a binder from the shelf, not from
                inside the thing you are working on. */}
          </ScrollView>

          {/* THE PICKED POCKET'S ACTIONS, as a sheet on the tool bar (owner, 2026-11-05): the
              grid's own bar is off on a phone (slotToolbar above), where it wrapped into a column
              over the page. Not while a move is armed: the banner says what to do then. */}
          {phoneSheetShown && selectedSlot ? (
            <PhonePocketSheet
              slot={selectedSlot}
              name={selectedSlot.cardId ? resolveCard(selectedSlot.cardId)?.name : null}
              bottom={phoneBarH}
              onLayoutHeight={setPocketSheetH}
              hint={pocketHint.copy ? { title: pocketHint.copy.title, body: pocketHint.copy.body, onDone: pocketHint.dismiss } : null}
              hot={GUIDE_V2 && walkthrough.step === 'lookalike' ? 'similar' : 'fill'}
              onReplace={replaceSelected}
              onEditArt={selectedSlot.type === 'artwork' && selectedSlot.imageUrl ? editSelectedArt : undefined}
              onAutoFill={selectedSlot.cardId ? () => setAutoFillOpen(true) : undefined}
              onSimilar={selectedSlot.cardId && similarAvailable() ? findSimilarToSelected : undefined}
              onColors={selectedSlot.cardId ? findColorsOfSelected : undefined}
              onMove={armMove}
              onToTray={selectedSlot.type === 'card' && selectedSlot.rowSpan === 1 && selectedSlot.colSpan === 1 ? trayToSelected : undefined}
              onDuplicate={duplicateSelected}
              onPickCopy={selectedSlot.cardId ? pickCopyForSelected : undefined}
              hasCopy={!!selectedSlot.sourceEntryId}
              onStyle={() => setSlotStyleOpen(true)}
              onSplit={canSplitSlice(selectedSlot) ? splitSelected : undefined}
              onRemove={removeSelected}
              onDeselect={() => setSelectedSlotId(null)}
            />
          ) : null}
          {phone && editing && canEdit ? (
            <PhoneToolBar
              onAdd={() => {
                // The first empty pocket of this page; a full page opens on its first pocket.
                const taken = occupiedCells(page);
                let cell: { row: number; col: number } = { row: 0, col: 0 };
                let found = false;
                for (let r = 0; r < page.rows && !found; r += 1) {
                  for (let c = 0; c < page.cols && !found; c += 1) {
                    if (!taken.has(`${r},${c}`)) {
                      cell = { row: r, col: c };
                      found = true;
                    }
                  }
                }
                setSelectMode(false);
                clearMulti();
                openPickerAt(cell);
              }}
              onSelect={() => {
                setSelectMode((v) => {
                  if (v) clearMulti();
                  return !v;
                });
                setSelectedSlotId(null);
              }}
              selectOn={selectMode}
              selectCount={multiIds.size}
              onSelectActions={() => setMultiActionsOpen(true)}
              onComplete={() => setCompleteOpen(true)}
              completeDisabled={!page.slots.some((s) => s.cardId) || page.slots.length >= page.rows * page.cols}
              completeRef={completeRef}
              onArrange={() => setArrangeOpen(true)}
              onSettings={() => setSettingsOpen(true)}
              undo={PHONE_NAV ? { onUndo: store.undo, onRedo: store.redo, canUndo: store.canUndo } : undefined}
              onLayoutHeight={setPhoneBarH}
              corner={
                HAND ? <HandCorner tools={handTools} onToggle={() => setHandTools((t) => !t)} onSpread={() => setSpreadOpen(true)} n={binder.tray?.length ?? 0} /> : undefined
              }
            />
          ) : null}

          {/* THE BOTTOM SLICE TRAY IS GONE. It was a full-width bar pinned under the binder plus a
              150px spacer to stop the page sliding beneath it — 150px of a height budget the page
              never got back, spent on a surface the Artwork panel now does better: taller, beside
              the binder rather than under it, and browsable instead of a single scrolling line.
              Same chips, same drag, same store; the ghost below still belongs to both. */}
          {dragSlice ? (
            <Animated.View pointerEvents="none" style={[styles.dragGhost, ghostStyle]}>
              <SliceThumb slice={dragSlice} style={StyleSheet.absoluteFill} />
            </Animated.View>
          ) : null}
          {/* THE TOP LAYERS (owner, 2026-11-11: "the card being dragged should be on top, and then
              the trashcan ... the hand / page at the lowest"). One body-level layer (TopLayer), so
              no z-index inside the editor can reach over it; inside it, lowest first: the trash
              can, then the card being dragged. */}
          {HAND && editing && canEdit && spreadOpen && phone ? (
            <HandSpread
              slots={binder.tray ?? []}
              dockTop={Math.max(0, windowH - phoneBarH - handH)}
              onClose={() => setSpreadOpen(false)}
              onAdd={(slot) => {
                // The next empty pocket on the page in view, in reading order.
                const taken = occupiedCells(page);
                let cell: { row: number; col: number } | null = null;
                for (let r = 0; r < page.rows && !cell; r += 1) for (let c = 0; c < page.cols && !cell; c += 1) if (!taken.has(`${r},${c}`)) cell = { row: r, col: c };
                setSpreadOpen(false);
                if (!cell) {
                  showToast('This page is full. Turn to a page with room, or clear a pocket.');
                  return;
                }
                const res = store.moveSlotFromTray(binder.id, slot.id, page.id, cell.row, cell.col);
                showToast(res === 'moved' ? `Added to page ${idx + 1}` : 'It does not fit there.', res === 'moved');
              }}
            />
          ) : null}
          {HAND && editing && canEdit ? (
            <TopLayer>
              <TrashCan active={trashOn} bottom={phone ? phoneBarH : 0} onHot={onTrashHot} rectRef={trashRect} />
              {lifted ? (
                <Animated.View pointerEvents="none" style={[styles.liftGhost, { width: lifted.w, height: lifted.h }, liftStyle]}>
                  {lifted.slot.cardId ? (
                    <Image source={{ uri: cardThumbUrl(lifted.slot.cardId, 640) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} />
                  ) : lifted.slot.imageUrl ? (
                    <Image source={{ uri: lifted.slot.imageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} />
                  ) : null}
                </Animated.View>
              ) : null}
              {dragTray?.cardId ? (
                <Animated.View pointerEvents="none" style={[styles.dragGhost, styles.dragGhostCard, trayGhostStyle]}>
                  <Image source={{ uri: cardThumbUrl(dragTray.cardId, 245) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} />
                </Animated.View>
              ) : null}
            </TopLayer>
          ) : dragTray?.cardId ? (
            <Animated.View pointerEvents="none" style={[styles.dragGhost, styles.dragGhostCard, ghostStyle]}>
              <Image source={{ uri: cardThumbUrl(dragTray.cardId, 245) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} />
            </Animated.View>
          ) : null}
        </SafeAreaView>

        {/* "Which finish?" — the one sheet here that edits the COLLECTION rather than the binder.
            Picking raises the confirmation; the write happens on confirm and is reversible from
            the toast, which is why this is a plain confirm and not the type-the-name gate the
            repo reserves for irreversible loss of authored work. */}
        {variantChoice ? (
          <VariantPickerSheet
            visible
            cardId={variantChoice.cardId}
            cardName={variantChoice.cardName}
            current={variantChoice.current}
            quantity={variantChoice.quantity}
            onClose={() => setVariantChoice(null)}
            onPick={(next) => {
              const c = variantChoice;
              setVariantChoice(null);
              const from = chipFor(c.current).label;
              const to = chipFor(next).label;
              const many = c.quantity > 1;
              setConfirm({
                title: 'Change this card in your collection?',
                // Naming the count is not caution, it is accuracy: one row covers the whole lot,
                // so a three-card lot really does change three cards.
                message: `${c.cardName ?? 'This card'} is recorded as ${from}. Setting it to ${to} changes ${
                  many ? `all ${c.quantity} cards in that lot` : 'that card'
                } in your collection, not just this pocket.`,
                confirmLabel: 'Change it',
                onConfirm: () =>
                  applyVariant(c.entryId, next, { variant: c.current, updatedAt: c.updatedAt }),
              });
            }}
          />
        ) : null}

        {/* "Which copy?" - only ever open on top of the card picker, and closing it without an
            answer leaves the pocket empty and the picker where it was, which is a cancel. */}
        {copyChoice ? (
          <CopyPickerSheet
            visible
            cardId={copyChoice.cardId}
            cardName={copyChoice.cardName}
            copies={copyChoice.copies}
            onClose={() => setCopyChoice(null)}
            currentEntryId={copyChoice.currentEntryId}
            onPick={(entryId) => {
              const c = copyChoice;
              setCopyChoice(null);
              // An existing pocket keeps its card and only changes hands; a new one is placed.
              // `null` is an explicit detach, which is why it is not collapsed to undefined here.
              if (c.existing) {
                store.upsertSlot(binder.id, page.id, {
                  row: c.row,
                  col: c.col,
                  sourceEntryId: entryId,
                });
                return;
              }
              placeCardInPocket(c.cardId, c.row, c.col, c.rows, c.cols, entryId ?? undefined, c.cardName);
            }}
          />
        ) : null}

        {/* THE OTHER SIDE. Cards on the right, cut art on the left, both feeding the one pocket
            you have selected — which is why the active pocket had to become unmistakable. */}
        <ArtworkDock
          // On a phone there is no rail to show while it is shut, so shut means absent.
          visible={sidesShown && (!phone || artWantsPanel)}
          collapsed={!artWantsPanel}
          onToggleCollapsed={() => setArtworkOpen((v) => !v)}
          onResize={commitDock('artDockPct')}
          onResizeReset={resetDock('artDockPct')}
          resizeMin={PANEL_MIN_WIDTH}
          resizeMax={dockCeiling(pickerDocked ? pickerWidth : 0)}
          coverTools={
            editing && coverCtx ? (
              <CoverPanel
                ctx={coverCtx}
                view={view}
                canUndo={store.canUndo}
                canRedo={store.canRedo}
                onUndo={store.undo}
                onRedo={store.redo}
                onToast={(m) => showToast(m)}
                surfaceAspect={coverCtx.surfaceAspect}
              />
            ) : undefined
          }
          // The layers tray rides under the dock's head on every tab while a surface is focused.
          coverLayers={
            editing && coverCtx ? (
              <LayersTray
                items={coverCtx.cover.surfaces?.[coverCtx.surface] ?? []}
                selected={coverCtx.selected}
                onSelect={coverCtx.onSelect}
                onChange={(next) => coverCtx.onChange(withSurface(coverCtx.cover, coverCtx.surface, next))}
              />
            ) : undefined
          }
          docked={artworkDocked}
          width={artworkWidth}
          side="left"
          // Done on the dock lets the cover go too: "a surface is focused" and "the dock is open on
          // Cover" are meant to be the same fact.
          onClose={() => {
            setArtworkOpen(false);
            coverCtx?.onClearFocus();
          }}
          armedId={armedSlice?.id ?? null}
          onArm={setArmedSlice}
          onDragStart={handleSliceDragStart}
          onDrop={handleSliceDrop}
          onRemove={handleRemoveSlice}
          onNewSlice={openAddArt}
          usedSignatures={usedSignatures}
          onToast={(m) => showToast(m)}
          // Inserts moved to this side with the artwork: both are "not a card", and the card
          // browser has to stay alone on its own side anyway.
          onPickInsert={handlePickInsert}
          onPickPictureInsert={(url, attribution) => void placePictureInsert(url, attribution, 1, 1)}
          onClear={handleClear}
          ghostOn={ghostOn}
          ghostX={ghostX}
          ghostY={ghostY}
        />

        <CardPicker
          banner={
            walkthrough.copy && walkthrough.step === 'card' ? (
              <WalkthroughBanner copy={walkthrough.copy} onDismiss={walkthrough.dismiss} />
            ) : walkthrough.copy && wantSearch && searchInSheet ? (
              // The sheet covers the ringed pocket, so the line names the ＋ below it instead.
              <WalkthroughBanner copy={{ ...walkthrough.copy, arrow: 'down', body: 'Tap the Theme button below, then press ＋ on a card.' }} onDismiss={walkthrough.dismiss} />
            ) : undefined
          }
          // Same on a phone: the sheet is up while a pocket has asked for it, and gone otherwise.
          visible={sidesShown && (!phone || cardsWantsPanel)}
          page={page}
          cell={pickerCell}
          // Hand Search borrows pocket (0,0) only to open the sheet; its card is not the subject.
          slot={pickToHand ? undefined : slotAtCell}
          toHand={pickToHand}
          onClose={closePicker}
          onPickCard={handlePickCard}
          onPickVUnion={handlePickVUnion}
          onPickCards={handlePickCards}
          onAddAllResults={HAND && editing && canEdit ? (ids, _cards, total) => setAddAll({ ids, total }) : undefined}
          // TWO BUTTONS, NOT A QUESTION (owner, 2026-11-11: "(Add to hand) | (Add to Page)").
          pickCardsActions={HAND && editing && canEdit ? HAND_PICK_ACTIONS : undefined}
          onPickArtwork={handlePickArtwork}
          onSaveSlices={(slices) => {
            // The embedded studio disables Save past the cap; this is the belt-and-braces guard.
            if (artCapBlocks(slices.length)) return;
            addSavedSlices(slices);
            closePicker();
            showToast(`Saved ${slices.length} slice${slices.length === 1 ? '' : 's'} to your tray`);
          }}
          trayCount={keptArtworks}
          trayLimit={store.limits.artUploads}
          guest={store.tier === 'guest'}
          dense={HAND && pickToHand && !phone}
          onPickInsert={handlePickInsert}
          onPickPictureInsert={(url, attribution, rs, cs) => {
            if (placePictureInsert(url, attribution, rs, cs)) closePicker();
          }}
          onClear={handleClear}
          initialSimilar={similarSeed ?? undefined}
          paletteSeed={paletteSeed}
          onSimilarLocked={() => capGate.hit(similarityWall(store.tier, 'binder_editor'))}
          // "+N more matches" under a metered artwork search. The same cap gate every other
          // wall uses, so an eligible member gets the free PRO trial in one press rather than a
          // toast pointing at the plans page.
          onThemeLocked={() => capGate.hit(themeSearchWall(store.tier, 'binder_editor'))}
          onToast={(m) => showToast(m)}
          // The Artwork tab is the slice tray now, so it takes the tray's wiring: the same handlers
          // the bottom tray uses, so a piece behaves identically whichever surface you pick it up
          // from, and the drag ghost is the same one.
          armedSliceId={armedSlice?.id ?? null}
          onArmSlice={setArmedSlice}
          onSliceDragStart={handleSliceDragStart}
          onSliceDrop={handleSliceDrop}
          onRemoveSlice={handleRemoveSlice}
          onOpenStudio={openAddArt}
          ghostOn={ghostOn}
          ghostX={ghostX}
          ghostY={ghostY}
          collapsed={!cardsWantsPanel}
          onToggleCollapsed={() => setCardsCollapsed((v) => !v)}
          collapsedLabel="Cards"
          trayHead={
            editing && !HAND ? (
              <CardTray
                slots={binder.tray ?? []}
                armedId={moving?.pageId === null ? moving.slotId : null}
                onArm={handleTrayArm}
                onDragStart={handleTrayDragStart}
                onDrop={handleTrayDrop}
                onRemove={handleTrayRemove}
                large={view.trayLarge}
                onToggleLarge={() => view.setPref('trayLarge', !view.trayLarge)}
                onClear={() => {
                  const n = store.clearTray(binder.id);
                  if (n) quietToast(`Tray cleared, ${n} card${n === 1 ? '' : 's'} removed`, true);
                }}
                ghostOn={ghostOn}
                ghostX={ghostX}
                ghostY={ghostY}
                trayRef={trayRef}
              />
            ) : undefined
          }
          onResize={commitDock('cardsDockPct')}
          onResizeReset={resetDock('cardsDockPct')}
          resizeMin={PANEL_MIN_WIDTH}
          resizeMax={dockCeiling(artworkDocked ? artworkWidth : 0)}
          docked={pickerDocked}
          dockWidth={pickerWidth}
        />

        {/* The Arrange bar floats over the page it previews; the sheet renders nothing when closed. */}
        {/* Clear of what is pinned at the bottom (MIC-039 p17): the phone tool bar, and on a
            desktop the hand, whose hint line the bar used to sit on. */}
        <View style={[styles.arrangeFloat, { bottom: 8 + (phone ? (editing && canEdit ? phoneBarH : 0) : HAND && editing && canEdit ? Math.min(handH, HAND_RESERVE_DESKTOP) : 12) }]}>
          <ArrangeSheet
            visible={arrangeOpen}
            page={page}
            // The facing page of the open spread (BinderPages pairs 2·3, 4·5, …; page 1 faces the
            // cover), offered when the binder is double-sided. The sheet checks the shapes match.
            facing={arrangeFacing}
            onPreview={setArrangePreview}
            onClose={() => {
              setArrangeOpen(false);
              setArrangePreview(null);
            }}
            onApply={(what, moves, art) => {
              const moved = store.arrangeSlots(binder.id, moves, art);
              setSelectedSlotId(null);
              showToast(moved || art.length ? `${what} · ${moved} pocket${moved === 1 ? '' : 's'} moved` : 'Already seated that way', moved > 0 || art.length > 0);
            }}
          />
        </View>

        <CompletePageSheet
          visible={completeOpen}
          page={page}
          onClose={() => setCompleteOpen(false)}
          onPlaced={handleAutoFillPlaced}
          onSimilarLocked={() => capGate.hit(similarityWall(store.tier, 'binder_editor'))}
          onTasted={onSheetTasted}
        />
        {HAND && handMultiOpen && handMulti.size > 0 && MODAL_SHELL ? (
          // MIC-086 ('dev'): the same two actions on the one modal shell (the DialogCard below is unchanged).
          <HandSelectionSheet
            cardIds={(binder.tray ?? []).filter((x) => handMulti.has(x.id) && x.cardId).sort((a, b) => a.col - b.col).map((x) => x.cardId!)}
            count={handMulti.size}
            pageRoom={pageRoom}
            onClose={() => { setHandMultiOpen(false); setHandMulti(new Set()); }}
            onAddToPage={() => {
              // This page's empty pockets, in reading order, for the picked cards in hand order.
              const ids = [...(binder.tray ?? [])].sort((a, b) => a.col - b.col).filter((x) => handMulti.has(x.id));
              const taken = new Set(occupiedCells(page));
              let placed = 0;
              for (const t of ids) {
                let cell: { row: number; col: number } | null = null;
                for (let r = 0; r < page.rows && !cell; r += 1) for (let c = 0; c < page.cols && !cell; c += 1) if (!taken.has(`${r},${c}`)) cell = { row: r, col: c };
                if (!cell) break;
                if (store.moveSlotFromTray(binder.id, t.id, page.id, cell.row, cell.col) === 'moved') {
                  taken.add(`${cell.row},${cell.col}`);
                  placed += 1;
                }
              }
              setHandMultiOpen(false);
              setHandMulti(new Set());
              const left = ids.length - placed;
              showToast(`${placed} added to this page${left ? `; ${left} stayed in your hand (no room)` : ''}`, placed > 0);
            }}
            onRemove={() => {
              for (const id of handMulti) store.removeTraySlot(binder.id, id);
              const n = handMulti.size;
              setHandMultiOpen(false);
              setHandMulti(new Set());
              showToast(`${n} removed from your hand`, true);
            }}
          />
        ) : null}
        {HAND && handMultiOpen && handMulti.size > 0 && !MODAL_SHELL ? (
          <DialogCard visible title={`${handMulti.size} card${handMulti.size === 1 ? '' : 's'} from your hand`} onClose={() => { setHandMultiOpen(false); setHandMulti(new Set()); }} maxWidth={380}>
            <View style={{ gap: Spacing.two }} testID="hand-multi-sheet">
              <Pressable
                accessibilityRole="button"
                testID="hand-multi-page"
                style={({ pressed }) => [styles.handMultiBtn, styles.handMultiPrimary, pressed && { opacity: 0.85 }]}
                onPress={() => {
                  // This page's empty pockets, in reading order, for the picked cards in hand order.
                  const ids = [...(binder.tray ?? [])].sort((a, b) => a.col - b.col).filter((x) => handMulti.has(x.id));
                  const taken = new Set(occupiedCells(page));
                  let placed = 0;
                  for (const t of ids) {
                    let cell: { row: number; col: number } | null = null;
                    for (let r = 0; r < page.rows && !cell; r += 1) for (let c = 0; c < page.cols && !cell; c += 1) if (!taken.has(`${r},${c}`)) cell = { row: r, col: c };
                    if (!cell) break;
                    if (store.moveSlotFromTray(binder.id, t.id, page.id, cell.row, cell.col) === 'moved') {
                      taken.add(`${cell.row},${cell.col}`);
                      placed += 1;
                    }
                  }
                  setHandMultiOpen(false);
                  setHandMulti(new Set());
                  const left = ids.length - placed;
                  showToast(`${placed} added to this page${left ? `; ${left} stayed in your hand (no room)` : ''}`, placed > 0);
                }}>
                <Text style={styles.handMultiPrimaryText}>Add to this page</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                testID="hand-multi-remove"
                style={({ pressed }) => [styles.handMultiBtn, pressed && { opacity: 0.85 }]}
                onPress={() => {
                  for (const id of handMulti) store.removeTraySlot(binder.id, id);
                  const n = handMulti.size;
                  setHandMultiOpen(false);
                  setHandMulti(new Set());
                  showToast(`${n} removed from your hand`, true);
                }}>
                <Text style={styles.handMultiText}>Remove from hand</Text>
              </Pressable>
            </View>
          </DialogCard>
        ) : null}
        {HAND && multiPick ? (
          <HandOrPageSheet
            count={multiPick.ids.length}
            handRoom={Math.min(handRoom, multiFresh.length)}
            pageRoom={pageRoom}
            first={multiPick.first}
            onPick={pickHandOrPage}
            onClose={() => setMultiPick(null)}
          />
        ) : null}
        {HAND && addAll ? (
          <PlaceSheet
            title={addAll.total > addAll.ids.length ? `Add the first ${addAll.ids.length.toLocaleString('en-US')} of ${addAll.total.toLocaleString('en-US')} cards` : `Add all ${addAll.ids.length} cards`}
            count={addAll.ids.length}
            options={[
              { key: 'hand' as const, title: 'Add to hand', detail: handRoom <= 0 ? 'Your hand is full (24 cards)' : addAllDetail(addAllHand, handRoom, 'a hand holds 24'), room: addAllHand.add.length ? handRoom : 0 },
              { key: 'binder' as const, title: 'Add to binder', detail: `${addAllDetail(addAllBinder, addAllBack.room, pagesLimit)}${addAllBinder.add.length && addAllBack.room > 0 ? `, from page ${addAllBack.startPage + 1}` : ''}`, room: addAllBinder.add.length ? addAllBack.room : 0 },
            ].sort((a) => (a.key === (pickToHand ? 'hand' : 'binder') ? -1 : 1))}
            onPick={pickAddAll}
            onClose={() => setAddAll(null)}
          />
        ) : null}
        {HAND ? (
          <CompletePageSheet
            visible={handFillOpen}
            page={page}
            hand={Math.max(1, 24 - (binder.tray?.length ?? 0))}
            // Left out: what the hand holds AND what the page already shows (owner, 2026-11-11).
            handHas={new Set([...(binder.tray ?? []), ...page.slots].map((s) => s.cardId).filter((id): id is string => !!id))}
            onClose={() => setHandFillOpen(false)}
            onPlaced={(placements, label) => {
              const n = store.addCardsToTray(binder.id, placements.map((p) => p.cardId).filter((id): id is string => !!id).slice(0, 24));
              quietToast(n ? `${n} card${n === 1 ? '' : 's'} dealt to your hand: ${label}` : 'Those cards are already in your hand', true);
            }}
            onSimilarLocked={() => capGate.hit(similarityWall(store.tier, 'binder_editor'))}
            onTasted={onSheetTasted}
          />
        ) : null}

        <AutoFillSheet
          visible={autoFillOpen}
          seedCardId={selectedSlot?.cardId ?? null}
          page={page}
          onClose={() => setAutoFillOpen(false)}
          returnTo={selectedSlot ? `/binder/${binderId}?edit=1&fill=${idx}.${page.slots.indexOf(selectedSlot)}` : undefined}
          onPlaced={handleAutoFillPlaced}
          onComposeAll={handleComposeAll}
          onSimilarLocked={() => capGate.hit(similarityWall(store.tier, 'binder_editor'))}
          onTasted={onSheetTasted}
        />

        {/* Mounted only while open, keyed by seed: each invocation gets fresh state, so the
            build effect never resets anything synchronously. */}
        {composeAll ? (
        <ComposeAllSheet
          key={composeAll.seed.id}
          visible
          seed={composeAll.seed}
          page={page}
          pool={composeAll.pool}
          onClose={() => setComposeAll(null)}
          onKeep={handleKeepComposed}
        />
        ) : null}

        {/* BINDER DETAILS — over the binder, never above it, and opened by tapping the title.

            TWO DIALOGS, ONE TAP, chosen by MODE rather than by permission. Editing, the title is a
            way into the binder's own fields. Reading, it is a way to the description and nothing
            else: an owner looking at their binder is doing the same thing a visitor is, and a form
            that appears because of who you are rather than what you are doing is a surprise. */}
        {binderInfoOpen && !editing ? (
          <AboutPopup
            kicker={binder.title || 'This binder'}
            text={binder.description?.trim() || BINDER_DESCRIPTION_PLACEHOLDER}
            onClose={() => setBinderInfoOpen(false)}
          />
        ) : binderInfoOpen && MODAL_SHELL ? (
          // MIC-086 ('dev'): the same fields on the one modal shell; Done is the footer's one button.
          <DetailsShell
            title="Binder details"
            onClose={() => setBinderInfoOpen(false)}
            width={560}
            testID="binder-info-v2"
            primary={{ label: 'Done', onPress: () => setBinderInfoOpen(false), testID: 'binder-info-done' }}>
            <BinderFields binder={binder} />
          </DetailsShell>
        ) : binderInfoOpen ? (
          <Modal visible transparent animationType="fade" onRequestClose={() => setBinderInfoOpen(false)}>
            <View style={sheet.dialogBackdrop}>
              <Pressable style={StyleSheet.absoluteFill} onPress={() => setBinderInfoOpen(false)} />
              <ThemedView type="backgroundElement" style={styles.toolsCard}>
                <View style={styles.toolsHead}>
                  <ThemedText type="subtitle">Binder details</ThemedText>
                  <Pressable onPress={() => setBinderInfoOpen(false)} hitSlop={10} testID="binder-info-done">
                    <Text style={[styles.headerAction, styles.primaryText]}>Done</Text>
                  </Pressable>
                </View>
                {/* Scrolls, like the page dialog: the track carousel made the fields taller than the
                    300 the plain View was sized to, and they spilled past the card's edge. */}
                <ScrollView contentContainerStyle={styles.binderFields} keyboardShouldPersistTaps="handled">
                  <BinderFields binder={binder} />
                </ScrollView>
              </ThemedView>
            </View>
          </Modal>
        ) : null}

        {/* PAGE DETAILS — opened by tapping the page's own title above it, and split by mode
            exactly the way the binder's is. */}
        {/* ONE POCKET'S OWN COLOUR. A card's sleeve or an art piece's backing, over the page's and the
            binder's; "Use page's" hands it back. */}
        {slotStyleOpen && selectedSlot && MODAL_SHELL ? (
          // MIC-086 ('dev'): one pocket's colours on the one modal shell.
          <DetailsShell
            title={selectedSlot.type === 'artwork' ? 'This art piece' : 'This pocket'}
            subtitle="Its own colours, over the page's."
            onClose={() => setSlotStyleOpen(false)}
            testID="slot-style-v2"
            primary={{ label: 'Done', onPress: () => setSlotStyleOpen(false), testID: 'slot-style-done' }}>
            <PocketWear binder={binder} page={page} slot={selectedSlot} />
          </DetailsShell>
        ) : slotStyleOpen && selectedSlot ? (
          <Modal visible transparent animationType="fade" onRequestClose={() => setSlotStyleOpen(false)}>
            <View style={sheet.dialogBackdrop}>
              <Pressable style={StyleSheet.absoluteFill} onPress={() => setSlotStyleOpen(false)} />
              <ThemedView type="backgroundElement" style={[styles.toolsCard, { maxWidth: 420 }]}>
                <View style={styles.toolsHead}>
                  <ThemedText type="subtitle">{selectedSlot.type === 'artwork' ? 'This art piece' : 'This pocket'}</ThemedText>
                  <Pressable onPress={() => setSlotStyleOpen(false)} hitSlop={10} testID="slot-style-done">
                    <Text style={[styles.headerAction, styles.primaryText]}>Done</Text>
                  </Pressable>
                </View>
                <PocketWear binder={binder} page={page} slot={selectedSlot} />
              </ThemedView>
            </View>
          </Modal>
        ) : null}
        {pageInfoOpen && !editing ? (
          <AboutPopup
            kicker={page.title || `Page ${idx + 1}`}
            text={pageAboutText(page.description, pageFacts) || PAGE_DESCRIPTION_PLACEHOLDER}
            onClose={() => setPageInfoOpen(false)}
          />
        ) : pageInfoOpen && MODAL_SHELL ? (
          // MIC-086 ('dev'): the page's fields on the one modal shell.
          <DetailsShell
            title={`Page ${idx + 1} details`}
            onClose={() => setPageInfoOpen(false)}
            width={560}
            testID="page-info-v2"
            primary={{ label: 'Done', onPress: () => setPageInfoOpen(false), testID: 'page-info-done' }}>
            <PageFields binder={binder} page={page} artViewsLocked={artViewsLocked} onArtViewsLocked={onArtViewsLocked} />
          </DetailsShell>
        ) : pageInfoOpen ? (
          <Modal visible transparent animationType="fade" onRequestClose={() => setPageInfoOpen(false)}>
            <View style={sheet.dialogBackdrop}>
              <Pressable style={StyleSheet.absoluteFill} onPress={() => setPageInfoOpen(false)} />
              <ThemedView type="backgroundElement" style={styles.toolsCard}>
                <View style={styles.toolsHead}>
                  <ThemedText type="subtitle">Page {idx + 1}</ThemedText>
                  <Pressable onPress={() => setPageInfoOpen(false)} hitSlop={10} testID="page-info-done">
                    <Text style={[styles.headerAction, styles.primaryText]}>Done</Text>
                  </Pressable>
                </View>
                {/* Scrolls: the composition notes below can run past a short phone. */}
                <ScrollView contentContainerStyle={styles.binderFields} keyboardShouldPersistTaps="handled">
                  <PageFields binder={binder} page={page} artViewsLocked={artViewsLocked} onArtViewsLocked={onArtViewsLocked} />
                </ScrollView>
              </ThemedView>
            </View>
          </Modal>
        ) : null}

        {addArtOpen ? (
          <AddArtSheet
            cardIds={pageCardIds}
            pageTitle={page.title}
            onPick={placeQuickArt}
            onAdvanced={() => {
              setAddArtOpen(false);
              openStudioForPage();
            }}
            onClose={() => setAddArtOpen(false)}
          />
        ) : null}

        {studio && (
          <SliceStudio
            ref={studioRef}
            // The studio slices the WHOLE page, so its grid is the binder's page size. Merging is
            // position-free in the studio; pocket-pair physics applies when a slice is placed.
            rows={page.rows}
            cols={page.cols}
            imageUrl={studio.imageUrl}
            onSaveSlices={(slices) => {
              // The studio disables Save past the cap; this is the belt-and-braces guard.
              if (artCapBlocks(slices.length)) return;
              addSavedSlices(slices);
              setStudio(null);
              showToast(`Saved ${slices.length} piece${slices.length === 1 ? '' : 's'} to your tray`);
            }}
            // PLACE ON PAGE (owner, 2026-10-22): the cut lands on this page, in the pocket the
            // studio was opened from when that run is free, else the first free run of its size.
            // No room: the pieces go to the tray instead, and the toast says so.
            onPlace={(pieces) => placeStudioPieces(pieces)}
            // DISMISSING SAVES. The studio is the only place this work exists until it reaches the
            // tray, and Close used to throw it away — the same defect the picker's backdrop had,
            // which now matters more because this is the ONLY way the studio opens. commit() is a
            // no-op unless there is genuinely unsaved framing, so this never duplicates a save.
            onClose={() => {
              studioRef.current?.commit();
              setStudio(null);
            }}
            trayCount={keptArtworks}
            trayLimit={store.limits.artUploads}
            pageArt={{ cardIds: pageCardIds, title: page.title }}
            guest={store.tier === 'guest'}
            initial={studio.initial}
            replacing={!!studio.editSlotId}
          />
        )}

        {/* Web keyboard shortcuts (edit mode; disabled while a sheet is open). */}
        <EditorKeyboardShortcuts
          active={canEdit && !studio && !confirm}
          undoable={editing && !studio && !confirm}
          // WHY THIS IS NOT JUST `!pickerCell`. The intent was that a Delete meant for the
          // picker's search box must not clear a pocket instead, but that is already covered by
          // the INPUT/TEXTAREA guard inside the handler. On the web the picker is a PERMANENTLY
          // DOCKED panel, not something layered over the page, and `pickerCell` sticks around
          // after a placement (it auto-advances to the next empty pocket). The result was that
          // one click on an empty pocket switched Delete off for the rest of the session, while
          // the pocket still drew its selection ring AND its Remove button: the key documented
          // on the shortcuts card as "Clear pocket" did nothing, silently, and the page arrows
          // died with it. A pocket the user has explicitly selected answers Delete.
          pocketKeys={!pickerCell || !!selectedSlot || multiIds.size > 0}
          onUndo={store.undo}
          onRedo={store.redo}
          onDelete={deleteSelection}
          // While the Arrange bar is open the arrows step its takes (it listens itself), not the pages.
          onPrevPage={arrangeOpen ? () => {} : () => changePage(idx - 1)}
          onNextPage={arrangeOpen ? () => {} : () => changePage(idx + 1)}
          onToggleEdit={toggleEditing}
          onToggleArt={phone ? undefined : () => setArtworkOpen((v) => !v)}
          onToggleCards={phone ? undefined : () => setCardsCollapsed((v) => !v)}
          onToggleSettings={() => setSettingsOpen((v) => !v)}
          onToggleShortcuts={phone ? undefined : () => (shortcutsShown ? dismissShortcuts() : setShortcutsOpen(true))}
          onQuickPreview={() => (quickOpen ? setQuick(null) : setPictureStep((v) => (v ? null : 'quick')))}
          onShare={isSupabaseConfigured ? () => setShareOpen((v) => !v) : undefined}
          onPrint={() => {
            setPrintPreviewAtOpen(true);
            setPrintOpen(true);
          }}
          onDownloadFullImage={
            isSupabaseConfigured
              ? () => {
                  if (hiresBusy.current) return;
                  if (!binder.isPublic) {
                    showToast('Make the binder public to download its full-size image');
                    setShareOpen(true);
                    return;
                  }
                  setPictureStep((v) => (v ? null : 'download'));
                }
              : undefined
          }
          onMovePage={() => setMovePageOpen((v) => !v)}
          onNewPage={editing ? handleAddPage : undefined}
          onArrange={editing ? () => setArrangeOpen(true) : undefined}
          onComplete={editing && page.slots.some((s) => s.cardId) && page.slots.length < page.rows * page.cols ? () => setCompleteOpen(true) : undefined}
          onGoToPage={(n) => changePage(n - 1)}
          onEscape={() => {
            // The topmost thing first, one per press: a preview, a sheet, a selection, select mode.
            // An account sheet, a cap wall or Fill page is topmost when it is up: its own Escape closes
            // it, and the picked pocket stays picked, as it does when its X is tapped (verify QA
            // 2027-01-01: Escape closed the sheet AND let go of the pocket, the X only closed it).
            if (anySheetOpen() || capGate.wall || capGate.guestAuth || autoFillOpen) return;
            if (arrangeOpen) {
              setArrangeOpen(false);
              setArrangePreview(null);
            } else if (moving) setMoving(null);
            else if (armedSlice) setArmedSlice(null);
            else if (pictureStep) setPictureStep(null);
            else if (quickOpen) setQuick(null);
            else if (movePageOpen) setMovePageOpen(false);
            else if (settingsOpen) setSettingsOpen(false);
            else if (binderInfoOpen) setBinderInfoOpen(false);
            else if (shareOpen) setShareOpen(false);
            else if (likesOpen) setLikesOpen(false);
            else if (multiActionsOpen) setMultiActionsOpen(false);
            else if (selectedSlotId) {
              setSelectedSlotId(null);
              setPickerCell(null);
            } else if (pickerCell) setPickerCell(null);
            else if (selectMode) {
              setSelectMode(false);
              clearMulti();
            }
          }}
        />
        {pictureStep ? (
          <SharePictureChooser
            intent={pictureStep}
            onClose={() => setPictureStep(null)}
            onQuick={(opts) => {
              setPictureStep(null);
              setQuick(opts);
            }}
            onDownload={(opts) => {
              setPictureStep(null);
              if (hiresBusy.current) return;
              hiresBusy.current = true;
              showToast('Rendering the full-size image, about half a minute…');
              track('share.hires', { surface: 'f_key', binder_id: binder.id, style: opts.style, cards: opts.artView });
              void downloadBinderHiresImage(binder.id, binder.updatedAt, opts)
                .then(() => showToast('Full-size image downloaded'))
                .catch(() => showToast('That render did not finish. Press F to try again in a moment.'))
                .finally(() => {
                  hiresBusy.current = false;
                });
            }}
          />
        ) : null}
        {quick ? <QuickPreviewModal binder={binder} options={quick} onClose={() => setQuick(null)} /> : null}
        {movePageOpen && editing ? (
          <MovePageSheet
            pages={binder.pages}
            current={idx}
            pageStyle={binder.pageStyle}
            onClose={() => setMovePageOpen(false)}
            onSwap={(target) => {
              const result = store.swapPages(binder.id, idx, target);
              setMovePageOpen(false);
              if (result) {
                changePage(result.pageIndex);
                showToast(result.blanksInserted ? `Swapped with page ${target + 1}. A blank page keeps folded art aligned.` : `Swapped with page ${target + 1}`, true);
              }
            }}
            onMoveBefore={(target) => {
              // Moving forward: the page leaves its slot, so the one in front of `target` is target - 1.
              const to = target > idx ? target - 1 : target;
              const result = store.reorderPages(binder.id, idx, to);
              setMovePageOpen(false);
              if (result) {
                changePage(result.pageIndex);
                showToast(target >= binder.pages.length ? 'Moved to the end' : `Moved in front of page ${target + 1}`, true);
              }
            }}
          />
        ) : null}
        {/* THE SHORTCUTS CARD: once, on a keyboard, the first time this device edits a binder;
            again from ⌨ in the tools row. Bottom centre, over the page, under the docks. */}
        {shortcutsShown && (shortcutsOpen || (!accountSheetOpen && !capGate.wall)) ? (
          <View style={styles.shortcutsFloat}>
            <ShortcutsCard onDismiss={dismissShortcuts} />
          </View>
        ) : null}

        <PocketRing
          rect={wantRing || wantSearch ? ringRect : walkthrough.step === 'complete' ? completeRect : null}
          dim={walkthrough.variant === 'seeded' && !(wantSearch && themeRect)}
        />
        {/* STEP THREE'S SPOTLIGHT: the Theme button in the card browser, the ringed pocket and the
            callout stay bright; everything else, the docks included, sits in the dim. */}
        {wantSearch && themeRect ? <Spotlight holes={[themeRect, ...(ringRect && !searchInSheet ? [ringRect] : []), ...(searchBannerRect ? [searchBannerRect] : [])]} /> : null}
        {wantSearch && themeRect ? <PocketRing rect={themeRect} /> : null}
        {/* THE SEEDED VARIANT: both steps hang under the Complete tool, step one with the ring on
            it. Clamped to the window like the pocket callouts; the arrow stays on the control. */}
        {wantComplete && completeRect && walkthrough.copy && (!guideBand || besideBinder) ? (
          <View
            onLayout={(e) => setCompleteBannerH(e.nativeEvent.layout.height)}
            style={[
              slimGuide ? styles.walkthroughFloatSlim : styles.walkthroughFloat,
              slimGuide
                ? // One line just above the pocket tray, or above the tool bar when no tray is up.
                  // Its own style, not walkthroughFloat's 440 px / 92% with undefined over them:
                  // react-native-web kept the 92% cap, so the strip sat 8 px from the left and
                  // 23 px from the right (Triage QA 2027-01-01).
                  { top: windowH - phoneBarH - (phoneSheetShown ? pocketSheetH : 0) - completeBannerH - 6, left: Spacing.two, right: Spacing.two }
                : besideBinder
                ? { top: besideBinder.top, left: besideBinder.left, width: besideBinder.w }
                : {
                    // Under the control when it is in the header, above it when it is the phone bar.
                    top: completeRect.y < windowH / 2 ? completeRect.y + completeRect.height + 8 : completeRect.y - completeBannerH - 4,
                    left: completeLeft,
                    width: floatW,
                  },
            ]}>
            <WalkthroughBanner
              slim={slimGuide}
              slimBody={slimGuide && walkthrough.step === 'lookalike' ? walkthrough.copy.body : undefined}
              copy={{ ...walkthrough.copy, arrow: completeRect.y < windowH / 2 ? 'up' : 'down' }}
              arrowX={completeRect.x + completeRect.width / 2 - (besideBinder ? besideBinder.left : completeLeft)}
              onDismiss={walkthrough.dismiss}
              onPress={walkthrough.step === 'filled' ? () => setWalkthroughAuthOpen(true) : undefined}
              onAction={GUIDE_V2 && walkthrough.step === 'complete' ? () => setCompleteOpen(true) : undefined}
              later={GUIDE_V2 && walkthrough.step === 'complete'}
            />
          </View>
        ) : null}
        {/* STEPS ONE AND THREE float over the binder rather than in the browser, because both name
            something ON the binder: the pocket to tap, then the card that landed in it. Placed
            UNDER the pocket they point at, arrow up, and clamped to the window so a pocket near
            the right edge still shows its callout whole. Step two lives in the browser instead,
            because that is where the control it names is. */}
        {(wantPlaced || wantRing || (wantSearch && !searchInSheet)) && ringRect && walkthrough.copy ? (
          <View
            style={[
              styles.walkthroughFloat,
              {
                top: ringRect.y + ringRect.height + 8,
                left: ringLeft,
                width: floatW,
              },
            ]}>
            <WalkthroughBanner copy={walkthrough.copy} arrowX={ringRect.x + ringRect.width / 2 - ringLeft} onDismiss={walkthrough.dismiss} />
          </View>
        ) : null}
        {swapTip.copy ? (
          <View
            testID="firstrun-tip"
            style={[styles.firstRunTip, phone ? { bottom: 96 } : styles.firstRunTipWide]}
            pointerEvents="box-none">
            <View style={styles.firstRunTipCard}>
              <View style={styles.firstRunTipWords}>
                <Text style={styles.firstRunTipTitle}>{swapTip.copy.title}</Text>
                <Text style={styles.firstRunTipBody}>{swapTip.copy.body}</Text>
              </View>
              <Pressable onPress={() => { swapTip.dismiss(); setTipOpen(false); }} hitSlop={12} accessibilityRole="button" testID="firstrun-tip-close" style={styles.firstRunTipGotIt}>
                <Text style={styles.firstRunTipX}>Got it</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        <AuthSheet visible={walkthroughAuthOpen} onClose={() => setWalkthroughAuthOpen(false)} />
        <FirstPageDoneSheet
          visible={doneOpen}
          cardIds={binder.pages.flatMap((p) => p.slots.flatMap((s) => (s.cardId ? [s.cardId] : []))).slice(0, 6)}
          guest={!!user?.is_anonymous}
          ownCard={false}
          onAccount={() => {
            setDoneOpen(false);
            setWalkthroughAuthOpen(true);
          }}
          onClose={() => {
            setDoneOpen(false);
            setDoneHold(false);
            shortcutsArmed.current = true;
          }}
        />
        {/* Sits with the other always-mounted overlays: the dropper outlives the sheet that
            armed it (that sheet has to close to let you reach the pockets), so its way out cannot
            live inside the picker. */}
        <View style={EYEDROPPER_BANNER} pointerEvents="box-none">
          <EyedropperBanner />
        </View>
        {editorHint?.copy && hintRect ? <PocketRing rect={hintRect} dim ring={false} /> : null}
        {editorHint?.copy && !phoneSheetShown ? (
          // INSIDE THE PAGE AREA, not the window (QA, 2026-11-05: the card ran under the docked
          // browser and its Got it was unreachable). The docks are above it, so it keeps clear.
          // Just above its target when that has been measured; the top of the page area until then.
          <View
            style={[
              EYEDROPPER_BANNER,
              { left: 12 + (artworkDocked ? artworkWidth : 0), right: 12 + (pickerDocked ? pickerWidth : 0), zIndex: 66 },
              hintRect && hintH > 0 ? { top: Math.max(8, hintRect.y - hintH - 8) } : null,
            ]}
            pointerEvents="box-none">
            <View style={styles.hintCard} testID="editor-hint" onLayout={(e) => setHintH(e.nativeEvent.layout.height)}>
              <View style={styles.hintText}>
                <Text style={styles.hintTitle}>{editorHint.copy.title}</Text>
                <Text style={styles.hintBody}>{editorHint.copy.body}</Text>
              </View>
              <Pressable onPress={editorHint.dismiss} hitSlop={8} accessibilityRole="button" testID="editor-hint-done">
                <Text style={styles.hintDone}>Got it</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {moving && moveHint.copy ? (
          <View style={[EYEDROPPER_BANNER, { left: 12 + (artworkDocked ? artworkWidth : 0), right: 12 + (pickerDocked ? pickerWidth : 0) }]} pointerEvents="box-none">
            <View style={styles.moveBanner} testID="move-banner">
              <View style={styles.moveBannerWords}>
                <Text style={styles.moveBannerText}>{moveHint.copy.title}</Text>
                <Text style={[styles.moveBannerText, styles.moveBannerSub]}>{moveHint.copy.body}</Text>
              </View>
              <Pressable onPress={moveHint.dismiss} hitSlop={8} accessibilityRole="button" testID="move-banner-done" style={styles.moveBannerDone}>
                <Text style={[styles.moveBannerText, styles.moveBannerCancel]}>Got it</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {armedSlice && editing ? (
          // MIC-104: a held slice changes what a pocket tap does, so it is never invisible. Cancel (or Escape, or
          // choosing a card) puts it down. Kept across a page turn on purpose: every visible page lights up, so
          // turning to place it there is a real use (47203d3).
          <View style={[EYEDROPPER_BANNER, { left: 12 + (artworkDocked ? artworkWidth : 0), right: 12 + (pickerDocked ? pickerWidth : 0) }]} pointerEvents="box-none">
            <View style={styles.moveBanner} testID="art-held" accessibilityLiveRegion="polite">
              <View style={styles.moveBannerWords}>
                <Text style={styles.moveBannerText}>Holding art ({armedSlice.rs}×{armedSlice.cs})</Text>
                <Text style={[styles.moveBannerText, styles.moveBannerSub]}>Tap a lit pocket to place it.</Text>
              </View>
              <Pressable onPress={() => setArmedSlice(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Put the art down" testID="art-held-cancel" style={styles.moveBannerDone}>
                <Text style={[styles.moveBannerText, styles.moveBannerCancel]}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        <Toast spec={toast} onDismiss={() => setToast(null)} bottomInset={toastInset} />
        <CapGateDialog wall={capGate.wall} onDismiss={capGate.dismissWall} onResolve={capGate.resolveWall} guestAuth={capGate.guestAuth} onCloseGuestAuth={capGate.closeGuestAuth} />
        <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
        {multiActionsOpen ? (
          <SlotMultiActions
            count={multiIds.size}
            onDuplicate={duplicateMany}
            onRemove={removeMany}
            onFindSimilar={
              similarAvailable() && selectedCardIds().length > 0 ? findSimilarToAll : undefined
            }
            onAddToBinder={selectedCardIds().length > 0 ? addSelectionToBinder : undefined}
            onMerge={mergePair && 'merged' in mergePair.result ? mergeMany : undefined}
            mergeHint={mergePair && 'refused' in mergePair.result ? mergeRefusalText(mergePair.result.refused) : undefined}
            onStyle={styleMany}
            onClose={closeMultiActions}
          />
        ) : null}
        {multiStyleOpen && multiIds.size > 0 && MODAL_SHELL ? (
          // MIC-086 ('dev'): many pockets' colours on the one modal shell.
          <DetailsShell
            title={`Style ${multiIds.size} pocket${multiIds.size === 1 ? '' : 's'}`}
            subtitle="Applies to every selected pocket."
            onClose={closeMultiStyle}
            testID="slots-style-v2"
            primary={{ label: 'Done', onPress: closeMultiStyle, testID: 'slots-style-done' }}>
            <PocketsWear binder={binder} page={page} slots={page.slots.filter((s) => multiIds.has(s.id))} />
          </DetailsShell>
        ) : multiStyleOpen && multiIds.size > 0 ? (
          <Modal visible transparent animationType="fade" onRequestClose={closeMultiStyle}>
            <View style={sheet.dialogBackdrop}>
              <Pressable style={StyleSheet.absoluteFill} onPress={closeMultiStyle} />
              <ThemedView type="backgroundElement" style={[styles.toolsCard, { maxWidth: 420 }]}>
                <View style={styles.toolsHead}>
                  <ThemedText type="subtitle">{`${multiIds.size} pocket${multiIds.size === 1 ? '' : 's'}`}</ThemedText>
                  <Pressable onPress={closeMultiStyle} hitSlop={10} testID="slots-style-done">
                    <Text style={[styles.headerAction, styles.primaryText]}>Done</Text>
                  </Pressable>
                </View>
                <PocketsWear binder={binder} page={page} slots={page.slots.filter((s) => multiIds.has(s.id))} />
              </ThemedView>
            </View>
          </Modal>
        ) : null}
        {addElsewhereIds ? (
          <AddToBinderSheet
            binders={store.userBinders.filter((b) => b.id !== binder.id)}
            onPick={addElsewhereTo}
            onNew={addElsewhereNew}
            onClose={() => setAddElsewhereIds(null)}
          />
        ) : null}
        {/* The account-level attestation, offered on an editable binder when due (first binder,
            then at most every 7 days until accepted). Decides everything internally. */}
        {/* MIC-126 (?dev=1): not over the starter guide or the fill styles it opens; it comes once the
            guide is done or set aside for later. */}
        {canEdit ? <RightsPrompt binder={binder} surface="binder" hold={GUIDE_V2 && (walkthrough.step !== null || walkthrough.ending || completeOpen || autoFillOpen || doneOpen || doneHold)} /> : null}
        {printOpen ? (
          <PrintPlaceholdersSheet
            binder={binder}
            previewAtOpen={printPreviewAtOpen}
            returnPage={idx + 1}
            onClose={() => {
              setPrintOpen(false);
              setPrintPreviewAtOpen(false);
            }}
            onDone={({ sheets, summary }) => showToast(`Downloaded: ${summary}. ${sheets} sheet${sheets === 1 ? '' : 's'} to print.`)}
          />
        ) : null}
        <ShareSheet
          visible={shareOpen}
          binder={binder}
          isPublic={!!binder.isPublic}
          onClose={() => setShareOpen(false)}
          onSetPublic={(v) => store.updateBinder(binder.id, { isPublic: v })}
          onSetPagePublic={(pageId, v) => store.updatePage(binder.id, pageId, { isPublic: v })}
          onSetSharePages={(ids) => store.updateBinder(binder.id, { sharePageIds: ids })}
          onToast={showToast}
          // A phone hands the picture to its share sheet; a desktop puts it on the clipboard
          // (owner, 2026-11-06: Picture and Copy left the tools row; this is the one place).
          onPicture={Platform.OS === 'web' ? () => { setShareOpen(false); if (phone) void sharePicture(); else copyPicture(); } : undefined}
          pictureLabel={phone ? 'Share this page as a picture' : 'Copy page to clipboard'}
          pictureInput={Platform.OS === 'web' ? pictureInput : undefined}
        />
        {sendPageOpen && (
          <AddToBinderSheet
            title={`Send page ${idx + 1} to…`}
            binders={store.userBinders.filter((b) => b.id !== binder.id)}
            emptyText="You don’t have another binder to send this page to yet."
            sendAs={{ move: sendAsMove, onChange: setSendAsMove }}
            accessory={
              <Pressable
                onPress={() => setSendAsMove((v) => !v)}
                accessibilityRole="switch"
                accessibilityState={{ checked: sendAsMove }}
                style={styles.sendModeRow}
                hitSlop={4}>
                <View style={[styles.sendModeBox, sendAsMove && styles.sendModeBoxOn]}>
                  {sendAsMove ? <Text style={styles.sendModeTick}>✓</Text> : null}
                </View>
                <ThemedText type="small" themeColor="textSecondary" style={styles.sendModeText}>
                  Move it (remove this page from “{binder.title}”). Off = send a copy.
                </ThemedText>
              </Pressable>
            }
            onPick={(toId) => handleSendPage(toId, sendAsMove)}
            onClose={() => setSendPageOpen(false)}
          />
        )}
        <LikersSheet visible={likesOpen} binderId={binder.id} onClose={() => setLikesOpen(false)} />
        {/* THE LAYERS TRAY MUST BE ON SCREEN whenever a surface is being decorated. When the Art
            dock is docked and open it lives under the dock's head; when the dock is a rail or has
            fallen back to a modal, it floats over the binder instead. An overlay is free space —
            nothing enters the flow above the pages. */}
        {editing && coverCtx && !(artworkDocked && artWantsPanel) ? (
          <LayersTray
            floating
            items={coverCtx.cover.surfaces?.[coverCtx.surface] ?? []}
            selected={coverCtx.selected}
            onSelect={coverCtx.onSelect}
            onChange={(next) => coverCtx.onChange(withSurface(coverCtx.cover, coverCtx.surface, next))}
          />
        ) : null}
      </ThemedView>
  );
}

/**
 * Installs web keyboard shortcuts for the editor: ⌘/Ctrl+Z undo, ⇧⌘Z / Ctrl+Y redo,
 * Delete/Backspace to clear the selection, ←/→ to change pages. No-op on native and while typing
 * in a field. A component (not an inline effect) so its hook order stays stable.
 *
 * TWO GATES, NOT ONE. Undo used to be switched off whenever the picker was aimed at a pocket,
 * which is the state you are in right after clicking an empty pocket and — with keep-adding on —
 * after every single card you place. Undo was unavailable at exactly the moment you reach for it.
 * It is safe there: this handler already ignores keys typed into the picker's search field, so
 * `undoable` only asks that the editor is the thing on screen.
 *
 * `pocketKeys` stays narrow. Delete and the page arrows act on the page BEHIND an open picker, so
 * they keep waiting for it to close: a Delete meant for a search box that clears a pocket instead
 * is the kind of help nobody asked for.
 */
function EditorKeyboardShortcuts({
  active,
  undoable,
  pocketKeys,
  onUndo,
  onRedo,
  onDelete,
  onPrevPage,
  onNextPage,
  onToggleEdit,
  onToggleArt,
  onToggleCards,
  onToggleSettings,
  onToggleShortcuts,
  onQuickPreview,
  onShare,
  onPrint,
  onDownloadFullImage,
  onMovePage,
  onNewPage,
  onArrange,
  onComplete,
  onGoToPage,
  onEscape,
}: {
  /** The binder is this person's and nothing modal sits over it: the mode key applies. */
  active: boolean;
  /** The editor is up: undo/redo apply. */
  undoable: boolean;
  /** Nothing is layered over the page, so keys that act ON the page apply too. */
  pocketKeys: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDelete: () => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  /** E: Edit and Viewing mode. */
  onToggleEdit: () => void;
  /** A and C: the two docks, absent on a phone where there are none. */
  onToggleArt?: () => void;
  onToggleCards?: () => void;
  /** S: the settings sheet (owner, 2026-09-16), which everyone opens every session. */
  onToggleSettings?: () => void;
  /** H: the shortcuts card itself (owner, 2026-11-06), absent on a phone where there is none. */
  onToggleShortcuts?: () => void;
  /** Q: the quick share image. */
  onQuickPreview?: () => void;
  /** R: the Share panel (owner, 2026-10-13), where the binder goes public or private. */
  onShare?: () => void;
  /** P: the Print sheet, with the preview of this binder's sheets already rendering. */
  onPrint?: () => void;
  /** F: download the poster-scale share image (owner, 2026-10-16), as the Share panel's button does. */
  onDownloadFullImage?: () => void;
  /** W: move this page. Editing only. */
  onMovePage?: () => void;
  /** N: a new page at the end, the same as the + Page button. Editing only. */
  onNewPage?: () => void;
  /** G: Arrange this page (owner, 2026-10-22: "feature worthy ... needs a shortcut key"). Editing only. */
  onArrange?: () => void;
  /** C: Complete this page (owner, 2026-10-22; C left the Cards dock for it). Editing only. */
  onComplete?: () => void;
  /** Digits: a page number, 1-based, acted on after a short pause; the caller clamps it. */
  onGoToPage?: (n: number) => void;
  /** Escape: close the topmost thing. */
  onEscape?: () => void;
}) {
  // THE TYPED PAGE NUMBER: digits gather here and fire together after PAGE_NUMBER_DEBOUNCE_MS,
  // so a two-digit number is one jump rather than a jump to the first digit and then the number.
  const digits = useRef('');
  const digitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || !active || typeof window === 'undefined') return;
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
      const meta = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      // THE PLAIN LETTERS (owner, 2026-09-14): no modifier, so they are refused whenever a field
      // has focus (above) and whenever a modifier is down, so Ctrl+C stays copy.
      if (!meta && !e.altKey && key === PLAIN_KEYS.editMode) {
        e.preventDefault();
        onToggleEdit();
        return;
      }
      if (e.key === 'Escape' && onEscape) {
        onEscape();
        return;
      }
      if (!meta && !e.altKey && /^[0-9]$/.test(e.key) && onGoToPage) {
        e.preventDefault();
        digits.current += e.key;
        if (digitTimer.current) clearTimeout(digitTimer.current);
        digitTimer.current = setTimeout(() => {
          const n = Number(digits.current);
          digits.current = '';
          if (n >= 1) onGoToPage(n);
        }, PAGE_NUMBER_DEBOUNCE_MS);
        return;
      }
      if (!meta && !e.altKey && key === PLAIN_KEYS.quickPreview && onQuickPreview) {
        e.preventDefault();
        onQuickPreview();
        return;
      }
      if (!meta && !e.altKey && key === PLAIN_KEYS.settings && onToggleSettings) {
        e.preventDefault();
        onToggleSettings();
        return;
      }
      if (!meta && !e.altKey && key === PLAIN_KEYS.shortcuts && onToggleShortcuts) {
        e.preventDefault();
        onToggleShortcuts();
        return;
      }
      if (!meta && !e.altKey && key === PLAIN_KEYS.share && onShare) {
        e.preventDefault();
        onShare();
        return;
      }
      if (!meta && !e.altKey && key === PLAIN_KEYS.print && onPrint) {
        e.preventDefault();
        onPrint();
        return;
      }
      if (!meta && !e.altKey && key === PLAIN_KEYS.fullImage && onDownloadFullImage) {
        e.preventDefault();
        onDownloadFullImage();
        return;
      }
      if (!undoable) return;
      if (!meta && !e.altKey && key === PLAIN_KEYS.movePage && onMovePage) {
        e.preventDefault();
        onMovePage();
      } else if (!meta && !e.altKey && key === PLAIN_KEYS.newPage && onNewPage) {
        e.preventDefault();
        onNewPage();
      } else if (!meta && !e.altKey && key === PLAIN_KEYS.arrange && onArrange) {
        e.preventDefault();
        onArrange();
      } else if (!meta && !e.altKey && key === PLAIN_KEYS.complete && onComplete) {
        e.preventDefault();
        onComplete();
      } else if (!meta && !e.altKey && key === PLAIN_KEYS.artDock && onToggleArt) {
        e.preventDefault();
        onToggleArt();
      } else if (!meta && !e.altKey && (PLAIN_KEYS.cardsDock as readonly string[]).includes(key) && onToggleCards) {
        e.preventDefault();
        onToggleCards();
      } else if (meta && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) onRedo();
        else onUndo();
      } else if (meta && key === 'y') {
        e.preventDefault();
        onRedo();
      } else if (!pocketKeys) {
        // Everything below acts on the page itself, which something is currently sitting over.
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        // Backspace is browser Back on a page with nothing focused, which would leave the editor
        // entirely on a keystroke meant to clear one pocket.
        e.preventDefault();
        onDelete();
      } else if (e.key === 'ArrowLeft') {
        onPrevPage();
      } else if (e.key === 'ArrowRight') {
        onNextPage();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [active, undoable, pocketKeys, onUndo, onRedo, onDelete, onPrevPage, onNextPage, onToggleEdit, onToggleArt, onToggleCards, onToggleSettings, onToggleShortcuts, onQuickPreview, onShare, onPrint, onDownloadFullImage, onMovePage, onNewPage, onArrange, onComplete, onGoToPage, onEscape]);
  return null;
}

/**
 * A previous/next page beside the current one in the wide-screen edit spread. Its cards are
 * draggable (drag one onto the current page to move it, or reach a card in from the current page),
 * but it has no add/resize chrome — tap its label to make it the current page. An empty View keeps
 * the current page centred when there's no neighbour on that side.
 */
/**
 * A compact detail field: a tiny uppercase label floating over a small filled+bordered input,
 * so every editable field reads unmistakably as editable while staying visually quiet. Used for
 * the binder/page title–description fields, which used to be bare page-wide boxes.
 */
/**
 * A tool as a symbol. Thirty pixels square, so a row of them fits in a header beside the title —
 * which is the whole point: a labelled pill row cannot live there, and anywhere else it would sit
 * above the binder and take height from the pages. The words survive in `label`, which is both the
 * accessible name and the hover title, so nothing is lost by dropping them from the face.
 */
/**
 * A HEADER TOOL. A glyph by default, and a glyph with a word when `word` is set.
 *
 * WHY ONE OF THEM GETS WORDS. A symbol-only control is only readable to someone who already knows
 * what it does, and in a row of six the one you have never pressed is indistinguishable from the
 * five you have. Labelling all of them would double the width of a header that has no room; a
 * `title` tooltip is web-only and needs a pointer that is already resting on the thing you are
 * looking for. So the word goes on the ONE control people were reported not to find, and the rest
 * stay glyphs. The row's height is unchanged, so the binder below it does not move.
 */
function IconBtn({
  glyph,
  label,
  word,
  tip,
  onPress,
  disabled = false,
  active = false,
  tone = 'default',
  testID,
  wordOnly = false,
}: {
  glyph: string;
  label: string;
  /** Printed next to the glyph. Short: this sits in chrome, not in the flow. */
  word?: string;
  /** The word alone, no glyph: a phone's tool row has 390px for all of it (2026-11-05). */
  wordOnly?: boolean;
  /** What the hover tip says, when the full `label` is longer than a tip should be. */
  tip?: string;
  onPress: () => void;
  disabled?: boolean;
  active?: boolean;
  tone?: 'default' | 'danger';
  testID?: string;
}) {
  /**
   * THE WORDS, ON HOVER. Every one of these buttons already carried its meaning in `label` and
   * spread it onto the Pressable as `title`, the browser's own tooltip — which react-native-web
   * does not forward, so it has never once been shown. See ToolTip.tsx. A disabled button still
   * gets its tip: "why can I not press this" is the question a greyed-out glyph most provokes.
   */
  const hover = useHoverReveal(true);
  return (
    <View style={styles.tipAnchor} onPointerEnter={hover.onHoverIn} onPointerLeave={hover.onHoverOut}>
      <Pressable
        onPress={onPress}
        disabled={disabled}
        hitSlop={6}
        testID={testID}
        accessibilityRole="button"
        accessibilityState={{ disabled, selected: active }}
        accessibilityLabel={label}
        onHoverIn={hover.onHoverIn}
        onHoverOut={hover.onHoverOut}
        style={({ pressed }) => [
          styles.iconBtn,
          word ? styles.iconBtnWide : null,
          active && styles.iconBtnActive,
          pressed && !disabled && styles.pressed,
        ]}>
        {wordOnly && word ? null : (
          <Text
            style={[
              styles.iconGlyph,
              tone === 'danger' && styles.iconGlyphDanger,
              active && styles.iconGlyphActive,
              disabled && styles.iconGlyphOff,
            ]}>
            {glyph}
          </Text>
        )}
        {word ? (
          <Text
            style={[
              styles.iconWord,
              tone === 'danger' && styles.iconGlyphDanger,
              active && styles.iconGlyphActive,
              disabled && styles.iconGlyphOff,
            ]}>
            {word}
          </Text>
        ) : null}
      </Pressable>
      {hover.shown ? <ToolTip text={tip ?? label} /> : null}
    </View>
  );
}

/** Viewing, a toast stands above the page count and arrows at the bottom (MIC-039 p32: it hid "1 / 8"). */
const VIEW_DOCK_CLEAR = 64;

const styles = StyleSheet.create({
  // MIC-029: the held-page note (owner only).
  holdBanner: { alignSelf: 'center', maxWidth: 560, marginBottom: Spacing.two, paddingVertical: Spacing.two, paddingHorizontal: Spacing.three, borderRadius: Radius.control, borderWidth: 1, borderColor: Palette.warning, backgroundColor: Palette.panel },
  holdBannerText: { fontSize: FontSize.label, lineHeight: 18, color: Palette.ink },
  hintCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    maxWidth: 520,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.lg,
    backgroundColor: Palette.surface,
    borderWidth: 2,
    borderColor: Palette.accent,
  },
  hintText: { flex: 1, gap: 2 },
  hintTitle: { color: Palette.ink2, fontSize: FontSize.label, fontWeight: Weight.bold },
  hintBody: { color: Palette.ink2, fontSize: FontSize.label, lineHeight: 18 },
  hintDone: { color: Palette.accent, fontSize: FontSize.label, fontWeight: Weight.bold },
  moveBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    backgroundColor: Palette.accent,
  },
  moveBannerText: { color: Palette.accentText, fontSize: FontSize.label, fontWeight: Weight.semibold },
  moveBannerCancel: { textDecorationLine: 'underline' },
  moveBannerWords: { flex: 1, minWidth: 0, gap: 2 },
  moveBannerSub: { fontWeight: Weight.regular },
  moveBannerDone: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  /** Above the page (60) and the ring (65), below the docks (70): it must never cover a panel. */
  // Above the docks (70) and the Theme button's veil (75): the words must never sit in the dim.
  // Wide screens: top right, beside the page rather than over its top row.
  firstRunTipWide: { top: 112, left: 'auto', right: 72, alignItems: 'flex-end', maxWidth: 360 },
  firstRunTip: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: Spacing.three, zIndex: 80 },
  firstRunTipCard: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two, width: '100%', maxWidth: 440, padding: Spacing.three, borderRadius: Radius.panel, backgroundColor: Palette.ink },
  firstRunTipWords: { flex: 1, gap: 2 },
  firstRunTipTitle: { color: Palette.surface, fontWeight: Weight.bold, fontSize: FontSize.md },
  firstRunTipBody: { color: Palette.surface, fontSize: FontSize.sm, lineHeight: 19 },
  firstRunTipX: { color: Palette.surface, fontSize: FontSize.label, fontWeight: Weight.bold, textDecorationLine: 'underline' },
  firstRunTipGotIt: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  walkthroughFloat: { position: 'absolute', width: 440, maxWidth: '92%', zIndex: 80 },
  walkthroughFloatSlim: { position: 'absolute', zIndex: 80 },
  flex: { flex: 1 },
  dismiss: { flex: 1, backgroundColor: Palette.scrim30 },
  notFound: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  /**
   * The two rows together. The header is EARLIER in the tree than the binder, so anything of its
   * own that hangs below it — today the title's hover card — paints under the page without this.
   * Raising the header rather than the card is what actually works: a z-index only sorts against
   * siblings, and the card's sibling is the rest of the header, not the page it needs to sit over.
   */
  headerWrap: {
    zIndex: 30,
    borderBottomWidth: 1,
    borderBottomColor: Palette.hairline,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    gap: 12,
  },
  /** The tools, centred under the title so they sit over the pages they act on. */
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: Spacing.three,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  /** Bottom right, clear of the cards rail, above the docks: a small card that covers no pocket. */
  shortcutsFloat: { position: 'absolute', bottom: 20, right: 72, zIndex: 71 },
  headerAction: { fontSize: FontSize.md, fontWeight: Weight.semibold },
  // --- the phone header (see the phone branch in the render) ---
  phoneHeader: {
    paddingTop: Spacing.two,
    zIndex: 30,
    borderBottomWidth: 1,
    borderBottomColor: Palette.hairline,
  },
  phoneHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  /** The arrow alone, so it has to be big enough to be the obvious way out. */
  phoneBack: { fontSize: FontSize.h2, lineHeight: 26, paddingRight: 2 },
  phoneUndo: { fontSize: FontSize.h2, lineHeight: 26, color: Palette.ink, paddingHorizontal: 4 },
  phoneUndoOff: { opacity: 0.3 },
  pillOff: { opacity: 0.35 },
  pillDanger: { borderColor: Palette.dangerAlt },
  pillDangerText: { color: Palette.dangerAlt },
  /** In the flow and taking what is left, so it truncates rather than drawing over its neighbours. */
  phoneTitlePress: { flex: 1, minWidth: 0 },
  // phone-nav: a long name takes two short lines rather than an ellipsis after four letters.
  phoneTitleTextTwo: { fontSize: FontSize.md, lineHeight: 19 },
  modeBtnPhone: { paddingHorizontal: 14 },
  phoneTitleText: { fontFamily: Fonts?.brand, fontSize: FontSize.lg, lineHeight: 24 },
  /** 375 wide on an iPhone 13 mini: the Art chip, undo and redo, the page group and the gear
   *  all on ONE row, which the old 16px gutters and gaps could not do, so the chip and the gear
   *  each sat alone on a row of their own (owner, 2026-10-30). The gap is the whole budget. */
  phoneToolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 2,
    paddingBottom: Spacing.two,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    // Narrow windows wrap the header rather than pushing Done off the edge. It grows the header,
    // not the space above the page, on exactly the screens that have no width to spare.
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
  },
  // The title and the card it reveals share a column so the card centres under the title
  // (an absolute child with no left/right takes the parent's alignItems).
  /**
   * THE TITLE IS CENTRED ON THE PAGES, NOT ON WHAT THE BUTTONS LEFT OVER.
   *
   * In the flow it was a flex:1 box between a ~45px "Close" and a ~450px stack of tools, so it was
   * centred on the LEFTOVER span and its centre sat ~200px left of the binder it names. Out of the
   * flow, taking the header's own left/right padding, it is centred on the header's content box —
   * which is the pages' box grown by a symmetric 16px either side, so: the same centre.
   *
   * left/right: 0 is the header's PADDING box, since a parent's padding does not apply to an
   * absolutely positioned child (in CSS or in Yoga). That is why this repeats `headerInset`.
   */
  titleFloat: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Self-sized, so only the words take the click and the buttons underneath stay reachable.
  titlePress: { minWidth: 0 },
  /** The small pen after an editable name: a hint, not a second control. */
  titlePen: { fontSize: FontSize.md, color: Palette.muted },
  // Clear of the header's bottom rule, so the card reads as floating over the binder rather than
  // as another band of chrome attached to the header.
  // Clear of the header's bottom rule. The float spans the header's full height, where the old
  // in-flow column started below its 12px of vertical padding.
  titleHover: { top: 52 },
  iconBar: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  /**
   * A GROUP, NOT A ROW OF LOOSE GLYPHS. One hairlined container is what makes "these act on the
   * page" legible with no copy and no extra row. The arithmetic that keeps the binder where it is:
   * a 30px IconBtn plus two 1px borders is 32px, still under the ~33px Done pill that already sets
   * this row's height — so the header does not grow and nothing below it moves.
   */
  pageGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 3,
    borderWidth: 1,
    borderColor: Palette.hairline,
    borderRadius: Radius.control,
    backgroundColor: Palette.surface,
  },
  // The seam between "the session's history" and "this page". 18px inside a 30px row reads as a
  // divider; a full-height rule would read as a second border and fight the group's own.
  groupRule: { width: 1, height: 18, marginHorizontal: 3, backgroundColor: Palette.hairline },
  pageBadge: { height: 24, paddingHorizontal: 5, justifyContent: 'center' },
  pageBadgeText: { fontSize: FontSize.sm, fontWeight: Weight.semibold, color: Palette.ink2 },
  /**
   * What a hover tip centres on. It must not change the control's own size, so it has no padding
   * and no flex of its own: `alignItems` is the whole job, because Yoga positions an absolute child
   * with no left/right by its parent's alignment.
   */
  tipAnchor: { position: 'relative', alignItems: 'center' },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: Radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /**
   * The labelled variant. Width goes from fixed to content, HEIGHT DOES NOT MOVE: the 30px here is
   * what keeps the header under the Done pill, and a taller row would push the binder down.
   * Tinted, because in a bordered group of hairline glyphs a fill is what says "this one is the
   * action" without a second row of chrome to say it in words.
   */
  iconBtnWide: {
    width: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    backgroundColor: Palette.accentSoft,
  },
  iconWord: { fontSize: FontSize.sm, fontWeight: Weight.bold, color: Palette.ink, lineHeight: 20 },
  iconBtnActive: { backgroundColor: Palette.accent },
  iconGlyph: { fontSize: FontSize.md, color: Palette.ink, lineHeight: 20 },
  iconGlyphActive: { color: Palette.accentText },
  iconGlyphDanger: { color: Palette.dangerAlt },
  iconGlyphOff: { opacity: 0.3 },
  headerPrimary: { color: Palette.accent },
  // The Edit/Done mode toggle — filled pill, same voice as the studio's "Save slices".
  modeBtn: { paddingVertical: 8, paddingHorizontal: 18, borderRadius: Radius.pill, backgroundColor: Palette.accent },
  // Solid, like the mode button (owner, 2026-11-05: "solid primary blue backing buttons").
  backChip: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: Radius.pill, backgroundColor: Palette.accent },
  backChipText: { fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.accentText },
  signInChip: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: Radius.pill, backgroundColor: Palette.accent, marginRight: 8 },
  signInChipText: { fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.accentText },
  /** In the phone header it sits beside the mode pill, a size down. */
  signInChipPhone: { paddingVertical: 7, paddingHorizontal: 12, marginRight: 0 },
  signInChipTextPhone: { fontSize: FontSize.sm },
  modeBtnText: { fontSize: FontSize.body, fontWeight: Weight.bold, color: Palette.accentText },
  // The public/private chip: a filled accent pill when public, an outlined one when private, so
  // the two read as different states and not as two colours of the same thing.
  visChip: { paddingVertical: 3, paddingHorizontal: 9, borderRadius: Radius.pill, borderWidth: 1 },
  visChipPublic: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  visChipPrivate: { backgroundColor: 'transparent', borderColor: Palette.hairlineStrong },
  visChipText: { fontSize: FontSize.xs, fontWeight: Weight.bold, letterSpacing: 0.6 },
  visChipTextPublic: { color: Palette.accentText },
  visChipTextPrivate: { color: Palette.muted },
  headerActionOff: { opacity: 0.5 },
  likeChip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  likeChipHeart: { color: Palette.accent, fontSize: FontSize.md, lineHeight: 18 },
  likeChipText: { color: Palette.ink2, fontSize: FontSize.control, fontWeight: Weight.semibold },
  titleText: { textAlign: 'center', fontFamily: Fonts?.brand, fontSize: FontSize.title, lineHeight: 28 },
  // NOTHING LIVES BELOW THE BINDER ANY MORE, so nothing is reserved below it. This was 48px of
  // clearance for the slice tray, and then for the Delete binder button; both are gone, and 48px
  // of padding under the last thing on the page is 48px the pages could have had — and, worse,
  // 48px BinderPages could not see, so it sized the page to fit and the container overflowed
  // anyway. The page's own breathing room is reserved inside the height budget where it belongs.
  scroll: { paddingHorizontal: 16 },
  scrollPhoneCentred: { flexGrow: 1, justifyContent: 'center' },
  scrollPhoneFull: { paddingHorizontal: 4 },
  // Detail fields share one centred column (matches the edit-tools card) so the editable
  // chrome reads as a single organised stack instead of page-wide boxes.
  toolsCard: {
    width: '100%',
    maxWidth: 760,
    maxHeight: '88%',
    alignSelf: 'center',
    borderRadius: Radius.panel,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.four,
  },
  toolsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.two,
  },
  primaryText: { color: Palette.accent },
  // A scroll content container: no flexBasis. With one, the content was pinned to 300 tall and
  // anything past it (the rights box under the track carousel) drew outside the card.
  binderFields: { gap: 10 },
  // "Send page to…" copy/move switch, shown above the destination list.
  sendModeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    paddingBottom: Spacing.three,
  },
  sendModeBox: {
    width: 18,
    height: 18,
    borderRadius: Radius.xs,
    borderWidth: 1.5,
    borderColor: Palette.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  sendModeBoxOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  sendModeTick: { color: Palette.accentText, fontSize: 12, fontWeight: Weight.bold, lineHeight: 14 },
  sendModeText: { flex: 1, lineHeight: 18 },
  // Segmented control (matches the studio's fit/view toggles).
  pressed: { opacity: 0.7 },
  // A contained danger chip, centred and sized to its label — so the tap target is the button,
  // not the whole row width (an easy place to fat-finger a destructive action).
  // Floating drag preview that follows the finger while a slice is dragged from the tray.
  handMultiBtn: { minHeight: 44, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Palette.hairline },
  handMultiPrimary: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  handMultiPrimaryText: { color: Palette.accentText, fontWeight: Weight.bold, fontSize: FontSize.md },
  handMultiText: { color: Palette.ink, fontWeight: Weight.semibold, fontSize: FontSize.md },
  dragGhostCard: { width: 56, height: 78, zIndex: 500 },
  liftGhost: {
    position: 'absolute',
    top: 0,
    left: 0,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: Palette.panel,
    zIndex: 500,
    shadowColor: '#000',
    shadowOpacity: 0.32,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 14,
  },
  // The Arrange bar: bottom centre, over the page being previewed, under the docks.
  arrangeFloat: { position: 'absolute', bottom: 20, left: 0, right: 0, alignItems: 'center', zIndex: 71, pointerEvents: 'box-none' },
  dragGhost: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 68,
    height: 48,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: Palette.accent,
    backgroundColor: Palette.chromeDeepest,
    zIndex: 100,
    elevation: 12,
  },
});
