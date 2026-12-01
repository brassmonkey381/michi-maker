import { Image } from 'expo-image';
import { POCKET_GAP_RATIO } from '@/data/binderLayout';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image as RNImage,
 
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SignInPerk } from '@/components/auth/SignInPerk';
import { ArtUploadButton } from '@/components/binder/ArtUploadButton';
import { CapGateOffer } from '@/components/monetization/CapGateOffer';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useArtLead } from '@/hooks/use-art-lead';
import { Palette, Radius, Weight, FontSize } from '@/constants/theme';
import { sheet } from '@/constants/ui';
import { StockArtSearch } from '@/components/binder/StockArtSearch';
import { importRemoteArtToBucket } from '@/lib/importArt';
import { stockAttribution, type StockHit } from '@/lib/stockArt';
import { uploadArtImage } from '@/lib/uploadArt';
import { deriveAttribution, domainOf, type ArtAttribution } from '@/data/artworkLibrary';
import { uid, uuidv4, type ImageTransform } from '@/data/binderTypes';
import type { SavedSlice } from '@/data/savedSlices';
import { activeGuides, gridLines, snapAnchor, snapAxis, zoomWindow, type Win } from '@/data/sliceSnap';
import { windowedImageStyle } from '@/data/imageWindow';
import { IconBtn, Seg } from '@/components/binder/StudioControls';
import { hasMoreSliceShapes, shapeKey, shapeLabel, visibleSliceShapes } from '@/data/sliceShapes';
import { TIER_LIMITS } from '@/data/tiers';
import { TRIAL_DAYS_TEXT } from '@/data/trialLength';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Section } from '@/components/ui/modal/ModalParts';
import { TextAction } from '@/components/ui/modal/parts/B';
import { flag } from '@/lib/flags';

/**
 * MIC-086 ('dev'): the studio stays a full-screen container; its own buttons come up to 44 pt and
 * its small text to 13 pt. "Controls & shortcuts" moves onto the one modal shell.
 */
const MODAL_SHELL = flag('modal-shell');

const CARD_ASPECT = 88 / 63;

/**
 * HOW FAST THE WHEEL ZOOMS, per pixel of scroll, before modifiers.
 *
 * Zoom is exponential in the scroll distance — doubling the scroll squares the factor — so this is
 * a rate, not a step. At the normal rate a 120px mouse notch moves about 14%, which is roughly what
 * a notch always did; the difference is that a 6px trackpad nudge now moves 0.7% instead of the
 * same 14%.
 */
const ZOOM_RATE = 0.0011;
/** Holding ⌘/Ctrl drops it to a crawl — the pass where you are lining an edge up to the pixel. */
const ZOOM_RATE_FINE = ZOOM_RATE * 0.14;
/** Shift goes the other way, for crossing a lot of zoom in one gesture. */
const ZOOM_RATE_COARSE = ZOOM_RATE * 2.5;
/** One tap of the + / − buttons. Small, because holding them repeats. */
const BUTTON_ZOOM_STEP = 0.92;


// Two-column workspace (controls left, canvas right) once there's room — keeps the tall page-shaped
// canvas beside the toolbars instead of below them, so users don't scroll past the controls to
// reach their art. Below the breakpoint the layout stacks (controls over canvas), as before.
const TWO_COL_MIN = 800;
const CONTROLS_W = 380;
const COL_GAP = 16;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

type Rot = ImageTransform['rot'];

/** One undoable state of the framing session — everything a piece's final crop depends on. */
interface StudioSnap {
  grid: { rows: number; cols: number };
  panels: Panel[];
  win: Win;
  rot: Rot;
  flipH: boolean;
  flipV: boolean;
  fit: 'cover' | 'contain';
}

/** Rough illustration window of a standard (non-full-art) Pokémon card, as fractions of the full
 *  card image — the starting crop for "Just the art". Pan/zoom to fine-tune per card. */
/** How far the crop window may travel past the image edge, as a fraction of the window. Lets you
 *  pan art partly out of frame — and pan at all when not zoomed in — while keeping ≥15% overlapping. */
const OVER = 0.85;
const clampAxis = (v: number, size: number) => clamp(v, -OVER * size, 1 - size + OVER * size);

/**
 * External galleries to pull art from — one modal instead of a button per site. `dragFriendly`
 * marks hosts whose images reliably load when dragged/pasted straight into the studio; the rest
 * often block hotlinking (403 → blank pocket), so the modal steers those users to save + Upload.
 */
const NO_CARDS: readonly string[] = [];


// Whether Shift/Ctrl is held (web), for multi-select. A plain module flag (not a React ref)
// so the gesture/tap callbacks can read it without tripping the no-refs-in-render rule.
let multiKeyHeld = false;

interface Panel {
  id: string;
  r: number;
  c: number;
  rs: number;
  cs: number;
}

const GUIDE: { keys: string; action: string }[] = [
  { keys: 'Drag canvas', action: 'Pan / reframe the image' },
  { keys: '+ / −  (or scroll)', action: 'Zoom in / out' },
  { keys: 'R  ·  ⟲ ⟳', action: 'Rotate 90°' },
  { keys: 'Flip ↔ / ↕', action: 'Mirror the image' },
  { keys: 'Click a piece', action: 'Select it' },
  { keys: 'Shift / Ctrl-click', action: 'Add to selection (web)' },
  { keys: 'M  ·  Merge', action: 'Join two side-by-side pieces into a folded 1×2' },
  { keys: 'B  ·  Split', action: 'Break a panel into pieces' },
  { keys: 'Del  ·  Remove', action: 'Drop selected pieces (they won’t go to the tray)' },
  { keys: 'Esc', action: 'Clear selection' },
  { keys: 'Whole / Sliced', action: 'Preview the frame whole, or cut into pieces' },
  { keys: 'Place on page', action: 'Seat the piece (or the whole cut) on the page you came from' },
  { keys: 'Save to tray', action: 'Keep the pieces in the Artwork panel for later' },
];

/**
 * MIC-086 round 6 (16): the same guide in three sections. `native` is what a phone shows: button
 * names only, and null for a keyboard-only row.
 */
const GUIDE_SECTIONS: { title: string; rows: { web: string; native: string | null; action: string }[] }[] = [
  {
    title: 'View',
    rows: [
      { web: 'Drag canvas', native: 'Drag canvas', action: 'Pan / reframe the image' },
      { web: '+ / −  (or scroll)', native: '+ / −', action: 'Zoom in / out' },
      { web: 'R  ·  ⟲ ⟳', native: '⟲ ⟳', action: 'Rotate 90°' },
      { web: 'Flip ↔ / ↕', native: 'Flip ↔ / ↕', action: 'Mirror the image' },
      { web: 'Whole / Sliced', native: 'Whole / Sliced', action: 'Preview the frame whole, or cut into pieces' },
    ],
  },
  {
    title: 'Pieces',
    rows: [
      { web: 'Click a piece', native: 'Tap a piece', action: 'Select it' },
      { web: 'Shift / Ctrl-click', native: 'Hold a piece', action: 'Add to selection' },
      { web: 'M  ·  Merge', native: 'Merge', action: 'Join two side-by-side pieces into a folded 1×2' },
      { web: 'B  ·  Split', native: 'Split', action: 'Break a panel into pieces' },
      { web: 'Del  ·  Remove', native: 'Remove', action: 'Drop selected pieces (they won’t go to the tray)' },
      { web: 'Esc', native: null, action: 'Clear selection' },
    ],
  },
  {
    title: 'Finish',
    rows: [
      { web: 'Place on page', native: 'Place on page', action: 'Seat the piece (or the whole cut) on the page you came from' },
      { web: 'Save to tray', native: 'Save to tray', action: 'Keep the pieces in the Artwork panel for later' },
    ],
  },
];
/** Below this the guide's keys stack over their action instead of sitting in a column beside it. */
const GUIDE_STACK_W = 560;

function makeGrid(rows: number, cols: number): Panel[] {
  const out: Panel[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) out.push({ id: uid('panel'), r, c, rs: 1, cs: 1 });
  }
  return out;
}

function panelCrop(p: Panel, rows: number, cols: number, win: Win): Win {
  return {
    x: win.x + (p.c / cols) * win.w,
    y: win.y + (p.r / rows) * win.h,
    w: (p.cs / cols) * win.w,
    h: (p.rs / rows) * win.h,
  };
}

/**
 * The source image drawn inside one clip box (a slice piece, or the whole canvas): sized so the
 * FULL image spans `1/crop.w × 1/crop.h` of the box and offset so the box shows just its window,
 * with the rotation/flip transform applied around the centre. All in px (the caller knows its
 * box), because percentage boxes can't express a quarter-turn's width/height swap.
 *
 * When `exact` (natural size known ⇒ the window was built aspect-true) the image fills its box
 * with 'fill' — no hidden cropping, letterbox regions simply fall outside the image box. Without
 * it we fall back to the legacy cover/contain behaviour.
 */
function SourceImage({
  uri,
  boxW,
  boxH,
  crop,
  rot,
  flipH,
  flipV,
  exact,
  fallbackFit,
  onError,
}: {
  uri: string;
  boxW: number;
  boxH: number;
  crop: Win;
  rot: Rot;
  flipH: boolean;
  flipV: boolean;
  exact: boolean;
  fallbackFit: 'cover' | 'contain';
  onError: () => void;
}) {
  // The window arithmetic lives in imageWindow.ts now — the cover's decoration renderer shows the
  // same picture through the same window, and two copies of this had already drifted once.
  const style = windowedImageStyle(boxW, boxH, crop, { rot, flipH, flipV });
  return (
    <Image
      source={{ uri }}
      style={style}
      contentFit={exact ? 'fill' : fallbackFit}
      draggable={false}
      onError={onError}
    />
  );
}

interface SliceStudioProps {
  rows: number;
  cols: number;
  imageUrl?: string;
  /** Save the studio's pieces to the slice tray. */
  onSaveSlices: (slices: SavedSlice[]) => void;
  /**
   * Seat the whole cut on the page the studio was opened from. Returns true when it landed (the
   * host then closes the studio) and false when it could not, with its own toast saying why.
   */
  onPlace?: (pieces: StudioPiece[]) => boolean;
  onClose: () => void;
  /** Live tray size + the account's artwork cap (Infinity = uncapped) — gates Save slices. */
  trayCount?: number;
  trayLimit?: number;
  /** Guests can't keep artworks (cap 0): show the sign-in note, never an upgrade pitch. */
  guest?: boolean;
  /** Render inline (inside the picker's Artwork tab) instead of as a full-screen modal: no outer
   *  Modal/SafeAreaView chrome and no Close button — the host sheet's tab bar handles navigation. */
  embedded?: boolean;
  /** The page the studio was opened from, so the free-photo search can start on its subject. */
  pageArt?: { cardIds: readonly string[]; title?: string | null };
  /**
   * EDITING A PLACED POCKET (owner, 2026-10-22: "we could always go back to editing it"). The
   * pocket keeps the whole picture and only a window into it, so the studio opens on that window,
   * turn and fit, and Place becomes Apply: the same pocket, re-framed.
   */
  initial?: { crop?: { x: number; y: number; w: number; h: number } | null; transform?: ImageTransform | null; fit?: 'cover' | 'contain' };
  replacing?: boolean;
}

/** One piece of a cut: the slice, and where it sits in the cut (row and column offsets). */
export interface StudioPiece {
  r: number;
  c: number;
  slice: SavedSlice;
}

export interface SliceStudioHandle {
  /** Commit any UNSAVED framing to the tray before the host closes ("Done" saves your work).
   *  A no-op when there's nothing to save, the framing is unchanged since the last save, or
   *  saving would pass the tray cap — so it never duplicates already-saved slices. */
  commit: () => void;
}

export const SliceStudio = forwardRef<SliceStudioHandle, SliceStudioProps>(function SliceStudio(
  {
    rows: pageRows,
    cols: pageCols,
    imageUrl: initUrl,
    onSaveSlices,
    onPlace,
    onClose,
    initial,
    replacing = false,
    trayCount = 0,
    trayLimit = Infinity,
    guest = false,
    embedded = false,
    pageArt,
  },
  ref,
) {
  const { width, height } = useWindowDimensions();

  /**
   * HOW MANY PIECES TO CUT THE ART INTO.
   *
   * It starts as the binder page you came from, because slicing a picture across the page in front
   * of you is the common case and should cost nothing. But it was FIXED to that, which quietly ruled
   * out most of what people actually make: a two-pocket panorama, a four-up block in the corner of a
   * bigger page, a single full-bleed pocket. The tray holds loose pieces and you drag them where you
   * like, so the cut has never had to match the page — only the default did.
   */
  /**
   * ONE PIECE BY DEFAULT (owner, 2026-10-22). A placed artwork pocket keeps its crop window and
   * cover fit, and the page's resize handle lets it grow to any span, so one whole-image piece
   * dragged out to 3x4 shows what a twelve-piece cut would, with one drag instead of twelve. The
   * cut stays, for the look of seams across a picture, behind a "Cut into pieces" link.
   */
  const [grid, setGrid] = useState({ rows: 1, cols: 1 });
  const { rows, cols } = grid;
  /** Whether the cut picker is open at all (it opens itself once a cut is chosen). */
  const [cutOpen, setCutOpen] = useState(false);
  /** Whether the cut picker is showing everything or just the handful people reach for. */
  const [moreShapes, setMoreShapes] = useState(false);
  /** Whether the source + credit block is expanded on a stacked layout — see its call site. */
  const [sourceOpen, setSourceOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState(initUrl ?? '');
  const [urlInput, setUrlInput] = useState('');
  const [win, setWin] = useState<Win>(initial?.crop ?? { x: 0, y: 0, w: 1, h: 1 });
  // How the art fills its pocket(s): 'cover' fills edge-to-edge (crop overflow, pan/zoom to frame),
  // 'contain' shows the whole image at its original aspect (letterboxed, nothing cropped).
  const [fit, setFit] = useState<'cover' | 'contain'>(initial?.fit ?? 'cover');
  const [panels, setPanels] = useState<Panel[]>(() => makeGrid(rows, cols));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sliced, setSliced] = useState(false);
  const [failed, setFailed] = useState(false);
  // Signature of the framing at the last Save — lets "Done" save only genuinely unsaved work
  // (see currentSig + the imperative commit), so it never re-sends unchanged slices to the tray.
  const [savedSig, setSavedSig] = useState<string | null>(null);
  // The source image's natural pixel size (via Image.getSize) — the key to true-aspect windows
  // (no accidental stretching) and to rotation. Null until it resolves; everything falls back.
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  // Lossless orientation: quarter-turn rotation + mirror flips, applied at render time only —
  // the original image is never modified.
  const [rot, setRot] = useState<Rot>(initial?.transform?.rot ?? 0);
  const [flipH, setFlipH] = useState(!!initial?.transform?.flipH);
  const [flipV, setFlipV] = useState(!!initial?.transform?.flipV);
  // The controls/shortcuts reference now lives behind a header "?" (was a permanent right column).
  const [guideOpen, setGuideOpen] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  // Measured width of the canvas column (two-column layout) — the accurate box to size the canvas
  // into once laid out; 0 until the first onLayout, when we fall back to an estimate.
  const [measuredCanvasW, setMeasuredCanvasW] = useState(0);
  // Measured height of the scroll viewport — in two-column mode the canvas sits BESIDE the controls,
  // so it can use the whole visible height. 0 until the first layout (then we fall back to a window
  // estimate). This is what lets the canvas fill the (now taller) sheet without vertical scrolling.
  const [viewportH, setViewportH] = useState(0);
  // Provenance for the loaded image. Required before a binder can go public (the source), the
  // artist optional but encouraged. Pre-filled from the URL where derivable (an artofpkm/pin
  // link), then editable. `srcName` remembers a platform label from a known asset.
  const [artist, setArtist] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [srcName, setSrcName] = useState('');
  // Provenance class of the loaded image — 'external' (URL-pulled → PRIVATE) or 'upload' (a file
  // the user brought → public-eligible). Drives the tray PRIVATE badge + the sharing gate.
  const [origin, setOrigin] = useState<ArtAttribution['origin']>(undefined);
  // While a pasted/dragged remote image is being fetched INTO the user's own bucket (we host what
  // the user brings — never a hotlink). Shows a spinner; errors surface an "Upload instead" note.
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  // The Pexels / Pixabay search, folded away until asked for; the picked picture takes the same
  // re-host path as a pasted URL, credited to its photographer.
  const [stockOpen, setStockOpen] = useState(false);
  const [stockBusy, setStockBusy] = useState<string | null>(null);
  const loadImage = useCallback((url: string, seed?: ArtAttribution) => {
    setImageUrl(url);
    setFailed(false);
    setUrlInput('');
    setRot(0);
    setFlipH(false);
    setFlipV(false);
    // Seed the credit fields: an asset's known attribution wins; else derive from the URL.
    const a = seed ?? deriveAttribution(url);
    setArtist(a.artist ?? '');
    setSourceUrl(a.sourceUrl ?? '');
    setSrcName(a.sourceName ?? '');
    setOrigin(a.origin);
  }, []);

  // Bring a REMOTE image url in — shared by URL paste AND drag-drop. We FETCH the image and upload
  // a copy to the user's own bucket (importRemoteArtToBucket), so nothing is ever hotlinked: the
  // slot holds the user's own hosted copy, while the ORIGINAL url is kept only as attribution (the
  // credit / public-binder source).
  // If the fetch fails (a host we can't reach), we tell the user to Upload — never store the link.
  const loadRemoteUrl = useCallback(
    async (u: string) => {
      const derived = deriveAttribution(u);
      const base: ArtAttribution = { ...derived, sourceUrl: derived.sourceUrl ?? u };
      // Pulled from an outside URL — provenance we can't verify → PRIVATE. Hosting a copy in the
      // user's bucket does not change that; only a file the user uploads + attests is public.
      const attribution: ArtAttribution = { ...base, origin: 'external' };
      setImporting(true);
      setImportError(null);
      try {
        const hostedUrl = await importRemoteArtToBucket(u);
        loadImage(hostedUrl, attribution); // imageUrl = user's bucket copy; credit = original source
      } catch (e) {
        setImportError((e as Error).message);
      } finally {
        setImporting(false);
      }
    },
    [loadImage],
  );

  // Upload a user's own file (drop or picker) into their bucket, then load the hosted copy. A
  // brought file is 'upload' provenance — public-eligible once the user attests their rights.
  const importFile = useCallback(
    async (file: Blob, name?: string) => {
      setImporting(true);
      setImportError(null);
      try {
        const hostedUrl = await uploadArtImage(file, name);
        loadImage(hostedUrl, { sourceName: 'your upload', origin: 'upload' });
      } catch (e) {
        setImportError((e as Error).message);
      } finally {
        setImporting(false);
      }
    },
    [loadImage],
  );

  // WHAT THIS PAGE WANTS PICTURES OF (owner, 2026-10-22): the last search, the last card placed,
  // or the page's cards. It starts the free-photo search.
  const artLead = useArtLead(pageArt?.cardIds ?? NO_CARDS, pageArt?.title, !!pageArt);

  // Resolve the image's natural size — re-runs per source. getSize failing (odd host / blob
  // quirk) just leaves `natural` null and the studio behaves like before this feature.
  /* eslint-disable react-hooks/set-state-in-effect -- reset + async resolve per source image */
  useEffect(() => {
    setNatural(null);
    if (!imageUrl) return;
    let stale = false;
    RNImage.getSize(
      imageUrl,
      (w, h) => {
        if (!stale && w > 0 && h > 0) setNatural({ w, h });
      },
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [imageUrl]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Web: drop an image (or its URL) dragged from anywhere — a gallery tab, your files — onto the
  // studio to load it. A drop while the studio is open is for us.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      setDropActive(true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (e.relatedTarget === null) setDropActive(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      setDropActive(false);
      const dt = e.dataTransfer;
      if (!dt) return;
      let url = (dt.getData('text/uri-list') || dt.getData('text/plain') || '').trim();
      if (!/^https?:\/\//i.test(url)) {
        const html = dt.getData('text/html');
        const m = html ? html.match(/<img[^>]+src=["']([^"']+)["']/i) : null;
        url = m ? m[1] : '';
      }
      if (/^https?:\/\//i.test(url)) {
        // A dragged remote image → fetch it into the user's bucket (no hotlink); artofpkm urls
        // also resolve to full attribution.
        void loadRemoteUrl(url);
        return;
      }
      // A dropped FILE the user brought → upload it to their bucket (persisted, not a transient blob).
      const file = dt.files && dt.files[0];
      if (file && file.type.startsWith('image/')) void importFile(file, (file as File).name);
    };
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('dragleave', onDragLeave);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('dragleave', onDragLeave);
      document.removeEventListener('drop', onDrop);
    };
  }, [loadImage, loadRemoteUrl, importFile]);

  // Workspace: fill what the viewport allows — capped by BOTH width and height so the whole
  // page-shaped grid stays on screen. In two-column mode the canvas sits in its own column, so we
  // size it to that column's measured width (estimated until the first layout); stacked, it uses
  // the full sheet width as before. Height is the same viewport budget in both layouts.
  const twoCol = width >= TWO_COL_MIN;
  const estCanvasW = twoCol
    ? Math.min(width - 48, 1400) - CONTROLS_W - COL_GAP
    : Math.min(width - 48, 960);
  const availW = Math.max(
    240,
    twoCol ? Math.min(measuredCanvasW > 0 ? measuredCanvasW : estCanvasW, 1100) : estCanvasW,
  );
  // Two-column: fill the measured viewport (canvas is beside the controls). We subtract the chrome
  // that sits INSIDE the scroll content around the canvas — the scroll's 16px top+bottom padding
  // (32) + the canvasWrap's 4px marginTop + a small buffer — so the canvas fits exactly and the tab
  // doesn't scroll by default. Single-column: the old window budget (controls stack above the canvas).
  const availH = Math.max(300, twoCol && viewportH > 0 ? viewportH - 40 : height - 360);
  // THE gap IS A SHARE OF THE POCKET (binderLayout POCKET_GAP_RATIO, owner 2026-09-17). It was a
  // fixed 6px on a canvas whose pocket width depends on the window, so the space between two cut
  // windows was a different fraction of the pocket on every screen, and pieces cut here met at a
  // step on the page. One ratio here and in every renderer, and they meet.
  const cellW = Math.min(
    availW / (cols + POCKET_GAP_RATIO * (cols - 1)),
    availH / (rows * CARD_ASPECT + POCKET_GAP_RATIO * (rows - 1)),
  );
  const cellH = cellW * CARD_ASPECT;
  const gap = cellW * POCKET_GAP_RATIO;
  const canvasW = cellW * cols + gap * (cols - 1);
  const canvasH = cellH * rows + gap * (rows - 1);

  // --- true-aspect crop windows -------------------------------------------------------------
  // The window lives in fractions of the (rotated) image. `ratio` is the h-per-w a window needs
  // for its content to render true-to-aspect on this canvas; 0 while the natural size is unknown.
  const natT = useMemo(
    () => (natural ? (rot === 90 || rot === 270 ? { w: natural.h, h: natural.w } : natural) : null),
    [natural, rot],
  );
  const ratio = natT && canvasW > 0 && canvasH > 0 ? (canvasH / canvasW) * (natT.w / natT.h) : 0;
  /** Largest true-aspect window fully inside the image — "Scale to fit"'s starting frame. */
  const coverWin = useMemo<Win>(() => {
    if (!ratio) return { x: 0, y: 0, w: 1, h: 1 };
    const w = Math.min(1, 1 / ratio);
    const h = w * ratio;
    return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
  }, [ratio]);
  /** Smallest true-aspect window CONTAINING the whole image — "Original aspect" (letterboxed). */
  const containWin = useMemo<Win>(() => {
    if (!ratio) return { x: 0, y: 0, w: 1, h: 1 };
    const w = Math.max(1, 1 / ratio);
    const h = w * ratio;
    return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
  }, [ratio]);

  // Re-frame when the source, rotation, fit mode, or canvas aspect changes. 'contain' pins the
  // window to the whole image; 'cover' starts from the best-fill frame (then pan/zoom freely).
  const skipSnap = useRef(false);
  useEffect(() => {
    if (skipSnap.current) {
      skipSnap.current = false;
      return;
    }
    setWin(fit === 'contain' ? containWin : coverWin);
  }, [fit, containWin, coverWin]);

  /**
   * UNDO. Ctrl/Cmd-Z, the way every other tool that cuts things up works.
   *
   * The studio had none, and it is the one screen in the app where a single keystroke can destroy
   * minutes of work: Merge folds two pieces into one, Delete throws pieces away, Reset drops the
   * whole arrangement, and a stray drag re-frames art you had lined up by eye. The only recovery
   * was to start the picture over.
   *
   * A snapshot is the whole framing session — the cut, the pieces, the window, the rotation and the
   * flips — because those interact: undoing a merge without restoring the window it was merged
   * under would put the pieces back showing different art.
   *
   * The framing gestures COALESCE. A pan is hundreds of state changes; one per frame would make
   * undo mean "move one pixel back" and bury the merge you actually wanted to undo. So a run of
   * panning or zooming records once, at the moment it begins, and the run's end is the same
   * 900ms idle the guides already use.
   */
  const snapshot = useCallback(
    (): StudioSnap => ({ grid, panels, win, rot, flipH, flipV, fit }),
    [grid, panels, win, rot, flipH, flipV, fit],
  );
  const [past, setPast] = useState<StudioSnap[]>([]);
  const [future, setFuture] = useState<StudioSnap[]>([]);
  const remember = useCallback(() => {
    // A cap, not a leak: thirty steps is far more than a framing session needs, and every entry
    // holds a copy of the panel list.
    setPast((p) => [...p, snapshot()].slice(-30));
    setFuture([]);
  }, [snapshot]);
  const restore = useCallback((snap: StudioSnap) => {
    // The re-frame effect fires on any fit/aspect change and would immediately overwrite the
    // window we are restoring. This is the same escape hatch "Just the art" uses.
    skipSnap.current = true;
    setGrid(snap.grid);
    setPanels(snap.panels);
    setWin(snap.win);
    setRot(snap.rot);
    setFlipH(snap.flipH);
    setFlipV(snap.flipV);
    setFit(snap.fit);
    setSelected(new Set());
  }, []);
  const undo = useCallback(() => {
    if (!past.length) return;
    setFuture((f) => [...f, snapshot()]);
    setPast((p) => p.slice(0, -1));
    restore(past[past.length - 1]);
  }, [past, snapshot, restore]);
  const redo = useCallback(() => {
    if (!future.length) return;
    setPast((p) => [...p, snapshot()]);
    setFuture((f) => f.slice(0, -1));
    restore(future[future.length - 1]);
  }, [future, snapshot, restore]);

  /**
   * SNAP TO THE PAGE'S OWN GRID.
   *
   * The alignment you nearly always want — art flush with a pocket edge, or its middle on the
   * crease between two — was a pixel hunt you lose: land two pixels off and the seam between the
   * pockets magnifies it. Now the image's edges and centre click onto the pocket lines when they
   * come within a few pixels. It is a pull, not a cage: every position that was reachable before
   * still is, the pull only bends the last few pixels, and this turns it off outright.
   */
  const [snap, setSnap] = useState(true);
  const xLines = useMemo(() => gridLines(cols, cellW, gap), [cols, cellW, gap]);
  const yLines = useMemo(() => gridLines(rows, cellH, gap), [rows, cellH, gap]);

  /**
   * Guides show only while you are MOVING the frame, and linger a moment after.
   *
   * The default framing is centred, so a guide drawn purely on "is it aligned?" is lit the instant
   * the art loads and never goes out — permanent furniture across the middle of the canvas, which
   * you start composing around instead of reading. Tied to the gesture instead, the canvas is
   * quiet at rest and the line arrives exactly when it means something: you moved, and it caught.
   */
  const [framing, setFraming] = useState(false);
  // One undo entry per RUN of framing, not per frame: `framing` is already the "a gesture is in
  // flight" flag, so its rising edge is exactly the moment worth recording.
  const touchFrame = useCallback(() => {
    if (!framing) remember();
    setFraming(true);
  }, [framing, remember]);
  // The timer re-arms off `win`, so every pan frame pushes the fade-out back without a ref the
  // gesture would have to reach through — one effect, cleaned up on each change and on unmount.
  useEffect(() => {
    if (!framing) return;
    const t = setTimeout(() => setFraming(false), 900);
    return () => clearTimeout(t);
  }, [framing, win]);
  /** Pull a window onto the grid, then re-clamp — snapping must never push it past its leash. */
  const withSnap = useCallback(
    (w: Win): Win => {
      if (!snap || !canvasW || !canvasH) return w;
      return {
        ...w,
        x: clampAxis(snapAxis(w.x, w.w, canvasW, xLines).value, w.w),
        y: clampAxis(snapAxis(w.y, w.h, canvasH, yLines).value, w.h),
      };
    },
    [snap, canvasW, canvasH, xLines, yLines],
  );

  const panBy = useCallback(
    (dx: number, dy: number) => {
      if (fit === 'contain') return; // whole image, locked frame
      if (!canvasW || !canvasH) return;
      touchFrame();
      setWin((prev) =>
        withSnap({
          ...prev,
          x: clampAxis(prev.x - (dx / canvasW) * prev.w, prev.w),
          y: clampAxis(prev.y - (dy / canvasH) * prev.h, prev.h),
        }),
      );
    },
    [fit, canvasW, canvasH, withSnap, touchFrame],
  );

  /**
   * Zoom by any factor, about any point.
   *
   * Two changes from the old fixed-step zoom, and both are about how it FEELS. The factor is
   * continuous, so a trackpad or a pinch moves the frame by as much as your fingers did instead of
   * jumping a fixed 15% chunk; and it is anchored, so the thing under your pointer stays under your
   * pointer. Centre-anchored zoom is why framing used to take three corrections — every notch
   * shoved the subject you were aiming at back toward the middle.
   */
  const zoomAt = useCallback(
    (factor: number, anchorX = 0.5, anchorY = 0.5) => {
      if (fit === 'contain') return;
      touchFrame();
      setWin((prev) => {
        // Uniform scale so the window keeps its true aspect. Zoom-in floor ~1/8 of the image;
        // zoom-out ceiling a bit past "whole image" so you can frame with a margin.
        const maxW = ratio ? containWin.w * 1.35 : 1;
        const maxH = ratio ? containWin.h * 1.35 : 1;
        const s = clamp(
          factor,
          0.12 / Math.max(prev.w, prev.h),
          Math.min(maxW / prev.w, maxH / prev.h),
        );
        const next = zoomWindow(prev, s, anchorX, anchorY);
        return withSnap({
          w: next.w,
          h: next.h,
          x: clampAxis(next.x, next.w),
          y: clampAxis(next.y, next.h),
        });
      });
    },
    [fit, ratio, containWin, withSnap, touchFrame],
  );
  /**
   * The buttons and the keyboard have no pointer to anchor to — so they anchor to whatever the art
   * is LINED UP WITH.
   *
   * Zooming about the middle is right when nothing is aligned and exactly wrong when something is:
   * you push the art flush into the corner, press +, and the alignment you just made slides away
   * because both sides grew equally. Anchored on the snapped edge, the same press grows the art out
   * of that corner and leaves the corner where it was — which is what "scale up in a direction"
   * means. Each axis decides for itself, so an edge-snapped image grows from its edge and stays
   * centred on the other axis.
   */
  const zoomBy = useCallback(
    (factor: number) => {
      const ax = snap ? snapAnchor(win.x, win.w, canvasW, xLines) : null;
      const ay = snap ? snapAnchor(win.y, win.h, canvasH, yLines) : null;
      zoomAt(factor, ax ?? 0.5, ay ?? 0.5);
    },
    [zoomAt, snap, win, canvasW, canvasH, xLines, yLines],
  );

  const rotate = useCallback(
    (dir: 1 | -1) => {
      if (!natural) return; // the width/height swap needs the natural size to render correctly
      remember();
      setRot((r) => ((((r + dir * 90) % 360) + 360) % 360) as Rot);
    },
    [natural, remember],
  );

  /**
   * `additive` is the difference between "select this piece" and "select this piece TOO", and it
   * used to be spelled only as a held Ctrl or Shift. A finger cannot hold Ctrl — so on a phone
   * there was no way to select two pieces, and Merge, the studio's core craft move, was
   * unreachable on the device most people photograph their cards with. A long press says the same
   * thing a modifier does, in the idiom the platform already uses for extending a selection.
   */
  const selectAt = useCallback(
    (x: number, y: number, additive = false) => {
      if (!cellW) return;
      const c = clamp(Math.floor(x / (cellW + gap)), 0, cols - 1);
      const r = clamp(Math.floor(y / (cellH + gap)), 0, rows - 1);
      const panel = panels.find((p) => r >= p.r && r < p.r + p.rs && c >= p.c && c < p.c + p.cs);
      if (!panel) return;
      setSelected((sel) => {
        const next = new Set(sel);
        if (additive || multiKeyHeld) {
          if (next.has(panel.id)) next.delete(panel.id);
          else next.add(panel.id);
        } else {
          next.clear();
          next.add(panel.id);
        }
        return next;
      });
    },
    [cellW, cellH, gap, rows, cols, panels],
  );
  const selectAlso = useCallback((x: number, y: number) => selectAt(x, y, true), [selectAt]);

  const merge = useCallback(() => {
    remember();
    setPanels((ps) => {
      const chosen = ps.filter((p) => selected.has(p.id));
      if (chosen.length < 2) return ps;
      const minR = Math.min(...chosen.map((p) => p.r));
      const maxR = Math.max(...chosen.map((p) => p.r + p.rs));
      const minC = Math.min(...chosen.map((p) => p.c));
      const maxC = Math.max(...chosen.map((p) => p.c + p.cs));
      const bboxCells = (maxR - minR) * (maxC - minC);
      const selCells = chosen.reduce((n, p) => n + p.rs * p.cs, 0);
      const others = ps.filter((p) => !selected.has(p.id));
      const overlaps = others.some(
        (p) => p.r < maxR && p.r + p.rs > minR && p.c < maxC && p.c + p.cs > minC,
      );
      if (selCells !== bboxCells || overlaps) return ps; // selection isn't a clean rectangle
      // ANY clean rectangle merges (owner, 2026-09-17). A real side-load pocket takes a single
      // or a folded 1×2, and the print sheet cuts a bigger piece down to those and says so; the
      // studio no longer stands in the way of the shape someone wants on the page.
      return [...others, { id: uid('panel'), r: minR, c: minC, rs: maxR - minR, cs: maxC - minC }];
    });
    setSelected(new Set());
  }, [selected, remember]);

  // Would merging the current selection make one clean rectangle? Drives the Merge button state
  // + the hint line, mirroring the guard inside merge(). `mergeFold` is the classic sideways
  // pair, the one shape a real pocket pair takes whole; the hint says so.
  const mergeShape = useMemo(() => {
    if (selected.size < 2) return null;
    const chosen = panels.filter((p) => selected.has(p.id));
    if (chosen.length < 2) return null;
    const minR = Math.min(...chosen.map((p) => p.r));
    const maxR = Math.max(...chosen.map((p) => p.r + p.rs));
    const minC = Math.min(...chosen.map((p) => p.c));
    const maxC = Math.max(...chosen.map((p) => p.c + p.cs));
    const selCells = chosen.reduce((n, p) => n + p.rs * p.cs, 0);
    if (selCells !== (maxR - minR) * (maxC - minC)) return null;
    const others = panels.filter((p) => !selected.has(p.id));
    if (others.some((p) => p.r < maxR && p.r + p.rs > minR && p.c < maxC && p.c + p.cs > minC)) return null;
    return { rs: maxR - minR, cs: maxC - minC };
  }, [selected, panels]);
  const mergeLegal = mergeShape !== null;
  const mergeFold = mergeShape?.rs === 1 && mergeShape?.cs === 2;

  // Split only means something when a selected panel is actually merged (spans >1 cell) — drives
  // whether the contextual Split action shows.
  const canSplit = useMemo(
    () => panels.some((p) => selected.has(p.id) && (p.rs > 1 || p.cs > 1)),
    [panels, selected],
  );

  const split = useCallback(() => {
    remember();
    setPanels((ps) => {
      const out: Panel[] = [];
      for (const p of ps) {
        if (selected.has(p.id) && (p.rs > 1 || p.cs > 1)) {
          for (let i = 0; i < p.rs; i += 1) {
            for (let j = 0; j < p.cs; j += 1) out.push({ id: uid('panel'), r: p.r + i, c: p.c + j, rs: 1, cs: 1 });
          }
        } else {
          out.push(p);
        }
      }
      return out;
    });
    setSelected(new Set());
  }, [selected, remember]);

  // Drop the selected pieces entirely — not every cut is tray-worthy (sky corners, empty
  // margins), so "Save slices" only sends what's still on the canvas. Reset restores the grid.
  const removePanels = useCallback(() => {
    remember();
    setPanels((ps) => ps.filter((p) => !selected.has(p.id)));
    setSelected(new Set());
  }, [selected, remember]);

  const reset = useCallback(() => {
    remember();
    setPanels(makeGrid(rows, cols));
    setSelected(new Set());
    setRot(0);
    setFlipH(false);
    setFlipV(false);
    setWin(fit === 'contain' ? containWin : coverWin);
  }, [rows, cols, fit, containWin, coverWin, remember]);

  /**
   * Change the cut. The panels are rebuilt from the new shape rather than mapped across it — a
   * merged pair has no meaning in a grid that no longer has those two pockets — and the re-frame
   * effect re-fits the window, because a different rows×cols is a different canvas aspect.
   */
  const changeGrid = useCallback(
    (r: number, c: number) => {
      if (r === rows && c === cols) return;
      remember();
      setGrid({ rows: r, cols: c });
      setPanels(makeGrid(r, c));
      setSelected(new Set());
      // Seams only when there is more than one piece; a whole piece previews whole.
      setSliced(r * c > 1);
    },
    [rows, cols, remember],
  );

  const loadUrl = useCallback(() => {
    const u = urlInput.trim();
    if (!/^https?:\/\/\S+$/i.test(u)) return;
    void loadRemoteUrl(u);
  }, [urlInput, loadRemoteUrl]);

  // A fingerprint of the current framing (source + orientation + window + piece layout). Two
  // consecutive saves with the same signature would tray-duplicate, so "Done" saves only when this
  // differs from the last-saved signature. Pan/zoom counts as a change — re-saving reframed art is
  // intended; saving twice with zero edits in between is not.
  const currentSig = useMemo(
    () =>
      imageUrl
        ? JSON.stringify({ imageUrl, rot, flipH, flipV, win, p: panels.map((p) => [p.r, p.c, p.rs, p.cs]) })
        : '',
    [imageUrl, rot, flipH, flipV, win, panels],
  );

  // The studio's pieces. Each grid piece (1×1, or a merged folded 1×2) becomes a SavedSlice
  // carrying its window of the image — the source is never re-encoded — with the piece's place in
  // the cut, so a host can seat the whole cut on a page at once.
  const buildPieces = useCallback((): StudioPiece[] | null => {
    if (!imageUrl || !panels.length) return null;
    const transform: ImageTransform | undefined =
      rot !== 0 || flipH || flipV
        ? { rot, ...(flipH ? { flipH: true } : {}), ...(flipV ? { flipV: true } : {}) }
        : undefined;
    const groupId = uid('slicegrp');
    const label = domainOf(imageUrl);
    // Build the credit from the fields, filling the source name/url from the URL when the user
    // left them blank. Attach only when there's something worth carrying.
    const trimmedArtist = artist.trim();
    const trimmedSource = sourceUrl.trim();
    const derived = deriveAttribution(imageUrl);
    // Always carry the origin (the sharing gate reads it), even when there's no credit text.
    const attribution: ArtAttribution | undefined =
      trimmedArtist || trimmedSource || derived.sourceUrl || origin
        ? {
            sourceName: srcName || derived.sourceName,
            ...(trimmedArtist ? { artist: trimmedArtist } : {}),
            ...(trimmedSource || derived.sourceUrl
              ? { sourceUrl: trimmedSource || derived.sourceUrl }
              : {}),
            ...(origin ? { origin } : {}),
          }
        : undefined;
    return panels.map((p) => ({
      r: p.r,
      c: p.c,
      slice: {
        // A real UUID — saved_slices.id is a Postgres uuid column, so a `slice-…` string id makes
        // every insert fail (silently: the tray is optimistic) and nothing ever persists.
        id: uuidv4(),
        imageUrl,
        crop: panelCrop(p, rows, cols, win),
        fit: 'cover',
        transform,
        rs: p.rs,
        cs: p.cs,
        groupId,
        label,
        attribution,
      },
    }));
  }, [imageUrl, rot, flipH, flipV, panels, rows, cols, win, artist, sourceUrl, srcName, origin]);

  /** Save to the tray. Where each piece fits is decided later, when it is dragged into a pocket. */
  const saveSlices = useCallback(() => {
    const pieces = buildPieces();
    if (!pieces) return;
    onSaveSlices(pieces.map((p) => p.slice));
    setSavedSig(currentSig); // this framing is now on the tray — "Done" won't re-save it
  }, [buildPieces, onSaveSlices, currentSig]);

  /**
   * PLACE ON PAGE (owner, 2026-10-22): the whole cut lands on the page the studio was opened from,
   * skipping the tray and the drag. The host decides where (the pocket it came from, else the first
   * free run) and says whether it managed; when it did not, nothing is lost and the studio stays.
   */
  const placePieces = useCallback(() => {
    const pieces = buildPieces();
    if (!pieces || !onPlace) return;
    if (onPlace(pieces)) setSavedSig(currentSig);
  }, [buildPieces, onPlace, currentSig]);

  // Web: keyboard shortcuts + tracking Shift/Ctrl for multi-select.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const sync = (e: KeyboardEvent) => {
      multiKeyHeld = e.shiftKey || e.ctrlKey || e.metaKey;
    };
    const down = (e: KeyboardEvent) => {
      sync(e);
      // Don't hijack typing in the URL field (an "m" there must not merge panels).
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      // Undo first, and before the single-letter shortcuts: Ctrl-Z must never be read as a bare
      // "z", and the browser's own undo has nothing here worth doing.
      if ((e.metaKey || e.ctrlKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && k === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (k === 'm') merge();
      else if (k === 'b') split();
      else if (k === 'r') rotate(1);
      else if (e.key === 'Delete' || e.key === 'Backspace') removePanels();
      else if (e.key === 'Escape') {
        // Esc clears the selection — and must NOT also close the studio (the RN Modal listens
        // for Escape too and would discard the whole framing session). Remember that this
        // Escape was consumed so onRequestClose can swallow the Modal's close.
        escapeConsumedAt.current = Date.now();
        setSelected(new Set());
        e.stopPropagation();
        e.preventDefault();
      } else if (e.key === '+' || e.key === '=') zoomBy(BUTTON_ZOOM_STEP);
      else if (e.key === '-' || e.key === '_') zoomBy(1 / BUTTON_ZOOM_STEP);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', sync);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', sync);
    };
  }, [merge, split, rotate, zoomBy, removePanels, undo, redo]);

  // When Escape just cleared a selection, the Modal's own Escape handling must not ALSO close
  // the studio (that would throw away the whole framing session). See the keydown handler.
  const escapeConsumedAt = useRef(0);
  const requestClose = useCallback(() => {
    if (Date.now() - escapeConsumedAt.current < 600) return;
    onClose();
  }, [onClose]);

  // Web: scroll wheel over the IMAGE PANEL zooms; wheel anywhere else (the controls, the page/sheet)
  // scrolls normally. Attaching to the canvas node itself — not its centring wrapper — is what scopes
  // the zoom (and the scroll-blocking preventDefault) to a pointer that's directly over the image.
  const canvasRef = useRef<View | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || !imageUrl) return;
    const node = canvasRef.current as unknown as HTMLElement | null;
    if (!node || typeof node.addEventListener !== 'function') return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Scale by HOW MUCH was scrolled, not merely which way. A mouse notch reports ~100px and
      // still moves about the old 12%; a trackpad reports a handful of pixels per frame and now
      // gives the fine, continuous zoom it always should have. deltaMode says whether the browser
      // is counting pixels, lines, or pages — reading deltaY without it makes Firefox lurch.
      const px =
        e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * node.clientHeight : e.deltaY;
      // ⌘/Ctrl for fine, Shift for coarse. Fine is the one that matters: framing to the pixel was
      // impossible when the smallest possible move was a whole notch.
      //
      // (A trackpad pinch arrives here as a ctrl-wheel, which the browser does to make pinch look
      // like a zoom gesture. So a pinch on the pad gets the fine rate too — right for the same
      // reason, since its deltas are small and continuous.)
      const rate = e.ctrlKey || e.metaKey ? ZOOM_RATE_FINE : e.shiftKey ? ZOOM_RATE_COARSE : ZOOM_RATE;
      const r = node.getBoundingClientRect();
      zoomAt(
        Math.exp(clamp(px, -240, 240) * rate),
        r.width ? (e.clientX - r.left) / r.width : 0.5,
        r.height ? (e.clientY - r.top) / r.height : 0.5,
      );
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [zoomAt, imageUrl]);

  /**
   * PINCH TO ZOOM — the studio's one framing control that a phone simply did not have.
   *
   * Everything else here had a touch answer (drag pans, tap selects); zoom was a pair of + / −
   * buttons, so framing art on the device most people photograph their cards with meant tapping a
   * button twenty times. `e.scale` is cumulative from the start of the pinch, so the incremental
   * factor is the ratio against the last frame — and it is inverted, because a bigger pinch means
   * a smaller window.
   */
  const pinchTo = useCallback(
    (factor: number, focalX: number, focalY: number) => {
      zoomAt(factor, canvasW ? focalX / canvasW : 0.5, canvasH ? focalY / canvasH : 0.5);
    },
    [zoomAt, canvasW, canvasH],
  );

  const gesture = useMemo(() => {
    const pan = Gesture.Pan().onChange((e) => {
      runOnJS(panBy)(e.changeX, e.changeY);
    });
    const tap = Gesture.Tap().onEnd((e) => {
      runOnJS(selectAt)(e.x, e.y);
    });
    // Held, not tapped: adds to the selection instead of replacing it. Ordered ahead of tap in the
    // Exclusive below so a deliberate hold is never read as a plain tap that clears what you had.
    const hold = Gesture.LongPress()
      .minDuration(350)
      .onStart((e) => {
        runOnJS(selectAlso)(e.x, e.y);
      });
    const pinch = Gesture.Pinch()
      // `scaleChange` is the per-frame ratio the handler already computes; deriving it here from
      // the cumulative `scale` would mean keeping running state inside a gesture built in render,
      // which is exactly the mutation the compiler is right to refuse.
      .onChange((e) => {
        if (!(e.scaleChange > 0)) return;
        runOnJS(pinchTo)(1 / e.scaleChange, e.focalX, e.focalY);
      });
    // Simultaneous, not raced: two fingers on the glass are usually pinching AND sliding, and
    // making them pick one is what makes a canvas feel stiff.
    return Gesture.Simultaneous(pinch, Gesture.Exclusive(pan, hold, tap));
  }, [panBy, selectAt, selectAlso, pinchTo]);

  /**
   * The alignment guides, read back off the window rather than remembered from the snap that
   * caused them. A second piece of state could disagree with where the art actually sits; this
   * cannot, and it also surfaces alignments you reached by hand rather than by snapping.
   */
  const guides = useMemo(() => {
    if (!snap || !framing || !canvasW || !canvasH) return { x: [], y: [] };
    return {
      x: activeGuides(win.x, win.w, canvasW, xLines),
      y: activeGuides(win.y, win.h, canvasH, yLines),
    };
  }, [snap, framing, win, canvasW, canvasH, xLines, yLines]);

  const box = (p: Panel) => ({
    position: 'absolute' as const,
    left: p.c * (cellW + gap),
    top: p.r * (cellH + gap),
    width: p.cs * cellW + (p.cs - 1) * gap,
    height: p.rs * cellH + (p.rs - 1) * gap,
  });

  // When a legal sideways pair is selected, draw the crease down the middle of the pair so the
  // "fold in half, slide a half into each pocket" gesture is visible on the canvas itself — the
  // core craft move made tangible rather than buried in the shortcut list.
  const foldHint = useMemo(() => {
    if (!mergeLegal || !cellW) return null;
    const chosen = panels.filter((p) => selected.has(p.id));
    if (!chosen.length) return null;
    const minC = Math.min(...chosen.map((p) => p.c));
    const minR = Math.min(...chosen.map((p) => p.r));
    return { left: minC * (cellW + gap) + cellW + gap / 2, top: minR * (cellH + gap), height: cellH };
  }, [mergeLegal, panels, selected, cellW, cellH, gap]);

  const hasImage = Boolean(imageUrl);

  // Open on a wide screen (it costs nothing there) and whenever there is no art yet (it is the only
  // way in). Folded only in the case where it is pure obstruction: a phone, mid-framing.
  const showSource = twoCol || !hasImage || sourceOpen;
  const selCount = selected.size;
  // Saving would pass the account's artwork cap (a retention cap: slices KEPT, not a rate).
  const wouldExceedTray = hasImage && panels.length > 0 && trayCount + panels.length > trayLimit;

  // "Done" (in the host sheet header) commits unsaved framing before closing, so reaching for the
  // conventional finish button no longer silently discards your slices. Same guards as the Save
  // button (need art + pieces + headroom) plus the dirty check, so it never duplicates a save.
  useImperativeHandle(
    ref,
    () => ({
      commit: () => {
        if (hasImage && panels.length > 0 && !wouldExceedTray && currentSig !== savedSig) saveSlices();
      },
    }),
    [hasImage, panels.length, wouldExceedTray, currentSig, savedSig, saveSlices],
  );

  // The three studio-level controls — title, help, and Save slices. Shared so they can sit in the
  // full-screen header (standalone) OR at the top of the left controls column (embedded), where
  // they replace a whole header row and free the vertical space for the canvas.
  const titleEl = (
    <ThemedText type="subtitle" numberOfLines={1} style={styles.headerTitle}>
      Advanced editing
    </ThemedText>
  );
  const helpBtn = (
    <Pressable
      onPress={() => setGuideOpen(true)}
      hitSlop={10}
      accessibilityLabel="Controls & shortcuts"
      style={[styles.helpBtn, MODAL_SHELL && v2.helpBtn]}>
      <Text style={styles.helpBtnText}>?</Text>
    </Pressable>
  );
  const actionOff = !hasImage || !panels.length || wouldExceedTray;
  const pieceWord = panels.length === 1 ? 'piece' : 'pieces';
  const saveBtn = onPlace ? (
    <View style={styles.actionPair}>
      <Pressable onPress={saveSlices} hitSlop={10} disabled={actionOff}>
        <View style={[styles.trayBtn, MODAL_SHELL && v2.tap, actionOff && styles.disabled]}>
          <Text style={styles.trayBtnText}>Save to tray</Text>
        </View>
      </Pressable>
      <Pressable onPress={placePieces} hitSlop={10} disabled={actionOff} testID="studio-place">
        <View style={[styles.placeBtn, MODAL_SHELL && v2.tap, actionOff && styles.disabled]}>
          <Text style={styles.placeBtnText}>
            {hasImage && panels.length > 1 ? `Place ${panels.length} ${pieceWord}` : replacing ? 'Apply to pocket' : 'Place on page'}
          </Text>
        </View>
      </Pressable>
    </View>
  ) : (
    <Pressable onPress={saveSlices} hitSlop={10} disabled={actionOff}>
      <View style={[styles.placeBtn, MODAL_SHELL && v2.tap, actionOff && styles.disabled]}>
        <Text style={styles.placeBtnText}>
          Save to tray{hasImage && panels.length ? ` (${panels.length})` : ''}
        </Text>
      </View>
    </Pressable>
  );

  const body = (
    <>
        {/* Standalone (e.g. the tray's "New") keeps a full-screen header with Close on the left and
            the studio actions on the right. Embedded has no header row at all, the same actions
            live at the top of the left controls column (see studioActions below). */}
        {!embedded ? (
          <View style={styles.header}>
            {MODAL_SHELL ? (
              // Round 6 (15): a 44 pt ×, as every other surface closes.
              <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" testID="studio-close" style={({ pressed }) => [v2.close, pressed && styles.pressed]}>
                <Text style={v2.closeGlyph}>×</Text>
              </Pressable>
            ) : (
              <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
                <Text style={styles.headerAction}>Close</Text>
              </Pressable>
            )}
            <View style={styles.headerRight}>
              {titleEl}
              {helpBtn}
              {saveBtn}
            </View>
          </View>
        ) : null}

        {wouldExceedTray ? (
          <View style={styles.capNote}>
            {guest ? (
              <SignInPerk
                surface="slice_studio"
                message={`You’re keeping ${trayCount} of ${trayLimit} guest artworks. Create a free account to keep up to ${TIER_LIMITS.free.artUploads}.`}
              />
            ) : (
              <CapGateOffer
                message={`You’re keeping ${trayCount} of ${trayLimit} artworks. Saving ${panels.length} more needs a bigger plan.`}
                trialMessage={`You’re keeping ${trayCount} of ${trayLimit} artworks. They all stay. PRO keeps as many as you like. Try it free for ${TRIAL_DAYS_TEXT}.`}
                surface="slice_studio"
                onBeforePress={onClose}
              />
            )}
          </View>
        ) : null}

        <ScrollView
          contentContainerStyle={styles.scroll}
          onLayout={(e) => setViewportH(e.nativeEvent.layout.height)}>
         {/* THE ART GOES FIRST WHEN THERE IS ONLY ONE COLUMN.
             Stacked, the controls came first and the canvas was below them — so on the device with
             the least room, you scrolled past every control in the studio to reach the thing you
             came to look at, and framing happened in a ~300px window at the bottom of a long page.
             That inverts the one rule this product has.

             Done with column-reverse rather than by swapping the JSX, deliberately: these are two
             enormous blocks inside a 1500-line render, and reordering them in source to change a
             phone layout is a lot of risk for the same pixels. The cost is that DOM order stays
             controls-then-canvas while visual order is canvas-then-controls — which for a reader
             who is not looking at the canvas is the more useful order anyway. */}
         <View style={[styles.columns, twoCol ? styles.columnsRow : styles.columnsStacked]}>
          {/* LEFT: everything you touch — get art in, credit it, frame it. */}
          <View style={[styles.controlsCol, twoCol && styles.controlsColFixed]}>
          {/* Studio actions (embedded): title + help + Save, atop the controls instead of a header. */}
          {embedded ? (
            <View style={styles.studioActions}>
              {titleEl}
              <View style={styles.headerRight}>
                {helpBtn}
                {saveBtn}
              </View>
            </View>
          ) : null}
          {/* GETTING ART IN, and crediting it, folds away once there is art in.

              Stacked, this block sits between the canvas and the framing controls — so on a phone,
              having loaded a picture, you scrolled past the loader you had just used, two
              paragraphs of rights guidance and two credit fields to reach the zoom. All of it
              matters once, at the start; none of it matters while you are framing. It stays open
              on a wide screen, where it costs nothing, and whenever there is no image yet, because
              then it is the only way in. */}
          {!showSource ? (
            <Pressable
              onPress={() => setSourceOpen(true)}
              style={({ pressed }) => [styles.sourceReopen, MODAL_SHELL && v2.tap, pressed && styles.pressed]}>
              <Text style={styles.sourceReopenText}>▸ Bring in other art, or credit this one</Text>
            </Pressable>
          ) : null}
          {showSource ? (
            <>
          {/* WHERE THE PICTURE COMES FROM: a picture of your own, or go looking (owner,
              2026-10-22: "less clicks, more clarity, less buttons"). The paste-a-URL row stays under
              them for the drag-friendly sites. THE USER BRINGS THE ART (owner, 2026-11-05): the
              catalog's card scans are no longer offered as a source picture. The app does not
              supply pictures to slice and print; what it shows in a pocket, it shows as a card. */}
          <View style={styles.sourceTiles}>
            <View style={styles.tileUpload}>
              <ArtUploadButton
                onUploaded={(url) => loadImage(url, { sourceName: 'your upload', origin: 'upload' })}
                onError={setImportError}
              />
              <Text style={[styles.tileSubOut, MODAL_SHELL && v2.text]}>A picture of your own</Text>
            </View>
            <Tile title={stockOpen ? 'Free photos ▴' : 'Free photos'} sub="Pexels and Pixabay" onPress={() => setStockOpen((v) => !v)} testID="studio-src-find" />
          </View>
          <View style={styles.sourceBar}>
            <View style={styles.urlWrap}>
              <TextInput
                value={urlInput}
                onChangeText={setUrlInput}
                placeholder="…or paste an image URL"
                placeholderTextColor={Palette.muted3}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
              />
              <Btn label="Load" onPress={loadUrl} />
            </View>
          </View>

          {/* FREE PHOTOS: the Pexels and Pixabay search, open on what the page is about. The
              directory of other art sites that used to sit one link away (FindArtSheet) was
              removed on 2026-11-05: the app does not point at where to copy pictures. */}
          {stockOpen ? (
            <View style={styles.stockWrap}>
              <Text style={styles.stockTitle}>Free photos</Text>
              <StockArtSearch
                initialQuery={artLead.query}
                onPick={(hit: StockHit) => {
                  if (stockBusy) return;
                  setStockBusy(`${hit.provider}:${hit.id}`);
                  setImportError(null);
                  importRemoteArtToBucket(hit.url)
                    .then((hosted) => {
                      loadImage(hosted, stockAttribution(hit));
                      setStockOpen(false);
                    })
                    .catch(() => setImportError('That picture would not download. Try another one.'))
                    .finally(() => setStockBusy(null));
                }}
                busyId={stockBusy}
                testID="studio-stock"
              />
            </View>
          ) : null}

          {/* One line on rights: the credit fields below carry the rest once a picture is in. */}
          <Text style={[styles.attribHint, MODAL_SHELL && v2.text]}>Only art you have the right to use. We keep a copy with your binder, credited.</Text>

          {importing ? (
            <View style={styles.importRow}>
              <ActivityIndicator />
              <Text style={[styles.attribHint, MODAL_SHELL && v2.text]}>Saving your image to your account…</Text>
            </View>
          ) : null}
          {importError ? <Text style={[styles.importError, MODAL_SHELL && v2.text]}>{importError}</Text> : null}

          {/* Provenance status for the loaded image. Imported art is shareable since the
              2026-08-26 loosening (it is re-hosted and credited); the note carries the
              responsibility line instead of a PRIVATE block. */}
          {hasImage && origin === 'external' ? (
            <Text style={[styles.attribHint, MODAL_SHELL && v2.text]}>
              Imported from a link. A copy is saved to your account and this can go in binders you
              share, with its credit shown. Make sure you have the rights, you are responsible for
              what you share.
            </Text>
          ) : hasImage && origin === 'upload' ? (
            <Text style={[styles.attribHint, MODAL_SHELL && v2.text]}>
              Your upload, this can go in binders you share, once you confirm you have the rights.
            </Text>
          ) : hasImage && origin === 'card' ? (
            <Text style={[styles.attribHint, MODAL_SHELL && v2.text]}>
              Official card art from the catalog, placed before 2026-11-05. It shows in binders you
              share, the same as the whole card, and prints as a labelled placeholder.
            </Text>
          ) : null}

          {/* Credit — captured with the art. A SOURCE (link to the original post/shop/artist
              page) is required before a binder using this art can go public; the artist name is
              optional but encouraged. Pre-filled from known/derivable sources. */}
          {hasImage ? (
            <View style={styles.creditBar}>
              <TextInput
                value={artist}
                onChangeText={setArtist}
                placeholder="Artist / credit (optional)"
                placeholderTextColor={Palette.muted3}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.input, styles.creditInput]}
              />
              <TextInput
                value={sourceUrl}
                onChangeText={setSourceUrl}
                placeholder="Source URL (the original post, required to make public)"
                placeholderTextColor={Palette.muted3}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.input, styles.creditInput]}
              />
            </View>
          ) : null}

            </>
          ) : null}

          {/* Framing controls only exist once there's something to frame, the empty studio stays
              quiet. Grouped, hairline-separated clusters replace the old five stacked toolbars. */}
          {hasImage ? (
            <View style={styles.controlBar}>
              {/* WHAT TO CUT, before how to frame it. Closed by default (one piece is the common
                  case now); once open it wraps rather than scrolls, a hidden shape is one nobody
                  finds. */}
              {!cutOpen && rows * cols === 1 ? (
                <Pressable onPress={() => setCutOpen(true)} hitSlop={6} style={[styles.cutLink, MODAL_SHELL && v2.tap]} testID="studio-cut-open">
                  <Text style={styles.cutLinkText}>Cut into pieces ▸</Text>
                </Pressable>
              ) : (
              <View style={styles.shapeGroup}>
                <Text style={styles.groupLabel}>Cut into</Text>
                <View style={styles.shapeRow}>
                  {visibleSliceShapes(grid, { rows: pageRows, cols: pageCols }, moreShapes).map((sh) => (
                    <Seg
                      key={shapeKey(sh)}
                      label={shapeLabel(sh)}
                      active={sh.rows === rows && sh.cols === cols}
                      onPress={() => changeGrid(sh.rows, sh.cols)}
                    />
                  ))}
                  {/* Ten shapes in one row ran off the side of the panel and buried the three
                      people reach for. The rest are one tap away and stay open once opened. */}
                  {hasMoreSliceShapes(grid, { rows: pageRows, cols: pageCols }) && MODAL_SHELL ? (
                    <TextAction label={moreShapes ? '− less' : '+ more'} onPress={() => setMoreShapes((v) => !v)} testID="studio-more-shapes" />
                  ) : hasMoreSliceShapes(grid, { rows: pageRows, cols: pageCols }) ? (
                    <Seg
                      label={moreShapes ? '− less' : '+ more'}
                      active={false}
                      onPress={() => setMoreShapes((v) => !v)}
                    />
                  ) : null}
                </View>
              </View>
              )}

              <View style={styles.divider} />

              <View style={styles.group}>
                <View style={styles.segGroup}>
                  <Seg label="Scale to fit" active={fit === 'cover'} onPress={() => setFit('cover')} />
                  <Seg label="Original" active={fit === 'contain'} onPress={() => setFit('contain')} />
                </View>
              </View>

              <View style={styles.divider} />

              <View style={styles.group}>
                {/* Hold to keep going: one tap is a small step, so reaching a distant zoom by
                    tapping would be tedious without it. */}
                <IconBtn
                  testID="studio-zoom-out"
                  label="−"
                  onPress={() => zoomBy(1 / BUTTON_ZOOM_STEP)}
                  disabled={fit === 'contain'}
                  repeat
                />
                <IconBtn
                  testID="studio-zoom-in"
                  label="+"
                  onPress={() => zoomBy(BUTTON_ZOOM_STEP)}
                  disabled={fit === 'contain'}
                  repeat
                />
                <IconBtn label="⟲" onPress={() => rotate(-1)} disabled={!natural} />
                <IconBtn label="⟳" onPress={() => rotate(1)} disabled={!natural} />
                {rot !== 0 ? <Text style={[styles.rotDeg, MODAL_SHELL && v2.text]}>{rot}°</Text> : null}
                <IconBtn label="↔" onPress={() => setFlipH((v) => !v)} active={flipH} />
                <IconBtn label="↕" onPress={() => setFlipV((v) => !v)} active={flipV} />
                {/* On by default. It only ever bends the last few pixels, so it costs nothing
                    until it saves you — but framing deliberately off-grid is a real thing to want,
                    and it should not take fighting the tool. */}
                {MODAL_SHELL ? null : (
                  <IconBtn
                    label="⌗"
                    onPress={() => setSnap((v) => !v)}
                    active={snap}
                    disabled={fit === 'contain'}
                  />
                )}
              </View>

              {/* Round 6 (15): Snap as a labelled switch after its own divider, still off on
                  Original (contain), where there is no frame to snap. */}
              {MODAL_SHELL ? <View style={styles.divider} /> : null}
              {MODAL_SHELL ? (
                <Pressable
                  onPress={() => setSnap((v) => !v)}
                  disabled={fit === 'contain'}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: snap, disabled: fit === 'contain' }}
                  accessibilityLabel="Snap to pockets"
                  testID="studio-snap"
                  style={({ pressed }) => [v2.snap, pressed && styles.pressed, fit === 'contain' && styles.disabled]}>
                  <Text style={v2.snapLabel}>Snap to pockets</Text>
                  <View style={[v2.track, snap && v2.trackOn]}>
                    <View style={[v2.knob, snap && v2.knobOn]} />
                  </View>
                </Pressable>
              ) : null}

              <View style={styles.grow} />

              {/* Undo is a keystroke everywhere, but a keystroke is not a control: it is invisible
                  to anyone who does not already expect it, and it does not exist at all on a
                  phone. The buttons are the feature; Ctrl-Z is the shortcut. */}
              <IconBtn label="↩" onPress={undo} disabled={past.length === 0} />
              <IconBtn label="↪" onPress={redo} disabled={future.length === 0} />
              <Ghost label="Reset" onPress={reset} />
            </View>
          ) : null}

          {/* Interaction hint — lives with the controls (left), not over the canvas. Round 6 (15):
              gone under the shell; the (?) guide holds the same words. */}
          {hasImage && !MODAL_SHELL ? (
            <Text style={[styles.hint, MODAL_SHELL && v2.text]}>
              Drag to pan · scroll or pinch to zoom (⌘/Ctrl for fine, Shift for coarse) · click a
              piece to select · hold (or ⌘/Ctrl-click) to select more · ⌘/Ctrl-Z undoes
              {snap ? ' · edges snap to the pockets' : ''}
            </Text>
          ) : null}
          </View>

          {/* RIGHT: the art itself. Measured so the canvas sizes to this column, not the window. */}
          <View
            style={[styles.canvasCol, twoCol && styles.canvasColFlex]}
            onLayout={(e) => setMeasuredCanvasW(e.nativeEvent.layout.width)}>
          {/* Canvas — the hero. */}
          <View style={styles.canvasWrap}>
            {!hasImage ? (
              <View style={[styles.canvas, { width: canvasW, height: canvasH }, styles.empty]}>
                <Text style={styles.emptyTitle}>Bring in some art</Text>
                <Text style={styles.emptySub}>Upload a picture, or paste a URL to begin.</Text>
                {Platform.OS === 'web' ? (
                  <Text style={[styles.emptyDrag, MODAL_SHELL && v2.text]}>…or drag an image straight onto this window.</Text>
                ) : null}
              </View>
            ) : (
              <GestureDetector gesture={gesture}>
                <View ref={canvasRef} style={[styles.canvas, { width: canvasW, height: canvasH }]}>
                  {failed ? (
                    <View style={[styles.empty, StyleSheet.absoluteFill]}>
                      <Text style={styles.emptySub}>image didn’t load</Text>
                    </View>
                  ) : sliced ? (
                    // Sliced preview — one clip box per piece, regardless of fit mode.
                    panels.map((p) => {
                      const sel = selected.has(p.id);
                      const b = box(p);
                      return (
                        <View key={p.id} style={[b, styles.pieceClip, sel && styles.pieceSelected]}>
                          <SourceImage
                            uri={imageUrl}
                            boxW={b.width}
                            boxH={b.height}
                            crop={panelCrop(p, rows, cols, win)}
                            rot={rot}
                            flipH={flipH}
                            flipV={flipV}
                            exact={Boolean(ratio)}
                            fallbackFit="cover"
                            onError={() => setFailed(true)}
                          />
                        </View>
                      );
                    })
                  ) : (
                    // Whole preview — one image showing the current window.
                    <View style={[StyleSheet.absoluteFill, styles.pieceClip]}>
                      <SourceImage
                        uri={imageUrl}
                        boxW={canvasW}
                        boxH={canvasH}
                        crop={win}
                        rot={rot}
                        flipH={flipH}
                        flipV={flipV}
                        exact={Boolean(ratio)}
                        fallbackFit={fit === 'contain' ? 'contain' : 'cover'}
                        onError={() => setFailed(true)}
                      />
                    </View>
                  )}
                  {/* Alignment guides. They exist only while something IS aligned, so the canvas
                      stays quiet until the moment the click happens — which is what makes the
                      click read as a click rather than as the art having drifted. */}
                  {guides.x.map((gx) => (
                    <View
                      key={`gx${gx}`}
                      testID="slice-guide"
                      pointerEvents="none"
                      style={[styles.guideV, { left: gx - 0.5 }]}
                    />
                  ))}
                  {guides.y.map((gy) => (
                    <View
                      key={`gy${gy}`}
                      testID="slice-guide"
                      pointerEvents="none"
                      style={[styles.guideH, { top: gy - 0.5 }]}
                    />
                  ))}
                  {/* The fold crease — makes the "fold + slide into both pockets" move visible. */}
                  {foldHint ? (
                    <View
                      testID="slice-fold"
                      pointerEvents="none"
                      style={[styles.foldLine, { left: foldHint.left - 1, top: foldHint.top, height: foldHint.height }]}
                    />
                  ) : null}
                </View>
              </GestureDetector>
            )}

            {/* Contextual craft actions — only when there's a selection to act on. */}
            {hasImage && selCount > 0 ? (
              <View style={[styles.selBar, mergeLegal && styles.selBarLegal]}>
                {mergeFold ? (
                  <Text style={styles.selText}>
                    A sideways pair. Fold down the middle to join it into one 1×2 piece.
                  </Text>
                ) : mergeLegal && mergeShape ? (
                  <Text style={styles.selText}>
                    Join these into one {mergeShape.rs}×{mergeShape.cs} piece. Printing cuts it to what a real pocket takes, and says so.
                  </Text>
                ) : selCount >= 2 ? (
                  <Text style={styles.selWarn}>
                    Merging needs pieces that make one clean rectangle.
                  </Text>
                ) : (
                  <Text style={styles.selText}>1 piece selected.</Text>
                )}
                {mergeLegal ? <Btn label={mergeFold ? '⤶ Fold & merge' : 'Merge'} onPress={merge} kind="primary" /> : null}
                {canSplit ? <Btn label="Split apart" onPress={split} /> : null}
                <Btn label="Remove" onPress={removePanels} />
                <Ghost label="Clear" onPress={() => setSelected(new Set())} />
              </View>
            ) : null}
          </View>
          </View>
         </View>
        </ScrollView>

        {dropActive ? (
          <View pointerEvents="none" style={styles.dropOverlay}>
            <Text style={styles.dropOverlayText}>Drop image to load</Text>
          </View>
        ) : null}

        {guideOpen && MODAL_SHELL ? (
          <ModalShell title="Controls & shortcuts" onClose={() => setGuideOpen(false)} width={520} testID="studio-guide-v2">
            {/* Round 6 (16): VIEW / PIECES / FINISH; on a phone, button names only. */}
            {GUIDE_SECTIONS.map((sec) => (
              <Section key={sec.title} title={sec.title}>
                {sec.rows.map((g) => {
                  const keys = Platform.OS === 'web' ? g.web : g.native;
                  if (!keys) return null;
                  const stack = width < GUIDE_STACK_W;
                  return (
                    <View key={g.web} style={stack ? v2.guideRowStack : v2.guideRow}>
                      <Text style={[v2.guideKeys, stack && v2.guideKeysStack]}>{keys}</Text>
                      <Text style={v2.guideAction}>{g.action}</Text>
                    </View>
                  );
                })}
              </Section>
            ))}
          </ModalShell>
        ) : guideOpen ? (
          <Modal visible transparent animationType="fade" onRequestClose={() => setGuideOpen(false)}>
            <View style={sheet.dialogBackdrop}>
              <Pressable style={StyleSheet.absoluteFill} onPress={() => setGuideOpen(false)} />
              <ThemedView type="backgroundElement" style={[sheet.dialogCard, styles.sourcesCard]}>
                <View style={styles.cardPickHeader}>
                  <ThemedText type="subtitle">Controls &amp; shortcuts</ThemedText>
                  <Pressable onPress={() => setGuideOpen(false)} hitSlop={10}>
                    <Text style={[styles.headerAction, styles.primary]}>Close</Text>
                  </Pressable>
                </View>
                <ScrollView contentContainerStyle={styles.guideList}>
                  {GUIDE.map((g) => (
                    <View key={g.keys} style={styles.guideRow}>
                      <Text style={styles.guideKeys}>{g.keys}</Text>
                      <Text style={styles.guideAction}>{g.action}</Text>
                    </View>
                  ))}
                  {Platform.OS !== 'web' ? (
                    <Text style={styles.guideNote}>
                      Keyboard / Shift / Ctrl shortcuts are web-only. Use the buttons on touch.
                    </Text>
                  ) : null}
                </ScrollView>
              </ThemedView>
            </View>
          </Modal>
        ) : null}

    </>
  );

  // Embedded: live inside the picker's Artwork tab (a plain flex box), so the sheet's tab bar
  // stays visible above it. Standalone: the full-screen framing modal (e.g. the tray's "New").
  if (embedded) return <View style={styles.flex}>{body}</View>;
  return (
    <Modal visible animationType="slide" onRequestClose={requestClose}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        {body}
      </SafeAreaView>
    </Modal>
  );
});

/** A filled/neutral action button — source actions and the primary "Fold & merge". */
function Btn({
  label,
  onPress,
  kind = 'default',
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  kind?: 'default' | 'primary';
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.btn,
        MODAL_SHELL && v2.tap,
        kind === 'primary' && styles.btnPrimary,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}>
      <Text style={[styles.btnText, kind === 'primary' && styles.btnPrimaryText]}>{label}</Text>
    </Pressable>
  );
}

/** A source choice: what it is, in two lines, big enough to be the first thing pressed. */
function Tile({ title, sub, onPress, primary = false, testID }: { title: string; sub: string; onPress: () => void; primary?: boolean; testID?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      testID={testID}
      style={({ pressed }) => [styles.tile, primary && styles.tilePrimary, pressed && styles.pressed]}>
      <Text style={[styles.tileTitle, primary && styles.tileTitlePrimary]}>{title}</Text>
      <Text style={[styles.tileSub, MODAL_SHELL && v2.text, primary && styles.tileSubPrimary]}>{sub}</Text>
    </Pressable>
  );
}

/** A quiet text-only action (Reset / Save / Clear). */
function Ghost({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.ghostBtn, MODAL_SHELL && v2.tap, pressed && styles.pressed]}>
      <Text style={styles.ghostText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stockWrap: { marginTop: 8 },
  /** Its own band, tinted and ruled, so it cannot be read as another button in the source row. */
  stockBand: {
    marginTop: 12,
    borderRadius: Radius.control,
    borderWidth: 1,
    borderColor: Palette.accent,
    backgroundColor: Palette.accentSoft,
    overflow: 'hidden',
  },
  stockHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  stockGlyph: { fontSize: 20, color: Palette.accent, lineHeight: 24 },
  stockHeadText: { flex: 1, minWidth: 0, gap: 1 },
  stockTitle: { fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.ink },
  stockSub: { fontSize: FontSize.sm, lineHeight: 16, color: Palette.ink2 },
  stockChevron: { fontSize: FontSize.md, color: Palette.accent },
  flex: { flex: 1, backgroundColor: Palette.surface },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // A gap and a wrap, because on a phone this row does not fit: Close, the title, help and Save
    // ran into each other and rendered as "CloseSlice studio". space-between alone gives no
    // minimum separation once the content is wider than the row — it just stops spreading.
    flexWrap: 'wrap',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Palette.hairline,
  },
  headerAction: { fontSize: FontSize.md, fontWeight: Weight.semibold, color: Palette.ink2 },
  headerTitle: { marginRight: 4 },
  // flexShrink so the actions give way before they overlap; the title inside truncates rather
  // than pushing Save off the edge.
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1, minWidth: 0 },
  capNote: { paddingHorizontal: 16, paddingTop: 12 },
  primary: { color: Palette.accent },
  disabled: { opacity: 0.4 },
  helpBtn: {
    width: 28,
    height: 28,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.controlBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  helpBtnText: { fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.muted, lineHeight: 18 },
  placeBtn: {
    paddingVertical: 8,
    paddingHorizontal: 18,
    borderRadius: Radius.pill,
    backgroundColor: Palette.accent,
  },
  placeBtnText: { fontSize: FontSize.body, fontWeight: Weight.bold, color: Palette.accentText },

  scroll: { padding: 16, gap: 12 },
  pressed: { opacity: 0.65 },

  // Two-column workspace (controls left, canvas right). Stacks to one column below TWO_COL_MIN.
  columns: { gap: 12 },
  columnsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: COL_GAP },
  /** One column: the canvas on top, the controls under it. See the note at the call site. */
  columnsStacked: { flexDirection: 'column-reverse' },
  controlsCol: { gap: 12 },
  controlsColFixed: { width: CONTROLS_W, flexShrink: 0 },
  // Embedded studio actions (title + help + Save), a hairline divider grouping them above controls.
  studioActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: Palette.hairline,
  },
  canvasCol: {},
  canvasColFlex: { flex: 1, minWidth: 0 },

  // Source row
  sourceBar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  sourceTiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  tile: { flexGrow: 1, flexBasis: 110, paddingVertical: 10, paddingHorizontal: 12, borderRadius: Radius.control, backgroundColor: Palette.panel, gap: 2 },
  tilePrimary: { backgroundColor: Palette.accent },
  tileTitle: { fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.ink },
  tileTitlePrimary: { color: Palette.accentText },
  tileSub: { fontSize: FontSize.xs, lineHeight: 15, color: Palette.ink3 },
  tileSubPrimary: { color: Palette.accentText, opacity: 0.85 },
  tileUpload: { flexGrow: 1, flexBasis: 110, gap: 2, justifyContent: 'center' },
  tileSubOut: { fontSize: FontSize.xs, lineHeight: 15, color: Palette.ink3, paddingHorizontal: 2 },
  cutLink: { paddingVertical: 4 },
  cutLinkText: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.accent },
  actionPair: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  trayBtn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: Radius.control, backgroundColor: Palette.panel },
  trayBtnText: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.ink2 },
  creditBar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  creditInput: { flexBasis: 200 },
  attribHint: { marginTop: 8, fontSize: FontSize.sm, lineHeight: 17, color: Palette.muted2 },
  importRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  importError: { marginTop: 8, fontSize: FontSize.sm, lineHeight: 17, color: Palette.danger },
  privateNote: { marginTop: 8, fontSize: FontSize.sm, lineHeight: 17, color: Palette.ink3, fontWeight: Weight.semibold },
  urlWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 220 },
  input: {
    flex: 1,
    minWidth: 140,
    borderWidth: 1,
    borderColor: Palette.controlBorder,
    borderRadius: Radius.control,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: FontSize.body,
    color: Palette.ink,
    backgroundColor: Palette.surface,
  },

  // Action buttons
  btn: { paddingVertical: 9, paddingHorizontal: 14, borderRadius: Radius.control, backgroundColor: Palette.panel },
  btnPrimary: { backgroundColor: Palette.accent },
  btnText: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink2 },
  btnPrimaryText: { color: Palette.accentText },

  // Consolidated control tray (was five stacked toolbars)
  controlBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    padding: 10,
    borderRadius: Radius.panel,
    backgroundColor: Palette.panelAlt,
  },
  group: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  divider: { width: 1, height: 24, backgroundColor: Palette.hairlineStrong, marginHorizontal: 2 },
  grow: { flexGrow: 1 },

  // Segmented control
  segGroup: { flexDirection: 'row', alignItems: 'center', backgroundColor: Palette.panel, borderRadius: Radius.pill, padding: 2 },

  rotDeg: { fontSize: FontSize.sm, color: Palette.muted, marginHorizontal: 2 },

  // Quiet text actions
  ghostBtn: { paddingVertical: 6, paddingHorizontal: 8 },
  ghostText: { fontSize: FontSize.label, color: Palette.muted, fontWeight: Weight.semibold },

  // Canvas (the hero)
  canvasWrap: { alignItems: 'center', gap: 10, marginTop: 4 },
  canvas: {
    backgroundColor: Palette.chrome,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 5,
  },
  empty: { alignItems: 'center', justifyContent: 'center', backgroundColor: Palette.chrome, borderRadius: Radius.lg, gap: 6, padding: 24 },
  emptyTitle: { color: Palette.white, fontSize: FontSize.lg, fontWeight: Weight.semibold },
  emptySub: { color: Palette.onDarkMuted, fontSize: FontSize.label, textAlign: 'center' },
  emptyDrag: { color: Palette.onDarkMuted2, fontSize: FontSize.sm, marginTop: 4, textAlign: 'center' },
  pieceClip: { overflow: 'hidden', borderRadius: Radius.thumb, backgroundColor: Palette.chromeDeepest },
  pieceSelected: { borderWidth: 2, borderColor: Palette.accent },
  /** A hair of accent, full bleed across the canvas, above the art and below the fold crease.
   *  Thin on purpose: a guide that shouts is a guide you start framing AROUND. */
  guideV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: Palette.accent,
    opacity: 0.85,
    zIndex: 4,
  },
  guideH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: Palette.accent,
    opacity: 0.85,
    zIndex: 4,
  },
  foldLine: {
    position: 'absolute',
    width: 0,
    borderLeftWidth: 2,
    borderColor: Palette.white,
    borderStyle: 'dashed',
    zIndex: 5,
  },
  hint: { fontSize: FontSize.base, color: Palette.muted2, lineHeight: 17 },
  /** The folded-away source block's way back. Quiet: it is a door, not a control. */
  sourceReopen: { paddingVertical: 6 },
  sourceReopenText: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.muted2 },
  /**
   * The cut picker: a label above a wrapping row of shapes.
   *
   * `width: '100%'` is what makes the wrap actually happen. The control bar is itself a wrapping
   * row, so without it this group is just another item that grows to fit its content — and the
   * chips run off the side of the panel instead of moving to a second line. Taking the full width
   * gives it its own line, and the wrap inside then has somewhere to go.
   */
  shapeGroup: { width: '100%', gap: 4 },
  shapeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  groupLabel: {
    fontSize: FontSize.sm,
    fontWeight: Weight.semibold,
    color: Palette.muted2,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },

  // Contextual selection / merge action bar
  selBar: {
    width: '100%',
    maxWidth: 680,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    padding: 12,
    borderRadius: Radius.panel,
    backgroundColor: Palette.panelAlt,
  },
  selBarLegal: { backgroundColor: Palette.selectionSoft, borderWidth: 1, borderColor: Palette.accent },
  selText: { fontSize: FontSize.body, color: Palette.ink3, flexShrink: 1 },
  selWarn: { fontSize: FontSize.body, color: Palette.ink4, flexShrink: 1, lineHeight: 19 },

  // Controls & shortcuts overlay (was a permanent right column)
  guideList: { gap: 10, paddingBottom: 12 },
  guideRow: { marginBottom: 4 },
  guideKeys: { fontSize: FontSize.base, fontWeight: Weight.bold, color: Palette.accent },
  guideAction: { fontSize: FontSize.base, color: Palette.ink4 },
  guideNote: { fontSize: FontSize.sm, color: Palette.muted3, marginTop: 6, lineHeight: 16 },

  cardPickHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  sourcesCard: { width: '100%', maxWidth: 520, maxHeight: '80%' },
  dragHint: { fontSize: FontSize.sm, color: Palette.muted3, lineHeight: 16 },
  dropOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.scrim40,
    borderWidth: 3,
    borderColor: Palette.accent,
    borderStyle: 'dashed',
  },
  dropOverlayText: { color: Palette.white, fontSize: FontSize.h2, fontWeight: Weight.bold },
});

/** MIC-086 ('dev'): the house rules on the studio's own controls (44 pt taps, 13 pt text). */
const v2 = StyleSheet.create({
  tap: { minHeight: 44, justifyContent: 'center' },
  helpBtn: { width: 44, height: 44 },
  text: { fontSize: FontSize.label, lineHeight: 18 },
  guideRow: { flexDirection: 'row', gap: 12, alignItems: 'baseline' },
  guideRowStack: { gap: 2 },
  guideKeys: { width: 150, fontSize: FontSize.body, lineHeight: 20, fontWeight: Weight.bold, color: Palette.ink },
  guideKeysStack: { width: 'auto' },
  guideAction: { flexGrow: 1, flexShrink: 1, fontSize: FontSize.body, lineHeight: 20, color: Palette.ink2 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  closeGlyph: { fontSize: 26, lineHeight: 28, color: Palette.ink2 },
  snap: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  snapLabel: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.ink2 },
  track: { width: 44, height: 26, borderRadius: 13, backgroundColor: Palette.hairlineStrong, justifyContent: 'center' },
  trackOn: { backgroundColor: Palette.accent },
  knob: { width: 20, height: 20, borderRadius: 10, marginLeft: 3, backgroundColor: Palette.white },
  knobOn: { marginLeft: 21 },
});
