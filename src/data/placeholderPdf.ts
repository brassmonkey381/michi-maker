/**
 * Fill-sheet PDF export — print a binder's pages as cut-ready sheets: gray/green placeholder
 * cards for card pockets, REAL ART pieces for artwork pockets (rights cleared), and solid
 * color tiles for tonal inserts. Every piece is REAL CARD SIZE (2.5" × 3.5" — it must slide
 * into a pocket, so pieces are cut to card size, not the 2.75" × 3.75" pocket opening).
 *
 * Art fidelity (the v2 engine, verified against real binders):
 *  - GAP COMPENSATION: an art region spanning pockets maps onto the assembled physical extent
 *    (pockets + 1/8" webbing between them); each printed piece samples only its pocket's
 *    window, so the mounted picture reads continuous across the dividers.
 *  - GROUP MERGING: adjacent same-image artwork slots (Slice Studio slices, merged 1×2 pairs,
 *    legacy spans) join into one physical region when their cells form a rectangle and their
 *    crops tile it — so gap compensation spans the whole picture, not just single slots.
 *  - TRANSFORMS: quarter-turn rotation + mirror flips reproduce the app's rendering exactly
 *    (crop windows live in TRANSFORMED image space; flips apply before rotation) via a PDF
 *    transformation matrix.
 *
 * Layout: US Letter, portrait, three rows of card height. Singles (placeholders, inserts,
 * 1-pocket art) pack 3 × 3 EDGE TO EDGE so neighboring pieces share ONE dashed cut line
 * (fewest cuts, no waste strips). Folded 2-wide art pieces share the same sheets: a fold row
 * is one fold at true assembled width beside one single, and a sheet holding any fold uses a
 * column grid with the fold strip (0.125") between its first two columns so every vertical
 * cut line still runs straight through singles rows and fold rows alike. Art carries no ink and
 * stops a hair short of every cut line (ART_INSET), so a cut that wanders lands on white, not
 * on the neighbor. Pieces are labelled in the side margins (rotated, beside their row, bold black
 * so a home printer cannot soften them); a fold piece has no fold mark on the sheet, only its
 * label and the instructions. Margin rulers
 * (cumulative inches at every cut) on the placeholder sheets, and a separate INSTRUCTIONS file
 * (one page per print file, with a 1-inch calibration
 * square — home printers love "fit to page", which would shrink the pieces.
 *
 * PRINT SPACE OPTIMIZER (2026-09-06): art used to print spaced, six singles and two folds to a
 * sheet, so the labels had room. Matte cardstock is the expensive part of this, and a long-blade
 * cutter prefers shared lines anyway, so art now packs like the placeholders do: nine singles
 * to a sheet, or three fold rows (a fold and a single each) with singles rows filling what is
 * left, everything sharing cut lines. `FillCounts.artSheetsSpaced` keeps the old count so the app can say
 * what the tighter layout saved.
 *
 * MATS (owner, 2026-10-26: "print the binder page exactly how it's displayed ... cut out the art
 * window and slide the pokemon card behind the matte cardstock"). A page shown in the art view
 * (binder_pages.art_view, data/artView.ts) can print its cards as MATS: a card-sized piece of
 * cardstock, black or white, with the card's ART WINDOW left unprinted and outlined to cut out,
 * and the name, type and stage, set, number, illustrator and year under it, as the stock card on
 * screen lays them. The real card slides in behind the mat, both into the one pocket; they are the
 * same size and sit flush, so the hole lands on the picture with no aligning. The hole is cut at the
 * card's OWN window (ART_WINDOW, one rectangle for every era), not where the screen's stock card
 * re-lays it. No card art touches the paper: a mat carries the facts the placeholder already
 * prints, and a hole. Mats are their OWN file, "Mats (cardstock)", packed nine a sheet (owner,
 * 2026-10-26: they are placeholders, but valuable ones, printed on paper the plain placeholders
 * are not), and the paper advice on their cover depends on the colour. A full-art card
 * has no window to cut, so on a window page it gets no mat; a connected page of full-art cards
 * gets mats cut inside the border instead (artView.ts connectedCut).
 *
 * All geometry is in PDF points (72 pt = 1 inch), so the physical sizes are exact.
 */
import {
  clip,
  closePath,
  concatTransformationMatrix,
  endPath,
  lineTo,
  moveTo,
  PDFDocument,
  PDFFont,
  PDFImage,
  PDFPage,
  popGraphicsState,
  pushGraphicsState,
  degrees,
  rgb,
  StandardFonts,
} from 'pdf-lib';

// Relative, not '@/': this module is exercised by node --test (fillSheetPacking.test.ts).
import { matFieldOfRow, matName, matShows, resolveMatStyle, showsOnceFacts, type MatPalette, type MatStyle } from './matStyle.ts';
import { printFace, printPalettes, matSlice, type MatSpot } from './matPrint.ts';
import { cardFrame, connectedCut, nameFit, resolveArtView, sharedLabels, stockCardText, type FrameTable, type Rect } from './artView.ts';
import { printsAsPicture } from './artworkLibrary.ts';
import { insideEdgePairStarts, pageSide } from './binderPhysics.ts';
import { cutPieces } from './printFit.ts';
import type { DemoBinder, DemoSlot, ImageTransform } from '@/data/binderTypes';
import type { ArtLoader, LoadedArt } from '@/data/fillSheetArt';

// ---- physical geometry (points; 72 pt = 1 in) ------------------------------
const PT = 72;
const SHEET_W = 8.5 * PT; // US Letter
const SHEET_H = 11 * PT;
const CARD_W = 2.5 * PT; // real card size, fits a pocket sleeved or bare
const CARD_H = 3.5 * PT;
/** Physical webbing between pockets on a side-load page (Ultra Pro / Vault X ballpark). */
const POCKET_GAP = 0.125 * PT;
const COLS = 3;
const ROWS = 3;
/**
 * Sheets pack pieces EDGE TO EDGE: neighboring pieces share one cut line, so a single straight
 * cut frees two edges at once — no waste strips between columns.
 */
const GRID_W = COLS * CARD_W; // 540 pt (7.5")
const GRID_H = ROWS * CARD_H; // 756 pt (10.5")
/** Fold pieces: 2 cards + the fold strip, art continuous across the fold. */
const FOLD_W = 2 * CARD_W + POCKET_GAP; // 369 pt (5.125")
/**
 * A sheet that carries a fold uses the MIXED column grid: column edges at 0, one card, one card
 * plus the fold strip, the fold width, and the fold width plus a card (7.625" in all). A fold
 * row is [fold][single]; a singles row is [single][strip][single][single]. Every row shares the
 * same vertical edges, so each cut line runs straight down the whole sheet; the only cost is a
 * 0.125" waste sliver between the first two singles of a singles row on a mixed sheet, which is
 * the fold strip's footprint. A sheet with no folds keeps the plain 3 × 3 grid.
 */
const MIXED_GRID_W = FOLD_W + CARD_W; // 549 pt (7.625")
const MIXED_COL_X = [0, CARD_W + POCKET_GAP, FOLD_W] as const;
const TIGHT_COL_X = [0, CARD_W, 2 * CARD_W] as const;
/**
 * The art stops this far short of every cut line, so the white channel either side of a shared
 * line is where a wandering blade lands rather than on the neighbor's picture. Half a millimetre:
 * invisible in a pocket, decisive under a straightedge.
 */
const ART_INSET = 1.5;
/** The spaced layout's capacities, kept only to report what the tight one saves. */
const SPACED_SINGLES_PER_SHEET = 6;
const SPACED_FOLDS_PER_SHEET = 2;
/**
 * What one sheet of matte cardstock costs to PRINT IN COLOUR, roughly, for the saving the app
 * shows. Owner's figure, 2026-09-11.
 *
 * It was 0.3, which was the price of the blank sheet rather than of a printed one, and it made the
 * optimizer look like it saved pennies. What the saving is actually worth is a colour print on
 * cardstock at a copy shop, and at that rate the same two sheets saved are worth six times as much.
 * Anyone updating this should change the RATE only: the copy beside it formats from this number.
 */
export const CARDSTOCK_SHEET_USD = 1.8;

/**
 * Sheet layout, in two modes:
 *
 *  - CUT MARGINS (default): pieces are spaced 0.25" apart with the dashed outline drawn just
 *    OUTSIDE each piece, so guides never touch the artwork and every cut has margin for error
 *    (cut anywhere in the gap, then trim to the line). Placement labels print BELOW each piece
 *    in the gap — nothing is ever stamped on the art. Costs sheets: 6 singles per sheet vs 9.
 *
 *  - TIGHT: the classic edge-to-edge grid — neighboring pieces share one cut line (fewest
 *    cuts, least paper). No room between pieces, so labels overlay a corner of each piece.
 */
interface SheetLayout {
  /** Piece spacing (0 = tight/shared cuts). */
  gap: number;
  /** How far the dashed outline sits OUTSIDE the true piece edge (0 = on the edge). */
  outset: number;
  rows: number;
  marginX: number;
  marginY: number;
  foldRows: number;
  foldMarginX: number;
  foldMarginY: number;
}

function makeLayout(cutMargins: boolean): SheetLayout {
  if (!cutMargins) {
    return {
      gap: 0,
      outset: 0,
      rows: ROWS,
      marginX: (SHEET_W - GRID_W) / 2, // 36 pt (0.5")
      marginY: (SHEET_H - GRID_H) / 2, // 18 pt (0.25")
      foldRows: 3,
      foldMarginX: (SHEET_W - FOLD_W) / 2,
      foldMarginY: (SHEET_H - 3 * CARD_H) / 2,
    };
  }
  const gap = 0.25 * PT;
  const rows = 2; // 3 rows + gaps don't fit US Letter
  return {
    gap,
    outset: 2,
    rows,
    marginX: (SHEET_W - (COLS * CARD_W + (COLS - 1) * gap)) / 2, // 18 pt (0.25")
    marginY: (SHEET_H - (rows * CARD_H + (rows - 1) * gap)) / 2,
    foldRows: 2,
    foldMarginX: (SHEET_W - FOLD_W) / 2,
    foldMarginY: (SHEET_H - (2 * CARD_H + gap)) / 2,
  };
}

const colX = (L: SheetLayout, c: number) => L.marginX + c * (CARD_W + L.gap);
const rowY = (L: SheetLayout, r: number) => SHEET_H - L.marginY - (r + 1) * CARD_H - r * L.gap;

// ---- colors (ink-friendly grays; soft green for owned cards) ---------------
const FILL = rgb(0.93, 0.93, 0.93);
const BAND = rgb(0.82, 0.82, 0.82);
const FILL_OWNED = rgb(0.87, 0.94, 0.87);
const BAND_OWNED = rgb(0.71, 0.85, 0.71);
const OWNED_INK = rgb(0.16, 0.42, 0.2);
const INK = rgb(0.12, 0.12, 0.12);
const MUTED = rgb(0.42, 0.42, 0.42);
const GUIDE = rgb(0.7, 0.7, 0.7);
const WHITE = rgb(1, 1, 1);
/** The black mat and its inks: the stock card's own colours (ArtViewCard.tsx), near-black, cream, warm gray. */
const MAT_BLACK = rgb(0.067, 0.067, 0.078);
const MAT_INK = rgb(0.95, 0.94, 0.9);
const MAT_MUTED = rgb(0.64, 0.62, 0.56);
const MAT_RULE = rgb(0.2, 0.2, 0.24);
const MAT_DEX = rgb(0.105, 0.105, 0.125);
const MAT_DEX_LIGHT = rgb(0.9, 0.9, 0.9);

// ---- tiles ------------------------------------------------------------------

export interface CardTile {
  kind: 'card';
  page: number; // 1-indexed binder page
  row: number; // 1-indexed pocket coordinates
  col: number;
  span: string; // '2×2' for jumbos, '' for normal
  name: string;
  setName: string;
  number: string;
  owned: boolean;
}

/** One physical picture: same image + transform, cells forming a rectangle, crops tiling it. */
interface ArtGroup {
  imageUrl: string;
  transform?: ImageTransform;
  fit: 'cover' | 'contain';
  row: number; // 0-indexed top-left cell (page coords)
  col: number;
  R: number; // cells tall / wide
  C: number;
  crop: { x: number; y: number; w: number; h: number };
}

export interface ArtTile {
  kind: 'art';
  page: number;
  row: number;
  col: number; // 1-indexed leftmost pocket of the piece
  group: ArtGroup;
  i: number; // this piece's top-left cell within the group
  j: number;
  /** Pockets wide: 2 = a folded piece printed at true assembled width (art crosses the fold). */
  w: 1 | 2;
}

export interface InsertTile {
  kind: 'insert';
  page: number;
  row: number;
  col: number;
  color: string;
}

/**
 * The colour of a mat: 'look' draws it as the screen does (MIC-114: paper, picture, scrim, ink, face,
 * lines). 'black' and 'white' are the plain mats of 2026-10-26, kept for files built with them.
 */
export type MatColor = 'black' | 'white' | 'look';

/** A look mat's colours and backdrop, made per page before drawing (lib/matPrintArt). */
export interface MatPrint {
  palette: MatPalette;
  backdrop: LoadedArt | null;
  /** The words are drawn in the backdrop, in the browser's own fonts (owner, 2026-12-28): the PDF adds only the hole. */
  textDrawn?: boolean;
}
/** Makes one page's mats (lib/matPrintArt printMatsForPage); handed in so this module stays pure. */
export type MatArtMaker = (
  style: MatStyle | undefined,
  mats: { spot: MatSpot; cut: Rect; cardId?: string; text?: { name: string; hp: string; rarity: string; rows: { label: string; value: string }[]; dex: string } }[],
  preview: boolean,
) => Promise<MatPrint[]>;

/** A mat (see the header): a card-sized frame with the art window to cut out and the card's facts under it. */
export interface MatTile {
  kind: 'mat';
  page: number;
  row: number;
  col: number;
  name: string;
  /** "160 HP" and the rarity, right side of the name line, HP over rarity; '' when unknown. */
  hp: string;
  rarity: string;
  rows: { label: string; value: string }[];
  /** The dex number for the faint watermark in the corner, '' when unknown. */
  dex: string;
  /** The hole, in card fractions: the card's own frame, or the sheet's cut on a connected page (artView.ts). */
  cut: Rect;
  color: MatColor;
  /** A look mat: the page's mat style, where the pocket sits on its page, and its card. */
  style?: MatStyle;
  spot?: MatSpot;
  cardId?: string;
  /** The facts every card on its page shares, shown once (MIC-108 onceFacts): off this mat, into the sheet's footer. */
  pageLine?: string;
}

export type FillTile = CardTile | ArtTile | InsertTile | MatTile;

export interface FillCounts {
  cards: number;
  ownedCards: number;
  art: number;
  inserts: number;
  /** Mats for the art-view pages (cardstock, in the art file). */
  mats: number;
  /** The mats' colour, when there are any: the cover's paper advice depends on it. */
  matColor?: MatColor;
  /** Sheets in the MATS file, nine mats a sheet. */
  matSheets: number;
  total: number;
  /** Total print sheets across the print files, excluding their covers (placeholders + art + mats). */
  sheets: number;
  /** Sheets in the PLACEHOLDERS file — plain paper: card placeholders + inserts, 3 × 3 edge to edge. */
  placeholderSheets: number;
  /** Sheets in the ART file — matte cardstock: three rows a sheet, singles three across, a fold beside a single. */
  artSheets: number;
  /** What the ART file would have taken under the old spaced layout (6 singles / 2 folds a sheet): the saving. */
  artSheetsSpaced: number;
}

/** One file of a download, for the sheet's list and the toast: the name the zip uses, and its size. */
export interface FillFileDescription {
  section: PrintSection | 'instructions';
  /** The file's name in the zip, without the binder stem. */
  name: string;
  /** "12 sheets", "1 page". */
  size: string;
  /** The paper it wants, or '' for the instructions. */
  paper: string;
}

/**
 * The PDFs a download of this binder holds, in the order the zip lists them, from the counts alone
 * so the sheet can say "4 PDFs in one zip" before the first byte is built. Empty when there is
 * nothing to print. Mirrors `buildFillSheetPdfs`: a file per section that has pieces, then the
 * instructions whenever there is any file at all.
 */
export function describeFiles(counts: FillCounts): FillFileDescription[] {
  const sheets = (n: number) => `${n} sheet${n === 1 ? '' : 's'}`;
  const out: FillFileDescription[] = [];
  if (counts.cards + counts.inserts > 0) out.push({ section: 'placeholders', name: 'Placeholders', size: sheets(counts.placeholderSheets), paper: 'plain paper' });
  if (counts.art > 0) out.push({ section: 'art', name: 'Art', size: sheets(counts.artSheets), paper: 'matte cardstock' });
  if (counts.mats > 0) out.push({ section: 'mats', name: 'Mats', size: sheets(counts.matSheets), paper: counts.matColor === 'black' || counts.matColor === 'look' ? 'matte photo paper' : 'white cardstock' });
  if (out.length > 0) out.push({ section: 'instructions', name: 'Read me first', size: '1 page', paper: '' });
  return out;
}

/** "4 PDFs in one zip: placeholders, art, mats and a read-me" for a toast or a modal line. */
export function describeDownload(files: readonly FillFileDescription[]): string {
  if (files.length === 0) return 'Nothing to print';
  if (files.length === 1) return `1 PDF: ${files[0].name.toLowerCase()}`;
  const names = files.map((f) => (f.section === 'instructions' ? 'a read-me' : f.name.toLowerCase()));
  const last = names.pop();
  return `${files.length} PDFs in one zip: ${names.join(', ')} and ${last}`;
}

/** What the builder knows about a card: the placeholder's three lines, and what a mat says and needs. */
export interface CardMeta {
  name: string;
  setName: string;
  number: string;
  types?: string[];
  stage?: string;
  seriesId?: string;
  illustrator?: string;
  releaseDate?: string;
  hp?: number | null;
  rarity?: string;
  fullArt?: boolean;
  fullArtKind?: string;
  /** The frame class (artView.ts cardFrame), when the catalogue has one. */
  frame?: string;
}

/** Card metadata lookup the builder needs — satisfied by the kit catalog's `getCard`. */
export interface CardMetaSource {
  getCard(cardId: string): CardMeta | undefined;
}

/** A mat's words, as the stock card on screen says them (artView.ts stockCardText). */
function matText(m: CardMeta): Pick<MatTile, 'name' | 'hp' | 'rarity' | 'rows' | 'dex'> {
  return stockCardText({
    name: m.name,
    seriesId: m.seriesId ?? '',
    setName: m.setName,
    number: m.number,
    illustrator: m.illustrator ?? '',
    releaseDate: m.releaseDate ?? '',
    hp: m.hp ?? null,
    rarity: m.rarity ?? '',
  });
}
/**
 * The words as this page's mat shows them (MIC-108): the lines it picked, the name as it writes it.
 * Gallery (no lines) prints the name alone, as the screen draws it. A mat that says nothing keeps every line.
 */
function matTextFor(m: CardMeta, style: MatStyle | undefined): Pick<MatTile, 'name' | 'hp' | 'rarity' | 'rows' | 'dex'> {
  const all = matText(m);
  if (!style) return all;
  return {
    name: matName(style, all.name),
    hp: matShows(style, 'hp') ? all.hp : '',
    rarity: matShows(style, 'rarity') ? all.rarity : '',
    dex: matShows(style, 'dex') ? all.dex : '',
    rows: all.rows.filter((r) => {
      const f = matFieldOfRow(r.label);
      return !f || matShows(style, f);
    }),
  };
}
const fullArtOf = (m: CardMeta | undefined) => (m ? { fullArt: m.fullArt, fullArtKind: m.fullArtKind ?? '', frame: m.frame } : undefined);

const transformKey = (t?: ImageTransform) => (t ? `${t.rot}|${t.flipH ? 1 : 0}|${t.flipV ? 1 : 0}` : '0|0|0');

/**
 * Merge a page's artwork slots into physical groups (see ArtGroup). Slots that don't cleanly
 * tile a rectangle with the same image+transform fall back to per-slot groups. 'contain'
 * slots always stand alone (they letterbox the whole image inside their own footprint).
 */
function groupArt(slots: DemoSlot[]): GroupedArt[] {
  const byKey = new Map<string, DemoSlot[]>();
  for (const s of slots) {
    if (s.imageFit === 'contain') {
      byKey.set(`contain-${s.id}`, [s]);
      continue;
    }
    const key = `${s.imageUrl}#${transformKey(s.imageTransform)}`;
    const list = byKey.get(key) ?? [];
    list.push(s);
    byKey.set(key, list);
  }
  const groups: GroupedArt[] = [];
  for (const list of byKey.values()) {
    // Two placements of the SAME image on one page (e.g. a banner up top and a detail pocket
    // below) must not fuse — split the key-group into 4-adjacency connected components first,
    // then try to merge each component into one region.
    for (const component of connectedComponents(list)) {
      groups.push(...mergeComponent(component));
    }
  }
  return groups;
}

/** A sampling region plus the slots that formed it — slot boundaries define the PHYSICAL
 *  printed pieces (a merged 1×2 slot is one folded piece; separate slices stay separate). */
interface GroupedArt {
  group: ArtGroup;
  slots: DemoSlot[];
}

/**
 * The physical pieces one artwork slot prints as (slot-relative cells). The page may hold any
 * shape now (owner, 2026-09-17), so this is the one cut walk in `printFit`: a single, or a fold on
 * an inside-edge pair, is one piece; everything else is cut into folds at the pairs and singles
 * elsewhere. The print sheet warns the owner about every piece that gets cut, from the same walk.
 */
const slotPieces = cutPieces;

/** Partition slots into connected components (slots touch when any of their cells are 4-adjacent). */
function connectedComponents(slots: DemoSlot[]): DemoSlot[][] {
  const cellOwner = new Map<string, number>();
  slots.forEach((s, idx) => {
    for (let i = 0; i < s.rowSpan; i += 1) {
      for (let j = 0; j < s.colSpan; j += 1) cellOwner.set(`${s.row + i},${s.col + j}`, idx);
    }
  });
  const parent = slots.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a: number, b: number) => { parent[find(a)] = find(b); };
  for (const [key, idx] of cellOwner) {
    const [r, c] = key.split(',').map(Number);
    for (const [nr, nc] of [[r + 1, c], [r, c + 1]] as const) {
      const other = cellOwner.get(`${nr},${nc}`);
      if (other !== undefined && other !== idx) union(idx, other);
    }
  }
  const byRoot = new Map<number, DemoSlot[]>();
  slots.forEach((s, i) => {
    const root = find(i);
    const list = byRoot.get(root) ?? [];
    list.push(s);
    byRoot.set(root, list);
  });
  return [...byRoot.values()];
}

/**
 * Merge one connected component into physical regions. Slots that came from ONE slicing
 * placement share a *virtual grid*: per-cell crop size (crop / span) and a common grid
 * origin (crop.x − col·cellW, crop.y − row·cellH). Cluster on that signature — it cleanly
 * separates two different placements of the same image even when they touch — then a
 * cluster whose cells form a filled rectangle merges into one region; anything else prints
 * per-slot (each piece still uses its own exact crop, just without cross-slot gap comp).
 */
function mergeComponent(list: DemoSlot[]): GroupedArt[] {
  const byGrid = new Map<string, DemoSlot[]>();
  for (const s of list) {
    const crop = s.imageCrop ?? { x: 0, y: 0, w: 1, h: 1 };
    const cw = crop.w / s.colSpan;
    const ch = crop.h / s.rowSpan;
    const gx = crop.x - s.col * cw;
    const gy = crop.y - s.row * ch;
    const key = [cw, ch, gx, gy].map((v) => v.toFixed(3)).join('|');
    const bucket = byGrid.get(key) ?? [];
    bucket.push(s);
    byGrid.set(key, bucket);
  }
  const groups: GroupedArt[] = [];
  for (const cluster of byGrid.values()) {
    const cells = new Set<string>();
    let minR = Infinity, maxR = -1, minC = Infinity, maxC = -1;
    let bx = 1, by = 1, bx2 = 0, by2 = 0;
    for (const s of cluster) {
      const crop = s.imageCrop ?? { x: 0, y: 0, w: 1, h: 1 };
      for (let i = 0; i < s.rowSpan; i += 1) {
        for (let j = 0; j < s.colSpan; j += 1) {
          cells.add(`${s.row + i},${s.col + j}`);
        }
      }
      minR = Math.min(minR, s.row); maxR = Math.max(maxR, s.row + s.rowSpan);
      minC = Math.min(minC, s.col); maxC = Math.max(maxC, s.col + s.colSpan);
      bx = Math.min(bx, crop.x); by = Math.min(by, crop.y);
      bx2 = Math.max(bx2, crop.x + crop.w); by2 = Math.max(by2, crop.y + crop.h);
    }
    const R = maxR - minR, C = maxC - minC;
    const base = cluster[0];
    if (cells.size === R * C) {
      groups.push({
        group: {
          imageUrl: base.imageUrl!,
          transform: base.imageTransform,
          fit: base.imageFit === 'contain' ? 'contain' : 'cover',
          row: minR, col: minC, R, C,
          crop: { x: bx, y: by, w: bx2 - bx, h: by2 - by },
        },
        slots: cluster,
      });
    } else {
      for (const s of cluster) {
        groups.push({
          group: {
            imageUrl: s.imageUrl!,
            transform: s.imageTransform,
            fit: s.imageFit === 'contain' ? 'contain' : 'cover',
            row: s.row, col: s.col, R: s.rowSpan, C: s.colSpan,
            crop: s.imageCrop ?? { x: 0, y: 0, w: 1, h: 1 },
          },
          slots: [s],
        });
      }
    }
  }
  return groups;
}

/**
 * Flatten a binder into printable tiles: one piece per pocket, pages in order, reading order
 * within a page. Card pockets get placeholders; artwork pockets get art pieces; inserts get
 * color tiles. `ownedIds` (card ids in the user's collection) tints those placeholders green.
 */
export function collectFillTiles(
  binder: DemoBinder,
  cards: CardMetaSource,
  ownedIds?: ReadonlySet<string>,
  /** Print the art-view pages' cards as mats of this colour (see the header). Off when absent. */
  mats?: MatColor,
  /** The frame table (lib/frames), so a mat's hole is the card's own frame. */
  frames?: FrameTable | null,
): { tiles: FillTile[]; counts: FillCounts; labels: PageLabel[] } {
  const tiles: FillTile[] = [];
  const labels: PageLabel[] = [];
  binder.pages.forEach((page, pageIndex) => {
    // MIC-125: this page's rectangle on the title-and-description sheet. The shared facts are
    // worked out as the screen does (pocket order, the look's own fields); nothing is saved.
    {
      const look = resolveMatStyle(page.mat, binder.pageStyle?.mat);
      const view = resolveArtView(page.artView, binder.pageStyle?.artView);
      let facts = '';
      if (showsOnceFacts(look) && view === 'window') {
        const rows = page.slots
          .filter((s) => s.type === 'card' && s.cardId)
          .sort((a, b) => a.row - b.row || a.col - b.col)
          .map((s) => cards.getCard(s.cardId!))
          .map((m) => (m ? matTextFor(m, look).rows : []));
        const shared = rows.length ? sharedLabels(rows) : new Set<string>();
        facts = shared.size ? rows[0].filter((r) => shared.has(r.label)).map((r) => r.value).join(' \u00b7 ') : '';
      }
      const label: PageLabel = { page: pageIndex + 1, title: page.title?.trim() ?? '', description: page.description?.trim() ?? '', facts };
      if (label.title || label.description || label.facts) labels.push(label);
    }
    const byCell = new Map<string, FillTile>();
    // Printed art PIECES follow slot boundaries: a merged 1×2 slot is ONE folded piece
    // (printed at true assembled width, art continuous across the fold); separate 1×1
    // slices stay separate pieces. Legacy oversized slots subdivide into folded pairs at
    // the page's inside-edge pockets + singles (side-load physics).
    const pairStarts = insideEdgePairStarts(page.cols, pageSide(pageIndex));
    // An artist's piece (origin 'artist', data/artists.ts) is preview only unless its artist
    // allows printing (attribution.printable): then it prints as any picture does. Otherwise it
    // takes the placeholder path below instead, named for the artist.
    for (const { group, slots } of groupArt(page.slots.filter((s) => s.type === 'artwork' && s.imageUrl && printsAsPicture(s.attribution)))) {
      for (const slot of slots) {
        for (const piece of slotPieces(slot, pairStarts)) {
          byCell.set(`${slot.row + piece.i},${slot.col + piece.j}`, {
            kind: 'art',
            page: pageIndex + 1,
            row: slot.row + piece.i + 1,
            col: slot.col + piece.j + 1,
            group,
            i: slot.row + piece.i - group.row,
            j: slot.col + piece.j - group.col,
            w: piece.w,
          });
        }
      }
    }
    for (const slot of page.slots) {
      if (slot.type === 'card' && slot.cardId) {
        const card = cards.getCard(slot.cardId);
        byCell.set(`${slot.row},${slot.col}`, {
          kind: 'card', page: pageIndex + 1, row: slot.row + 1, col: slot.col + 1,
          span: slot.rowSpan > 1 || slot.colSpan > 1 ? `${slot.colSpan}×${slot.rowSpan}` : '',
          name: card?.name ?? 'Unknown card',
          setName: card?.setName ?? '',
          number: card?.number ?? '',
          owned: ownedIds?.has(slot.cardId) ?? false,
        });
      } else if (slot.type === 'artwork' && slot.imageUrl && !printsAsPicture(slot.attribution)) {
        // One placeholder per covered pocket, naming the artist (or the catalog card scan, which
        // never prints as a picture), so the page still cuts and assembles and the collector
        // knows whose piece goes there.
        for (let i = 0; i < slot.rowSpan; i += 1) {
          for (let j = 0; j < slot.colSpan; j += 1) {
            byCell.set(`${slot.row + i},${slot.col + j}`, {
              kind: 'card', page: pageIndex + 1, row: slot.row + i + 1, col: slot.col + j + 1,
              span: slot.rowSpan > 1 || slot.colSpan > 1 ? `${slot.colSpan}×${slot.rowSpan}` : '',
              name: slot.attribution?.origin === 'card' ? 'Card art' : slot.attribution?.artist ? `Art by ${slot.attribution.artist}` : 'Artist piece',
              setName: slot.attribution?.sourceName ?? '',
              number: 'preview only',
              owned: false,
            });
          }
        }
      } else if (slot.type === 'insert' && slot.insertColor) {
        // Spanning inserts print one card-size color piece per covered pocket.
        for (let i = 0; i < slot.rowSpan; i += 1) {
          for (let j = 0; j < slot.colSpan; j += 1) {
            byCell.set(`${slot.row + i},${slot.col + j}`, {
              kind: 'insert', page: pageIndex + 1, row: slot.row + i + 1, col: slot.col + j + 1,
              color: slot.insertColor,
            });
          }
        }
      }
    }
    for (let r = 0; r < page.rows; r += 1) {
      for (let c = 0; c < page.cols; c += 1) {
        const t = byCell.get(`${r},${c}`);
        if (t) tiles.push(t);
      }
    }
    // MATS for an art-view page, after its placeholders so the file keeps page order. One per
    // card-sized card pocket; a jumbo has no mat. On a window page a full-art card stays whole
    // (no window to cut); a connected page is cut as the sheet is (connectedCut).
    // The view is resolved pocket by pocket (artView.ts resolveArtView): the binder's choice, the
    // page's over it, the pocket's over that; a connected page is the sheet's shape and overrides.
    const pageView = mats ? resolveArtView(page.artView, binder.pageStyle?.artView) : undefined;
    const pockets = mats
      ? page.slots.filter((s) => s.type === 'card' && s.cardId && s.rowSpan === 1 && s.colSpan === 1 && (pageView === 'connected' || resolveArtView(s.artView, page.artView, binder.pageStyle?.artView)))
      : [];
    if (pockets.length) {
      const pageMat = resolveMatStyle(page.mat, binder.pageStyle?.mat);
      const metas = pockets.map((s) => cards.getCard(s.cardId!));
      const sheet = pageView === 'connected' ? connectedCut(metas.map(fullArtOf), frames).rect : null;
      // MIC-114: a look page that shows its shared facts once (the screen's line under the page)
      // prints each mat without them, as the screen's cards are; the line goes in the sheet's footer.
      const texts = metas.map((m) => (m ? matTextFor(m, pageMat) : undefined));
      const shared = mats === 'look' && showsOnceFacts(pageMat) && pageView === 'window' ? sharedLabels(texts.map((t) => t?.rows ?? [])) : new Set<string>();
      const pageLine = shared.size ? (texts[0]?.rows ?? []).filter((r) => shared.has(r.label)).map((r) => r.value).join(' \u00b7 ') : undefined;
      pockets.forEach((slot, i) => {
        const m = metas[i];
        const own = cardFrame(fullArtOf(m), frames);
        if (!sheet && own.kind === 'full') return;
        const cut: Rect = sheet ?? { x0: own.x0, y0: own.y0, x1: own.x1, y1: own.y1 };
        tiles.push({
          kind: 'mat', page: pageIndex + 1, row: slot.row + 1, col: slot.col + 1,
          ...(texts[i] ? { ...texts[i]!, rows: texts[i]!.rows.filter((r) => !shared.has(r.label)) } : { name: 'Unknown card', hp: '', rarity: '', rows: [], dex: '' }),
          cut, color: mats!,
          ...(mats === 'look' ? { style: pageMat, spot: { row: slot.row, col: slot.col, rows: page.rows, cols: page.cols }, cardId: slot.cardId, pageLine } : {}),
        });
      });
    }
  });
  const placeholderSheets = packSection(tiles, 'placeholders').sheetCount;
  const artSheets = packSection(tiles, 'art').sheetCount;
  const matSheets = packSection(tiles, 'mats').sheetCount;
  const artSingles = tiles.filter((t) => t.kind === 'art' && t.w === 1).length;
  const artFolds = tiles.filter((t) => t.kind === 'art' && t.w === 2).length;
  const artSheetsSpaced = Math.ceil(artSingles / SPACED_SINGLES_PER_SHEET) + Math.ceil(artFolds / SPACED_FOLDS_PER_SHEET);
  const counts: FillCounts = {
    cards: tiles.filter((t) => t.kind === 'card').length,
    ownedCards: tiles.filter((t) => t.kind === 'card' && t.owned).length,
    art: tiles.filter((t) => t.kind === 'art').length,
    inserts: tiles.filter((t) => t.kind === 'insert').length,
    mats: tiles.filter((t) => t.kind === 'mat').length,
    matColor: mats && tiles.some((t) => t.kind === 'mat') ? mats : undefined,
    total: tiles.length,
    placeholderSheets,
    artSheets,
    matSheets,
    artSheetsSpaced,
    sheets: placeholderSheets + artSheets + matSheets,
  };
  return { tiles, counts, labels };
}

/** MIC-125: one binder page's rectangle on the title-and-description sheet. */
export interface PageLabel {
  page: number;
  title: string;
  description: string;
  /** The facts every card on the page shares (shown once on its look), or ''. */
  facts: string;
}

/** A tile placed on the print layout: which sheet, and its bottom-left corner (points). */
interface PlacedTile {
  tile: FillTile;
  sheet: number;
  x: number;
  y: number;
  /** The sheet's column and row in its grid, for margin labels. */
  col: number;
  row: number;
  /** On a sheet that carries a fold, so uses the mixed column grid. */
  mixed?: boolean;
}

/** Where a sheet's grid starts: centred for its width. */
const gridLeft = (mixed: boolean) => (SHEET_W - (mixed ? MIXED_GRID_W : GRID_W)) / 2;

/**
 * Pack ONE section's tiles onto its own sheets, each section numbered from sheet 0 (the
 * sections become separate PDFs — plain paper, matte cardstock, mat cardstock).
 *
 *  - 'placeholders': card placeholders + inserts fill the 3 × 3 grid EDGE TO EDGE in reading
 *    order — no blanks, every interior edge is one shared cut. (Art and mat tiles are ignored here.)
 *  - 'art': rows first. Every fold takes a row with one single beside it; the singles left over
 *    fill rows of three. Rows stack three to a sheet, so a binder with folds no longer pays for
 *    separate fold sheets, and a sheet with any fold row switches to the mixed column grid.
 *  - 'mats': the mats, rows of three, three rows a sheet.
 */
function packSection(
  tiles: FillTile[],
  section: PrintSection,
): { placed: PlacedTile[]; sheetCount: number } {
  const L = makeLayout(false);
  if (section === 'placeholders') {
    const plain = tiles.filter((t) => t.kind !== 'art' && t.kind !== 'mat');
    const perPlain = COLS * L.rows;
    const placed: PlacedTile[] = plain.map((tile, n) => ({
      tile,
      sheet: Math.floor(n / perPlain),
      x: colX(L, n % COLS),
      y: rowY(L, Math.floor(n / COLS) % L.rows),
      col: n % COLS,
      row: Math.floor(n / COLS) % L.rows,
    }));
    return { placed, sheetCount: Math.ceil(plain.length / perPlain) };
  }
  const singles: (ArtTile | MatTile)[] = section === 'mats'
    ? tiles.filter((t): t is MatTile => t.kind === 'mat')
    : tiles.filter((t): t is ArtTile => t.kind === 'art' && t.w === 1);
  const folded = section === 'art' ? tiles.filter((t): t is ArtTile => t.kind === 'art' && t.w === 2) : [];
  const rows: { fold?: ArtTile; singles: (ArtTile | MatTile)[] }[] = [];
  for (const fold of folded) rows.push({ fold, singles: singles.splice(0, 1) });
  while (singles.length > 0) rows.push({ singles: singles.splice(0, COLS) });
  const sheetCount = Math.ceil(rows.length / L.rows);
  const placed: PlacedTile[] = [];
  rows.forEach((r, n) => {
    const sheet = Math.floor(n / L.rows);
    const row = n % L.rows;
    const mixed = rows.slice(sheet * L.rows, (sheet + 1) * L.rows).some((q) => q.fold);
    const left = gridLeft(mixed);
    const y = rowY(L, row);
    if (r.fold) {
      placed.push({ tile: r.fold, sheet, x: left, y, col: 0, row, mixed });
      if (r.singles[0]) placed.push({ tile: r.singles[0], sheet, x: left + FOLD_W, y, col: 2, row, mixed });
      return;
    }
    const xs = mixed ? MIXED_COL_X : TIGHT_COL_X;
    r.singles.forEach((tile, c) => placed.push({ tile, sheet, x: left + xs[c], y, col: c, row, mixed }));
  });
  return { placed, sheetCount };
}

// ---- text helpers -----------------------------------------------------------

/**
 * WinAnsi-safe text: the PDF standard fonts can't encode every glyph a card name might carry
 * (Nidoran's ♀/♂, stars). Swap the known offenders, then drop anything else outside Latin-1 +
 * the WinAnsi typographic extras — a placeholder label beats a hard encode error.
 */
function sanitize(text: string): string {
  return text
    .replace(/♀/g, ' F')
    .replace(/♂/g, ' M')
    .replace(/[★☆]/g, '*')
    .replace(/[^\x20-\x7E\xA0-\xFF‘’“”–—…]/g, '')
    .trim();
}

/** Greedy word-wrap to `maxWidth`, at most `maxLines` (last line ellipsised if truncated). */
function wrap(text: string, font: PDFFont, size: number, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= maxWidth || !line) {
      line = next;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = `${kept[maxLines - 1]}…`;
    while (font.widthOfTextAtSize(last, size) > maxWidth && last.length > 1) {
      last = `${last.slice(0, -2)}…`;
    }
    kept[maxLines - 1] = last;
    return kept;
  }
  return lines;
}

function drawCentered(page: PDFPage, text: string, y: number, font: PDFFont, size: number, color = INK, cx = SHEET_W / 2) {
  const w = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: cx - w / 2, y, size, font, color });
}

/** Hostname of an art URL, for the sheet-footer attribution. */
function artHost(url: string): string {
  const m = /^https?:\/\/([^/]+)/.exec(url);
  return (m?.[1] ?? '').replace(/^www\./, '');
}

// ---- build ------------------------------------------------------------------

interface EmbeddedArt {
  ref: PDFImage;
  width: number;
  height: number;
}

/**
 * One generated fill-sheet file. Placeholders and art print as SEPARATE PDFs so each can go on
 * its own paper stock (plain paper for placeholders, matte cardstock for art), and the
 * INSTRUCTIONS are a third file: the print files hold nothing but sheets, so they go to a printer
 * or a print service as they are, with no page to exclude first.
 */
/** The print files: each on its own paper, each its own PDF. */
export type PrintSection = 'placeholders' | 'art' | 'mats';

export interface FillSheetPdf {
  section: PrintSection | 'instructions';
  bytes: Uint8Array;
  /** Print sheets in this file (0 for the instructions). */
  sheets: number;
  /** Printable pieces in this file (placeholders + inserts, or art pieces; 0 for the instructions). */
  pieces: number;
}

/**
 * Build the fill-sheet PDFs for a binder: up to FOUR files — a PLACEHOLDERS file (plain paper:
 * card placeholders + inserts), an ART file (matte cardstock: the binder's art pieces), a MATS
 * file (cardstock: the art-view pages' mats, when asked for), and the
 * INSTRUCTIONS (one page per print file: which paper, how to print true to size, the 1-inch
 * calibration square). A section with no pieces is omitted, so a card-only binder yields the
 * placeholders and the instructions. The print files come FIRST in the returned list, the
 * instructions last: the first entry is what the purchase archive keeps as its fallback bytes.
 * `loadImage` fetches art pixels (see fillSheetArt's web loader); art whose image can't be
 * loaded prints a labeled fallback tile instead of aborting the export.
 */
export async function buildFillSheetPdfs(
  binder: DemoBinder,
  cards: CardMetaSource,
  opts?: {
    ownedIds?: ReadonlySet<string>;
    loadImage?: ArtLoader;
    /**
     * A PREVIEW OF SOMEONE'S OWN BINDER, for a person who has not paid for it (2026-09-21). The
     * same sheets, the same packing, the same labels, so what they see is what they would get,
     * with two things that make the file worthless as a print: a watermark tiled across every
     * sheet, over the art and the placeholders alike, and no instructions file. Pair it with
     * the preview art loader (fillSheetArt), which hands over half the pixels. The sheet shows
     * it without a viewer's download or print controls; the watermark is what actually protects
     * it, because anything drawn in a browser can be saved by someone determined.
     */
    preview?: boolean;
    /** Print the art-view pages' cards as mats of this colour, in their own file (see the header). */
    mats?: MatColor;
    /** The frame table (lib/frames) for the mats' holes. */
    frames?: FrameTable | null;
    /** Look mats' pictures (lib/matPrintArt); without it they print their colours on plain paper. */
    matArt?: MatArtMaker;
  },
): Promise<FillSheetPdf[]> {
  const title = sanitize(binder.title);
  const { tiles, counts, labels } = collectFillTiles(binder, cards, opts?.ownedIds, opts?.mats, opts?.frames);
  const plain = tiles.filter((t) => t.kind !== 'art' && t.kind !== 'mat');
  const art = tiles.filter((t) => t.kind === 'art');
  const matTiles = tiles.filter((t) => t.kind === 'mat');
  const out: FillSheetPdf[] = [];
  const sections: PrintSection[] = [];
  if (plain.length > 0) {
    const { bytes, sheets } = await buildSectionDoc('placeholders', title, tiles, counts, undefined, opts?.preview, undefined, labels);
    out.push({ section: 'placeholders', bytes, sheets, pieces: plain.length });
    sections.push('placeholders');
  }
  if (art.length > 0) {
    const { bytes, sheets } = await buildSectionDoc('art', title, tiles, counts, opts?.loadImage, opts?.preview);
    out.push({ section: 'art', bytes, sheets, pieces: art.length });
    sections.push('art');
  }
  if (matTiles.length > 0) {
    const prints = await matPrints(matTiles as MatTile[], opts?.matArt, !!opts?.preview);
    const { bytes, sheets } = await buildSectionDoc('mats', title, tiles, counts, undefined, opts?.preview, prints, labels);
    out.push({ section: 'mats', bytes, sheets, pieces: matTiles.length });
    sections.push('mats');
  }
  // A preview is the sheets and nothing else: the instructions are part of what is bought.
  if (sections.length > 0 && !opts?.preview) {
    out.push({ section: 'instructions', bytes: await buildInstructionsDoc(title, counts, sections), sheets: 0, pieces: 0 });
  }
  return out;
}

/**
 * The instructions file: one page per print file, in the order the print files come. It used to
 * be page 1 of each print file, which meant excluding it by hand at every print dialog and every
 * print-service upload, or paying for a sheet of cardstock with instructions on it.
 */
async function buildInstructionsDoc(
  title: string,
  counts: FillCounts,
  sections: PrintSection[],
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  doc.setTitle(`${title} - print instructions`);
  for (const section of sections) {
    drawCover(doc.addPage([SHEET_W, SHEET_H]), section, title, counts, bold, regular);
  }
  return doc.save();
}

/** Build one section's PDF: its sheets and nothing else. Only the art section fetches/embeds images. */
async function buildSectionDoc(
  section: PrintSection,
  title: string,
  tiles: FillTile[],
  counts: FillCounts,
  loadImage?: ArtLoader,
  preview = false,
  prints?: Map<MatTile, MatPrint>,
  /** MIC-125: the binder's page titles and descriptions, on their own sheet(s) after the rest. */
  labels: PageLabel[] = [],
): Promise<{ bytes: Uint8Array; sheets: number }> {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  // A look mat's face (matPrint.ts printFace) and its backdrop, embedded once each.
  const faces = new Map<string, MatFaces>();
  const backdrops = new Map<MatTile, PDFImage>();
  if (prints) {
    for (const [tile, pr] of prints) {
      const face = printFace(pr.palette.font);
      if (!faces.has(face)) faces.set(face, await embedFaces(doc, face));
      if (pr.backdrop) backdrops.set(tile, pr.backdrop.kind === 'png' ? await doc.embedPng(pr.backdrop.bytes) : await doc.embedJpg(pr.backdrop.bytes));
    }
  }
  const kind = section === 'art' ? 'art' : section === 'mats' ? 'mat' : 'placeholder';
  doc.setTitle(`${title} - ${kind} sheets${preview ? ' (PREVIEW)' : ''}`);

  // Only the ART file embeds images (placeholders are pure vector). Fetch + embed each distinct
  // art image once. Failures resolve null → fallback tiles.
  const images = new Map<string, EmbeddedArt | null>();
  if (section === 'art') {
    const urls = [...new Set(tiles.filter((t): t is ArtTile => t.kind === 'art').map((t) => t.group.imageUrl))];
    await Promise.all(
      urls.map(async (url) => {
        const loaded: LoadedArt | null = loadImage ? await loadImage(url) : null;
        if (!loaded) {
          images.set(url, null);
          return;
        }
        const ref = loaded.kind === 'png' ? await doc.embedPng(loaded.bytes) : await doc.embedJpg(loaded.bytes);
        images.set(url, { ref, width: loaded.width, height: loaded.height });
      }),
    );
  }

  const { placed, sheetCount } = packSection(tiles, section);
  const L = makeLayout(false);
  for (let s = 0; s < sheetCount; s += 1) {
    const batch = placed.filter((p) => p.sheet === s);
    const mixed = batch.some((p) => p.mixed);
    const page = doc.addPage([SHEET_W, SHEET_H]);
    const edges: { x: number; y: number; w: number; h: number }[] = [];
    for (const { tile, x, y, col } of batch) {
      if (tile.kind === 'card') {
        drawCardTile(page, tile, x, y, bold, regular);
        edges.push({ x, y, w: CARD_W, h: CARD_H });
      } else if (tile.kind === 'insert') {
        page.drawRectangle({ x, y, width: CARD_W, height: CARD_H, color: hexColor(tile.color) });
        drawTag(page, `P${tile.page} · R${tile.row}C${tile.col} · insert ${tile.color}`, x, y, regular, L);
        edges.push({ x, y, w: CARD_W, h: CARD_H });
      } else if (tile.kind === 'mat') {
        const pr = prints?.get(tile);
        if (pr) drawLookMatTile(page, tile, x, y, pr.palette, backdrops.get(tile) ?? null, faces.get(printFace(pr.palette.font))!, pr.textDrawn);
        else drawMatTile(page, tile, x, y, bold, regular);
        drawSideMarginTag(page, `P${tile.page} · R${tile.row}C${tile.col} · mat`, x, y, col, gridLeft(mixed), bold);
        edges.push({ x, y, w: CARD_W, h: CARD_H });
      } else {
        const pieceW = tile.w * CARD_W + (tile.w - 1) * POCKET_GAP;
        const img = images.get(tile.group.imageUrl) ?? null;
        if (img) drawArtPiece(page, img, tile, x, y);
        else drawArtFallback(page, tile, x, y, bold, regular);
        // Art markings NEVER touch the artwork: the label sits in the sheet margin beside the
        // piece's row, and the cut lines are drawn once per sheet below, shared between neighbors.
        const label = `P${tile.page} · R${tile.row}C${tile.col}${tile.w === 2 ? ' · fold' : ''}`;
        drawSideMarginTag(page, label, x, y, col, gridLeft(mixed), bold);
        edges.push({ x, y, w: pieceW, h: CARD_H });
      }
    }
    // Dashed cut lines only. A fold piece carries no fold mark on the sheet: the instructions say
    // to fold it down the middle of the strip between its halves, and its label says "fold".
    drawCutGrid(page, edges);
    if (section === 'placeholders') drawMarginRulers(page, regular, false, L);
    const hosts = [...new Set(
      batch.map((p) => p.tile).filter((t): t is ArtTile => t.kind === 'art').map((t) => artHost(t.group.imageUrl)),
    )].filter(Boolean);
    const label = section === 'art' ? 'art sheet' : section === 'mats' ? 'mat sheet' : 'sheet';
    // MIC-125: the shared facts no longer print in this footer; they are on the page's label (drawLabelSheets).
    const footer = [
      `${title} · ${label} ${s + 1} of ${sheetCount}`,
      'cards 2.5" × 3.5" (63.5 × 88.9 mm)',
      hosts.length ? `art: ${hosts.join(', ')}` : '',
    ].filter(Boolean).join(' · ');
    drawCentered(page, footer, 3, regular, 7, MUTED);
    // LAST, so it lies over everything on the sheet.
    if (preview) drawPreviewWatermark(page, bold);
  }

  const labelSheets = drawLabelSheets(doc, labels, title, bold, regular, preview);
  return { bytes: await doc.save(), sheets: sheetCount + labelSheets };
}

/**
 * MIC-125 THE TITLE-AND-DESCRIPTION SHEET (Brian, 2026-12-29: "when we print, let's add another page with
 * the binder page titles & descriptions in rectangles so the user can optionally tape them somewhere in
 * the binder"). One dashed rectangle per page that has a title, a description or shared facts, a binder
 * page wide (three pockets), stacked down the sheet; more sheets as needed. Returns how many it drew.
 */
function drawLabelSheets(doc: PDFDocument, labels: PageLabel[], title: string, bold: PDFFont, regular: PDFFont, preview: boolean): number {
  if (!labels.length) return 0;
  const W = 3 * CARD_W + 2 * POCKET_GAP;
  const X = (SHEET_W - W) / 2;
  const PAD = 12;
  const TOP = SHEET_H - 0.6 * PT;
  const BOTTOM = 0.5 * PT;
  const GAP = 14;
  const inner = W - PAD * 2;
  const boxes = labels.map((l) => {
    const head = sanitize(l.title ? `Page ${l.page} · ${l.title}` : `Page ${l.page}`);
    const desc = l.description ? wrap(sanitize(l.description), regular, 10, inner, 6) : [];
    const facts = l.facts ? wrap(sanitize(l.facts), regular, 9, inner, 2) : [];
    const h = PAD * 2 + 14 + desc.length * 13 + (facts.length ? 4 + facts.length * 11 : 0);
    return { head, desc, facts, h };
  });
  let sheets = 0;
  let page: PDFPage | null = null;
  let y = 0;
  const start = () => {
    page = doc.addPage([SHEET_W, SHEET_H]);
    sheets += 1;
    drawCentered(page, 'Page titles and descriptions: cut out along the dashed lines and tape them into your binder.', TOP + 14, regular, 9, MUTED);
    y = TOP;
  };
  start();
  for (const b of boxes) {
    if (y - b.h < BOTTOM) {
      if (preview) drawPreviewWatermark(page!, bold);
      start();
    }
    const p = page!;
    const top = y;
    p.drawRectangle({ x: X, y: top - b.h, width: W, height: b.h, borderColor: MUTED, borderWidth: 0.6, borderDashArray: [4, 3] });
    let ty = top - PAD - 11;
    p.drawText(b.head, { x: X + PAD, y: ty, size: 12, font: bold, color: INK });
    ty -= 16;
    for (const line of b.desc) {
      p.drawText(line, { x: X + PAD, y: ty, size: 10, font: regular, color: INK });
      ty -= 13;
    }
    if (b.facts.length) {
      ty -= 2;
      for (const line of b.facts) {
        p.drawText(line, { x: X + PAD, y: ty, size: 9, font: regular, color: MUTED });
        ty -= 11;
      }
    }
    y = top - b.h - GAP;
  }
  if (preview) drawPreviewWatermark(page!, bold);
  return sheets;
}

/**
 * The preview's watermark: the word tiled on the diagonal across the whole sheet, close enough
 * together that no card-sized piece escapes it, in two tones so it shows over dark art and over
 * white paper alike. Drawn after everything else.
 */
function drawPreviewWatermark(page: PDFPage, bold: PDFFont) {
  const text = 'PREVIEW · michi-maker.com';
  const size = 22;
  const stepX = bold.widthOfTextAtSize(text, size) + 46;
  const stepY = 92;
  let row = 0;
  for (let y = -40; y < SHEET_H + 120; y += stepY) {
    const shift = row % 2 === 0 ? 0 : stepX / 2;
    for (let x = -stepX + shift - 60; x < SHEET_W + 60; x += stepX) {
      // A light pass under a dark one, a point apart: whichever the sheet is not, reads.
      page.drawText(text, { x: x + 1, y: y - 1, size, font: bold, color: WHITE, opacity: 0.5, rotate: degrees(32) });
      page.drawText(text, { x, y, size, font: bold, color: INK, opacity: 0.3, rotate: degrees(32) });
    }
    row += 1;
  }
}

function hexColor(h: string) {
  const v = parseInt(h.replace('#', ''), 16);
  if (!Number.isFinite(v)) return FILL;
  return rgb(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
}

/** Dashed cut outline around one piece. TIGHT: pieces sit edge to edge, neighbors' outlines
 *  coincide — one dashed line marks one shared cut. CUT MARGINS: the outline sits `outset`
 *  OUTSIDE the true edge, so the guide never touches the artwork — cut in the gap, trim to
 *  the line, and the piece is still ≥ true size. */
/**
 * THE CUT LINES, drawn once per sheet from the pieces' edges. Every edge of every piece is a
 * segment; segments on the same line are merged, so two neighbors' shared edge is ONE dashed
 * line and a line runs unbroken down a whole column of pieces. Per-piece rectangles used to draw
 * shared edges twice, dash phases fighting, and stopped at each piece.
 */
function drawCutGrid(page: PDFPage, pieces: { x: number; y: number; w: number; h: number }[]) {
  const key = (v: number) => Math.round(v * 100) / 100;
  const verticals = new Map<number, [number, number][]>();
  const horizontals = new Map<number, [number, number][]>();
  const add = (m: Map<number, [number, number][]>, at: number, a: number, b: number) => {
    const list = m.get(key(at)) ?? [];
    list.push([a, b]);
    m.set(key(at), list);
  };
  for (const p of pieces) {
    add(verticals, p.x, p.y, p.y + p.h);
    add(verticals, p.x + p.w, p.y, p.y + p.h);
    add(horizontals, p.y, p.x, p.x + p.w);
    add(horizontals, p.y + p.h, p.x, p.x + p.w);
  }
  const merged = (list: [number, number][]) => {
    const sorted = [...list].sort((a, b) => a[0] - b[0]);
    const out: [number, number][] = [];
    for (const [a, b] of sorted) {
      const last = out[out.length - 1];
      if (last && a <= last[1] + 0.01) last[1] = Math.max(last[1], b);
      else out.push([a, b]);
    }
    return out;
  };
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.5, color: GUIDE, dashArray: [3, 3] });
  for (const [x, runs] of verticals) for (const [a, b] of merged(runs)) line(x, a, x, b);
  for (const [y, runs] of horizontals) for (const [a, b] of merged(runs)) line(a, y, b, y);
}

/**
 * Cumulative-inch labels in the margins at every cut line — a printed ruler doubling as a
 * second scale check beyond the cover's calibration square. With the edge-to-edge layout the
 * cut lines ARE the piece edges: 0 / 2.5 / 5 / 7.5" across, card-height pitch down (fold
 * sheets: 0 and the assembled width across).
 */
function drawMarginRulers(page: PDFPage, regular: PDFFont, fold: boolean, L: SheetLayout) {
  const originX = fold ? L.foldMarginX : L.marginX;
  const originY = fold ? L.foldMarginY : L.marginY;
  const label = (n: number) => `${Number(n.toFixed(2))}"`;
  const top = (x: number, inches: number) => {
    const text = label(inches);
    const w = regular.widthOfTextAtSize(text, 6);
    page.drawText(text, { x: x - w / 2, y: SHEET_H - originY + 4, size: 6, font: regular, color: MUTED });
  };
  const left = (y: number, inches: number) => {
    const text = label(inches);
    const w = regular.widthOfTextAtSize(text, 6);
    page.drawText(text, { x: originX - w - 4, y: y + 2, size: 6, font: regular, color: MUTED });
  };
  const colEdges = fold ? [0, FOLD_W] : Array.from({ length: COLS + 1 }, (_, c) => c * CARD_W);
  for (const e of colEdges) top(originX + e, e / PT);
  const rows = fold ? L.foldRows : L.rows;
  for (let r = 0; r <= rows; r += 1) left(SHEET_H - originY - r * CARD_H, (r * CARD_H) / PT);
}

/**
 * An art piece's label, in the sheet's SIDE margin beside its row, rotated to run along the
 * piece's edge. The first column's label (a single, or a fold) sits nearest the grid in the left
 * margin, the second column's just outside it, the third's in the right margin: read them left
 * to right the way the pieces sit. The art itself stays clean and the pieces share their cut lines.
 *
 * Bold Helvetica in solid black at 8 pt. The label is the one thing on a cardstock sheet a person
 * has to READ, and it lives in the margin where a home inkjet feathers most; a heavy sans in full
 * black survives that where the earlier 5.5 pt light gray went soft.
 */
function drawSideMarginTag(page: PDFPage, text: string, x: number, y: number, col: number, leftEdge: number, bold: PDFFont) {
  const size = 8;
  const gap = 3;
  const label = `${col + 1}. ${text}`;
  if (col < 2) {
    // Left margin: rotated 90° the baseline runs upward and the glyphs extend LEFT of x, so the
    // first column's label sits 3 pt outside the grid edge and the second's one line further out.
    page.drawText(label, { x: leftEdge - gap - col * (size + gap), y: y + 4, size, font: bold, color: INK, rotate: degrees(90) });
    return;
  }
  // Right margin: baseline runs upward just outside the grid's right edge.
  page.drawText(label, { x: x + CARD_W + gap + size, y: y + 4, size, font: bold, color: INK, rotate: degrees(90) });
}

/** Assembly tag on art/insert pieces. CUT MARGINS: printed BELOW the piece in the gap — the
 *  artwork itself stays clean. TIGHT: there's no gap, so a small translucent chip overlays the
 *  piece's top-left corner (the trade-off of the compact layout). */
function drawTag(page: PDFPage, text: string, x: number, y: number, regular: PDFFont, L: SheetLayout) {
  if (L.gap > 0) {
    page.drawText(text, { x: x + 1, y: y - L.outset - 8.5, size: 5.5, font: regular, color: MUTED });
    return;
  }
  const w = regular.widthOfTextAtSize(text, 5.5) + 6;
  page.drawRectangle({ x: x + 3, y: y + CARD_H - 12, width: w, height: 9, color: WHITE, opacity: 0.75 });
  page.drawText(text, { x: x + 6, y: y + CARD_H - 9.5, size: 5.5, font: regular, color: MUTED });
}

/** One placeholder card: location band up top, then name / set / number, then the checkbox. */
function drawCardTile(page: PDFPage, tile: CardTile, x: number, y: number, bold: PDFFont, regular: PDFFont) {
  const cx = x + CARD_W / 2;
  const pad = 10;
  const innerW = CARD_W - pad * 2;

  page.drawRectangle({ x, y, width: CARD_W, height: CARD_H, color: tile.owned ? FILL_OWNED : FILL });
  const bandH = 34;
  page.drawRectangle({
    x, y: y + CARD_H - bandH, width: CARD_W, height: bandH,
    color: tile.owned ? BAND_OWNED : BAND,
  });
  drawCentered(page, `PAGE ${tile.page}`, y + CARD_H - 15, bold, 11, INK, cx);
  const loc = `Row ${tile.row} · Col ${tile.col}${tile.span ? ` · ${tile.span}` : ''}`;
  drawCentered(page, loc, y + CARD_H - 28, regular, 8.5, INK, cx);

  let cursor = y + CARD_H - bandH - 26;
  for (const line of wrap(sanitize(tile.name), bold, 12, innerW, 3)) {
    drawCentered(page, line, cursor, bold, 12, INK, cx);
    cursor -= 15;
  }
  cursor -= 4;
  for (const line of wrap(sanitize(tile.setName), regular, 9, innerW, 2)) {
    drawCentered(page, line, cursor, regular, 9, MUTED, cx);
    cursor -= 12;
  }
  if (tile.number) {
    drawCentered(page, `#${sanitize(tile.number)}`, cursor - 2, regular, 9, MUTED, cx);
  }

  const boxSize = 9;
  const label = tile.owned ? 'owned' : 'acquired';
  const tone = tile.owned ? OWNED_INK : MUTED;
  const labelW = regular.widthOfTextAtSize(label, 8);
  const groupX = cx - (boxSize + 5 + labelW) / 2;
  const boxY = y + 16;
  page.drawRectangle({ x: groupX, y: boxY, width: boxSize, height: boxSize, borderColor: tone, borderWidth: 0.8 });
  if (tile.owned) {
    page.drawLine({ start: { x: groupX + 2, y: boxY + 4.5 }, end: { x: groupX + 3.8, y: boxY + 2.2 }, thickness: 1.1, color: tone });
    page.drawLine({ start: { x: groupX + 3.8, y: boxY + 2.2 }, end: { x: groupX + 7.2, y: boxY + 7 }, thickness: 1.1, color: tone });
  }
  page.drawText(label, { x: groupX + boxSize + 5, y: boxY + 1.5, size: 8, font: regular, color: tone });
}

/**
 * A MAT (see the header). The mat's colour stops ART_INSET short of every cut line like the art
 * does, so a wandering blade lands on white. THE HOLE sits at the card's own art window (or
 * inside a full-art border): left unprinted, outlined in the dashed cut line, and marked "cut
 * out". Under it the stock card's text (ArtViewCard.tsx): the name, the type and stage, a rule,
 * then the references in a ruled table, as many rows as the room below the hole takes. A
 * full-art cut leaves no room, and no text: that mat is a frame.
 */
function drawMatTile(page: PDFPage, tile: MatTile, x: number, y: number, bold: PDFFont, regular: PDFFont) {
  const dark = tile.color === 'black';
  if (dark) {
    page.drawRectangle({ x: x + ART_INSET, y: y + ART_INSET, width: CARD_W - ART_INSET * 2, height: CARD_H - ART_INSET * 2, color: MAT_BLACK });
  }
  const t = tile.cut;
  const hx = x + t.x0 * CARD_W;
  const hw = (t.x1 - t.x0) * CARD_W;
  const hh = (t.y1 - t.y0) * CARD_H;
  const hy = y + CARD_H - t.y0 * CARD_H - hh;
  if (dark) page.drawRectangle({ x: hx, y: hy, width: hw, height: hh, color: WHITE });
  page.drawRectangle({ x: hx, y: hy, width: hw, height: hh, borderColor: GUIDE, borderWidth: 0.5, borderDashArray: [3, 3] });
  drawCentered(page, 'cut out', hy + hh / 2 - 3, regular, 7, GUIDE, hx + hw / 2);

  const ink = dark ? MAT_INK : INK;
  const muted = dark ? MAT_MUTED : MUTED;
  const rule = dark ? MAT_RULE : GUIDE;
  const left = hx;
  const right = hx + hw;
  const w = hw;
  const bottom = y + 10;
  // The dex number, large and faint in the bottom corner, as the approved mock-up had it: a
  // shade above the mat's black, or a whisper of grey on white. The rows print over it.
  if (tile.dex) {
    const size = 34;
    page.drawText(tile.dex, { x: right - bold.widthOfTextAtSize(tile.dex, size), y: bottom, size, font: bold, color: dark ? MAT_DEX : MAT_DEX_LIGHT });
  }
  let cursor = hy - 16;
  if (cursor - 12 < bottom) return;
  // HP over rarity on the right of the name line, as the stock card on screen has them.
  const hp = sanitize(tile.hp);
  const rarity = sanitize(tile.rarity).toUpperCase();
  const hpW = hp ? bold.widthOfTextAtSize(hp, 8) : 0;
  const rarityW = rarity ? regular.widthOfTextAtSize(rarity, 5) : 0;
  const cornerW = Math.min(w * 0.45, Math.max(hpW, rarityW));
  // THE NAME (owner, 2026-12-25, MIC-107; artView.ts nameFit): beside HP and rarity when it fits;
  // else the whole line, with HP and rarity on one small line under it; shrunk a little before
  // it is ever cut.
  const nameText = sanitize(tile.name);
  const nameFitted = nameFit(bold.widthOfTextAtSize(nameText, 12), Math.max(hpW, rarityW), w, 6);
  if (nameFitted.stacked) {
    const size = 12 * nameFitted.scale;
    const [name] = wrap(nameText, bold, size, w, 1);
    if (name) page.drawText(name, { x: left, y: cursor, size, font: bold, color: ink });
    const line = cursor - 9;
    if (hp) page.drawText(hp, { x: left, y: line, size: 8, font: bold, color: ink });
    if (rarity) {
      const at = hp ? left + hpW + 5 : left;
      const [r] = wrap(rarity, regular, 5, right - at, 1);
      if (r) page.drawText(r, { x: at, y: line, size: 5, font: regular, color: muted });
    }
    cursor -= 17;
  } else {
    const size = 12 * (cornerW ? 1 : nameFitted.scale);
    const [name] = wrap(nameText, bold, size, w - (cornerW ? cornerW + 6 : 0), 1);
    if (name) page.drawText(name, { x: left, y: cursor, size, font: bold, color: ink });
    if (hp) page.drawText(hp, { x: right - hpW, y: cursor + 3, size: 8, font: bold, color: ink });
    if (rarity) {
      const [r] = wrap(rarity, regular, 5, w * 0.45, 1);
      if (r) page.drawText(r, { x: right - regular.widthOfTextAtSize(r, 5), y: cursor - 4, size: 5, font: regular, color: muted });
    }
    cursor -= cornerW ? 14 : 11;
  }
  const rowH = 14;
  const fit = Math.max(0, Math.floor((cursor - 4 - bottom) / rowH));
  const rows = tile.rows.slice(0, fit);
  if (!rows.length) return;
  cursor -= 2;
  page.drawLine({ start: { x: left, y: cursor }, end: { x: right, y: cursor }, thickness: 0.6, color: rule });
  for (const r of rows) {
    cursor -= rowH;
    const label = sanitize(r.label).toUpperCase();
    page.drawText(label, { x: left, y: cursor + 3, size: 5.5, font: regular, color: muted });
    const labelW = regular.widthOfTextAtSize(label, 5.5) + 8;
    const [value] = wrap(sanitize(r.value), regular, 7.5, w - labelW, 1);
    if (value) {
      const vw = regular.widthOfTextAtSize(value, 7.5);
      page.drawText(value, { x: right - vw, y: cursor + 3, size: 7.5, font: regular, color: ink });
    }
    page.drawLine({ start: { x: left, y: cursor - 1 }, end: { x: right, y: cursor - 1 }, thickness: 0.4, color: rule });
  }
}

/** A look mat's two weights in one standard face. */
interface MatFaces {
  bold: PDFFont;
  regular: PDFFont;
}

async function embedFaces(doc: PDFDocument, face: 'times' | 'courier' | 'helvetica'): Promise<MatFaces> {
  const [b, r] = face === 'times'
    ? [StandardFonts.TimesRomanBold, StandardFonts.TimesRoman]
    : face === 'courier'
      ? [StandardFonts.CourierBold, StandardFonts.Courier]
      : [StandardFonts.HelveticaBold, StandardFonts.Helvetica];
  return { bold: await doc.embedFont(b), regular: await doc.embedFont(r) };
}

/**
 * Every look mat's colours and backdrop, page by page (one style a page, so a page-wide picture and
 * its one Auto scrim are read once). Without a maker (node, a phone) the colours come from the same
 * palette with no picture, so the file still prints the paper and ink the screen chose.
 */
async function matPrints(tiles: MatTile[], maker: MatArtMaker | undefined, preview: boolean): Promise<Map<MatTile, MatPrint>> {
  const out = new Map<MatTile, MatPrint>();
  const byPage = new Map<number, MatTile[]>();
  for (const t of tiles) {
    if (t.color !== 'look' || !t.spot) continue;
    byPage.set(t.page, [...(byPage.get(t.page) ?? []), t]);
  }
  for (const group of byPage.values()) {
    const style = group[0].style;
    const ins = group.map((t) => ({ spot: t.spot!, cut: t.cut, cardId: t.cardId, text: { name: t.name, hp: t.hp, rarity: t.rarity, rows: t.rows, dex: t.dex } }));
    let made: MatPrint[] | null = null;
    if (maker) made = await maker(style, ins, preview).catch(() => null);
    if (!made || made.length !== group.length) {
      const pals = printPalettes(style, null, ins.map((m) => matSlice(style, m.spot)), ins.map(() => undefined));
      made = pals.map((palette) => ({ palette: { ...palette, picture: undefined, scrim: 0 }, backdrop: null }));
    }
    group.forEach((t, i) => out.set(t, made![i]));
  }
  return out;
}

/** "#rrggbb" to a pdf-lib colour; anything else is black. */
function hexRgb(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * A MAT DRAWN AS THE SCREEN DRAWS IT (MIC-114). The same layout as drawMatTile (the hole at the
 * card's own art window, outlined to cut; the name line; the ruled rows; the dex in the corner), in
 * the look's paper, picture, scrim, ink, face, lines and alignment. The backdrop (paper, picture,
 * scrim) is one image; a mat with no picture fills its paper as a vector. An outline (halo) is the
 * text drawn first in the ground colour, nudged round each letter.
 */
function drawLookMatTile(page: PDFPage, tile: MatTile, x: number, y: number, pal: MatPalette, backdrop: PDFImage | null, faces: MatFaces, textDrawn = false) {
  const { bold, regular } = faces;
  const iw = CARD_W - ART_INSET * 2;
  const ih = CARD_H - ART_INSET * 2;
  if (backdrop) {
    // The backdrop is the whole card; the cut margin stays white, as on every other piece.
    page.pushOperators(pushGraphicsState(), moveTo(x + ART_INSET, y + ART_INSET), lineTo(x + ART_INSET + iw, y + ART_INSET), lineTo(x + ART_INSET + iw, y + ART_INSET + ih), lineTo(x + ART_INSET, y + ART_INSET + ih), closePath(), clip(), endPath());
    page.drawImage(backdrop, { x, y, width: CARD_W, height: CARD_H });
    page.pushOperators(popGraphicsState());
  } else {
    page.drawRectangle({ x: x + ART_INSET, y: y + ART_INSET, width: iw, height: ih, color: hexRgb(pal.paper) });
  }
  const t = tile.cut;
  const hx = x + t.x0 * CARD_W;
  const hw = (t.x1 - t.x0) * CARD_W;
  const hh = (t.y1 - t.y0) * CARD_H;
  const hy = y + CARD_H - t.y0 * CARD_H - hh;
  page.drawRectangle({ x: hx, y: hy, width: hw, height: hh, color: WHITE });
  page.drawRectangle({ x: hx, y: hy, width: hw, height: hh, borderColor: GUIDE, borderWidth: 0.5, borderDashArray: [3, 3] });
  drawCentered(page, 'cut out', hy + hh / 2 - 3, regular, 7, GUIDE, hx + hw / 2);
  if (textDrawn && backdrop) return;

  const ink = hexRgb(pal.ink);
  const sub = hexRgb(pal.sub);
  const label = hexRgb(pal.label);
  const value = hexRgb(pal.value);
  const rule = hexRgb(pal.rule);
  const ground = hexRgb(pal.ground);
  const halo = pal.halo === 'wide' ? 0.9 : pal.halo === 'thin' ? 0.45 : 0;
  const align = tile.style?.align ?? {};
  const text = (str: string, at: { x: number; y: number; size: number; font: PDFFont; color: ReturnType<typeof rgb> }) => {
    if (!str) return;
    if (halo) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
        page.drawText(str, { ...at, x: at.x + dx * halo, y: at.y + dy * halo, color: ground });
      }
    }
    page.drawText(str, at);
  };
  const left = hx;
  const right = hx + hw;
  const w = hw;
  const bottom = y + 10;
  const at = (side: 'left' | 'center' | 'right' | undefined, width: number) => (side === 'left' ? left : side === 'center' ? left + (w - width) / 2 : right - width);
  if (tile.dex) {
    const size = 34;
    text(tile.dex, { x: at(align.dex ?? 'right', bold.widthOfTextAtSize(tile.dex, size)), y: bottom, size, font: bold, color: hexRgb(pal.watermark) });
  }
  let cursor = hy - 16;
  if (cursor - 12 < bottom) return;
  const hp = sanitize(tile.hp);
  const rarity = sanitize(tile.rarity).toUpperCase();
  const hpW = hp ? bold.widthOfTextAtSize(hp, 8) : 0;
  const rarityW = rarity ? regular.widthOfTextAtSize(rarity, 5) : 0;
  const cornerW = Math.min(w * 0.45, Math.max(hpW, rarityW));
  const nameText = sanitize(tile.name);
  const nameFitted = nameFit(bold.widthOfTextAtSize(nameText, 12), Math.max(hpW, rarityW), w, 6);
  if (align.name || nameFitted.stacked) {
    // The name over an "HP  RARITY" line, packed to the chosen side (or left when it is too long).
    const side = align.name ?? 'left';
    const size = 12 * nameFitted.scale;
    const [name] = wrap(nameText, bold, size, w, 1);
    if (name) text(name, { x: at(side, bold.widthOfTextAtSize(name, size)), y: cursor, size, font: bold, color: ink });
    const line = cursor - 9;
    const gap = hp && rarity ? 5 : 0;
    const lineW = hpW + gap + rarityW;
    const start = at(side, Math.min(w, lineW));
    if (hp) text(hp, { x: start, y: line, size: 8, font: bold, color: ink });
    if (rarity) {
      const [r] = wrap(rarity, regular, 5, right - (start + hpW + gap), 1);
      if (r) text(r, { x: start + hpW + gap, y: line, size: 5, font: regular, color: sub });
    }
    cursor -= 17;
  } else {
    const size = 12 * (cornerW ? 1 : nameFitted.scale);
    const [name] = wrap(nameText, bold, size, w - (cornerW ? cornerW + 6 : 0), 1);
    if (name) text(name, { x: left, y: cursor, size, font: bold, color: ink });
    if (hp) text(hp, { x: right - hpW, y: cursor + 3, size: 8, font: bold, color: ink });
    if (rarity) {
      const [r] = wrap(rarity, regular, 5, w * 0.45, 1);
      if (r) text(r, { x: right - regular.widthOfTextAtSize(r, 5), y: cursor - 4, size: 5, font: regular, color: sub });
    }
    cursor -= cornerW ? 14 : 11;
  }
  const rowH = 14;
  const fit = Math.max(0, Math.floor((cursor - 4 - bottom) / rowH));
  const rows = tile.rows.slice(0, fit);
  if (!rows.length) return;
  cursor -= 2;
  page.drawLine({ start: { x: left, y: cursor }, end: { x: right, y: cursor }, thickness: 0.6, color: rule });
  for (const r of rows) {
    cursor -= rowH;
    const lab = sanitize(r.label).toUpperCase();
    const labW = regular.widthOfTextAtSize(lab, 5.5);
    const [val] = wrap(sanitize(r.value), regular, 7.5, w - labW - 8, 1);
    const valW = val ? regular.widthOfTextAtSize(val, 7.5) : 0;
    if (align.rows) {
      // A label beside its value, the pair packed to the chosen side.
      const start = at(align.rows, labW + 6 + valW);
      text(lab, { x: start, y: cursor + 3, size: 5.5, font: regular, color: label });
      if (val) text(val, { x: start + labW + 6, y: cursor + 3, size: 7.5, font: regular, color: value });
    } else {
      text(lab, { x: left, y: cursor + 3, size: 5.5, font: regular, color: label });
      if (val) text(val, { x: right - valW, y: cursor + 3, size: 7.5, font: regular, color: value });
    }
    page.drawLine({ start: { x: left, y: cursor - 1 }, end: { x: right, y: cursor - 1 }, thickness: 0.4, color: rule });
  }
}

/** Art piece whose image couldn't be fetched: a labeled gray tile instead of a hole. */
function drawArtFallback(page: PDFPage, tile: ArtTile, x: number, y: number, bold: PDFFont, regular: PDFFont) {
  const pieceW = tile.w * CARD_W + (tile.w - 1) * POCKET_GAP;
  const cx = x + pieceW / 2;
  page.drawRectangle({ x, y, width: pieceW, height: CARD_H, color: FILL });
  drawCentered(page, 'art piece', y + CARD_H / 2 + 10, bold, 11, MUTED, cx);
  drawCentered(page, 'image unavailable', y + CARD_H / 2 - 4, regular, 9, MUTED, cx);
  drawCentered(page, sanitize(artHost(tile.group.imageUrl)), y + CARD_H / 2 - 18, regular, 8, MUTED, cx);
}

/**
 * One pocket's piece of an art group, gap-compensated and transform-aware.
 *
 * The group's crop (in TRANSFORMED image space, matching the app) is cover-fit onto the
 * assembled physical extent (pockets + webbing), then this piece samples only its pocket's
 * window. The original image is drawn under a transformation matrix that reproduces the
 * app's rendering: mirror flips first (in original space), then the quarter-turn rotation.
 */
function drawArtPiece(page: PDFPage, img: EmbeddedArt, tile: ArtTile, tx: number, ty: number) {
  const g = tile.group;
  const t = g.transform;
  const rot = t?.rot ?? 0;
  const quarter = rot === 90 || rot === 270;
  // Transformed-space pixel dims (the space the crop lives in).
  const Wt = quarter ? img.height : img.width;
  const Ht = quarter ? img.width : img.height;

  // Group crop in transformed px.
  let sx = g.crop.x * Wt, sy = g.crop.y * Ht, sw = g.crop.w * Wt, sh = g.crop.h * Ht;
  // Printed footprint: a folded 2-wide piece is its true assembled width — two cards PLUS
  // the fold strip, with the art running continuously across the fold.
  const pieceW = tile.w * CARD_W + (tile.w - 1) * POCKET_GAP;

  if (g.fit === 'contain') {
    // Letterbox the whole image inside this piece's footprint (single-slot groups only):
    // white backing, image centered at original aspect.
    page.drawRectangle({ x: tx, y: ty, width: pieceW, height: CARD_H, color: WHITE });
    const s = Math.min((pieceW - 2 * ART_INSET) / Wt, (CARD_H - 2 * ART_INSET) / Ht);
    const rw = Wt * s, rh = Ht * s;
    drawTransformed(page, img, rot, t, tx + (pieceW - rw) / 2, ty + (CARD_H - rh) / 2, rw, rh);
    return;
  }

  // Cover-fit the crop to the assembled physical extent (pockets + webbing).
  const physW = g.C * CARD_W + (g.C - 1) * POCKET_GAP;
  const physH = g.R * CARD_H + (g.R - 1) * POCKET_GAP;
  const AR = physW / physH;
  if (sw / sh > AR) { const nw = sh * AR; sx += (sw - nw) / 2; sw = nw; }
  else { const nh = sw / AR; sy += (sh - nh) / 2; sh = nh; }
  const s = physW / sw; // points per transformed px, uniform
  // This piece's window origin (transformed px, top-origin) — offset by pocket pitch. The
  // window then runs CONTINUOUSLY for pieceW: for a folded pair that includes the fold strip
  // (visible in the binder, bridging the webbing); the skip only happens BETWEEN pieces.
  const px = sx + (tile.j * (CARD_W + POCKET_GAP)) / s;
  const py = sy + (tile.i * (CARD_H + POCKET_GAP)) / s;
  // Full transformed image rect on the page (the window lands exactly on this piece).
  const ox = tx - px * s;
  const oy = ty + CARD_H - (Ht - py) * s;
  // The window is the piece less ART_INSET on every side: the picture keeps its placement and
  // scale (continuous with its neighbors in the binder) and simply stops short of the cut line.
  drawTransformed(page, img, rot, t, ox, oy, Wt * s, Ht * s, {
    x: tx + ART_INSET, y: ty + ART_INSET, w: pieceW - 2 * ART_INSET, h: CARD_H - 2 * ART_INSET,
  });
}

/**
 * Draw the ORIGINAL image so that its TRANSFORMED rendering fills the page rect
 * [ox, oy, tw, th] (bottom-left origin), optionally clipped. Mapping is derived by pushing
 * three unit-square corners through: original draw coords → flips (original space) →
 * quarter-turn → transformed normalized → page.
 */
function drawTransformed(
  page: PDFPage,
  img: EmbeddedArt,
  rot: number,
  t: ImageTransform | undefined,
  ox: number,
  oy: number,
  tw: number,
  th: number,
  clipRect?: { x: number; y: number; w: number; h: number },
) {
  const F = (p: number, q: number): [number, number] => {
    let xo = p;
    let yo = 1 - q; // original top-origin
    if (t?.flipH) xo = 1 - xo;
    if (t?.flipV) yo = 1 - yo;
    let a: number, b: number;
    if (rot === 90) { a = 1 - yo; b = xo; }
    else if (rot === 180) { a = 1 - xo; b = 1 - yo; }
    else if (rot === 270) { a = yo; b = 1 - xo; }
    else { a = xo; b = yo; }
    return [ox + a * tw, oy + (1 - b) * th];
  };
  const [e0x, e0y] = F(0, 0);
  const [e1x, e1y] = F(1, 0);
  const [e2x, e2y] = F(0, 1);

  page.pushOperators(pushGraphicsState());
  if (clipRect) {
    page.pushOperators(
      moveTo(clipRect.x, clipRect.y),
      lineTo(clipRect.x + clipRect.w, clipRect.y),
      lineTo(clipRect.x + clipRect.w, clipRect.y + clipRect.h),
      lineTo(clipRect.x, clipRect.y + clipRect.h),
      closePath(),
      clip(),
      endPath(),
    );
  }
  page.pushOperators(concatTransformationMatrix(e1x - e0x, e1y - e0y, e2x - e0x, e2y - e0y, e0x, e0y));
  page.drawImage(img.ref, { x: 0, y: 0, width: 1, height: 1 });
  page.pushOperators(popGraphicsState());
}

/** One page of the instructions file: what the matching print file is, which paper it wants, how
 *  to print it true to size, and the 1-inch calibration square (placeholders → plain paper; art →
 *  cardstock). Printed from the instructions file, never from a print file. */
function drawCover(
  page: PDFPage,
  section: PrintSection,
  binderTitle: string,
  counts: FillCounts,
  bold: PDFFont,
  regular: PDFFont,
) {
  if (section === 'mats') {
    drawMatsCover(page, binderTitle, counts, bold, regular);
    return;
  }
  const isArt = section === 'art';
  let y = SHEET_H - 120;
  drawCentered(page, isArt ? 'Art fill sheets' : 'Placeholder fill sheets', y, bold, 26);
  y -= 26;
  drawCentered(page, binderTitle, y, regular, 14, MUTED);
  y -= 16;
  drawCentered(
    page,
    isArt
      ? 'Instructions for the file "Art (matte cardstock)". That file is sheets only, send it to the printer as it is.'
      : 'Instructions for the file "Placeholders (plain paper)". That file is sheets only, send it to the printer as it is.',
    y,
    regular,
    9,
    MUTED,
  );
  y -= 20;

  const sectionSheets = isArt ? counts.artSheets : counts.placeholderSheets;
  const parts = isArt
    ? [`${counts.art} art piece${counts.art === 1 ? '' : 's'}`]
    : [
        `${counts.cards} card placeholder${counts.cards === 1 ? '' : 's'}`,
        counts.inserts ? `${counts.inserts} insert${counts.inserts === 1 ? '' : 's'}` : '',
      ].filter(Boolean);
  drawCentered(
    page,
    `${parts.join(' · ')} · ${sectionSheets} sheet${sectionSheets === 1 ? '' : 's'}`,
    y,
    regular,
    11,
    MUTED,
  );

  // The whole point of two files: each prints on its own stock. Say which, loud, up top.
  y -= 20;
  drawCentered(
    page,
    isArt ? 'Print on MATTE-COATED CARDSTOCK' : 'Print on PLAIN PAPER',
    y,
    bold,
    12,
    isArt ? OWNED_INK : INK,
  );
  y -= 15;
  drawCentered(
    page,
    isArt
      ? 'Your card placeholders print in a separate file, put plain paper in for that one.'
      : 'Your artwork prints in a separate file, swap to matte cardstock for that one.',
    y,
    regular,
    9.5,
    MUTED,
  );
  if (isArt) {
    y -= 15;
    const saved = counts.artSheetsSpaced - counts.artSheets;
    drawCentered(
      page,
      `Pieces share cut lines: nine singles a sheet, or a fold beside a single per row. Labels sit in the margins.${saved > 0 ? ` ${saved} sheet${saved === 1 ? '' : 's'} of cardstock saved.` : ''}`,
      y,
      regular,
      9,
      MUTED,
    );
  }

  if (!isArt && counts.ownedCards > 0) {
    y -= 15;
    drawCentered(
      page,
      `Green placeholders = the ${counts.ownedCards} card${counts.ownedCards === 1 ? '' : 's'} already in your collection; gray = still to hunt.`,
      y,
      regular,
      10,
      OWNED_INK,
    );
  }

  y -= 48;
  const steps = isArt
    ? [
        'Print at 100% scale (“Actual size”), NOT “Fit to page”. Matte-coated cardstock holds the ink and slides into a pocket best.',
        'Check the calibration square below: it must measure exactly 1 inch (2.54 cm).',
        'Pieces sit edge to edge, so one straight cut along a dashed line frees two pieces at once; nothing is printed on your artwork, which stops a hair short of every line. Each pocket location is printed in the sheet margin beside its row.',
        'Wide pieces (labelled "fold") share the sheets with the singles. Fold each down the middle of the narrow strip between its two halves, then each half slides into its pocket pair.',
        'Slide each piece into its pocket. Neighboring pieces are gap-compensated, so the picture reads continuous across the dividers.',
      ]
    : [
        'Print at 100% scale (“Actual size”), NOT “Fit to page”. Plain paper is fine, these are backings behind your cards, not display pieces.',
        'Check the calibration square below: it must measure exactly 1 inch (2.54 cm).',
        'Cut along the dashed lines. Pieces print edge to edge: neighbors share a cut line, so one straight cut frees two edges at once.',
        'Slide every piece into its pocket: each placeholder prints its page/row/column. When a real card arrives, its placeholder shows exactly which pocket to swap.',
      ];
  const left = (SHEET_W - GRID_W) / 2 + 24;
  steps.forEach((text, i) => {
    page.drawText(`${i + 1}.`, { x: left, y, size: 11, font: bold, color: INK });
    const lines = wrap(text, regular, 11, GRID_W - 72, 3);
    for (const line of lines) {
      page.drawText(line, { x: left + 20, y, size: 11, font: regular, color: INK });
      y -= 16;
    }
    y -= 8;
  });

  y -= 24;
  const sq = PT;
  page.drawRectangle({ x: SHEET_W / 2 - sq / 2, y: y - sq, width: sq, height: sq, borderColor: INK, borderWidth: 1 });
  drawCentered(page, '1 inch', y - sq / 2 - 4, regular, 9, MUTED);
  drawCentered(page, 'This square must measure exactly 1" × 1" (2.54 cm). If it doesn’t, fix your print scale before cutting.', y - sq - 18, regular, 9, MUTED);

  drawCentered(page, 'michi-maker.com', 40, regular, 9, MUTED);
}

/**
 * The mats file's cover. Mats are placeholders too, but they are what the buyer paid for and they
 * go on paper the plain ones do not, so they get their own file and their own page. The paper
 * advice is the colour's: a black mat is nine near-solid-black cards a sheet, which plain
 * cardstock soaks up and dries grey; a white mat is almost no ink and prints on anything.
 */
function drawMatsCover(page: PDFPage, binderTitle: string, counts: FillCounts, bold: PDFFont, regular: PDFFont) {
  const black = counts.matColor === 'black' || counts.matColor === 'look';
  let y = SHEET_H - 120;
  drawCentered(page, 'Mat fill sheets', y, bold, 26);
  y -= 26;
  drawCentered(page, binderTitle, y, regular, 14, MUTED);
  y -= 16;
  drawCentered(page, 'Instructions for the file "Mats (cardstock)". That file is sheets only, send it to the printer as it is.', y, regular, 9, MUTED);
  y -= 20;
  drawCentered(
    page,
    `${counts.mats} ${counts.matColor === 'look' ? '' : black ? 'black ' : 'white '}mat${counts.mats === 1 ? '' : 's'} · ${counts.matSheets} sheet${counts.matSheets === 1 ? '' : 's'}`,
    y,
    regular,
    11,
    MUTED,
  );
  y -= 20;
  drawCentered(page, black ? 'Print on MATTE PHOTO or PRESENTATION PAPER' : 'Print on WHITE MATTE CARDSTOCK', y, bold, 12, OWNED_INK);
  y -= 15;
  drawCentered(
    page,
    black
      ? counts.matColor === 'look'
        ? '170 to 200 gsm (65 lb cover). These mats carry colour and pictures edge to edge; coated matte paper keeps them sharp and flat.'
        : '170 to 200 gsm (65 lb cover). Plain cardstock soaks the black in and dries grey; coated matte paper keeps it black and flat.'
      : '176 to 216 gsm (65 to 80 lb cover). There is almost no ink on a white mat, so any bright white matte stock prints it well.',
    y,
    regular,
    9.5,
    MUTED,
  );
  y -= 15;
  drawCentered(page, 'Stay under 220 gsm: the mat and the card share one pocket, and a thinner mat cuts cleaner by hand.', y, regular, 9, MUTED);

  y -= 48;
  const steps = [
    `Print at 100% scale (“Actual size”), NOT “Fit to page”.${black ? ' Choose the matte photo media type so the printer lays down enough ink, and let the sheet dry flat before cutting.' : ''}`,
    'Check the calibration square below: it must measure exactly 1 inch (2.54 cm).',
    'Cut along the dashed lines. Mats print edge to edge: neighbors share a cut line, so one straight cut frees two edges at once. Each pocket location is printed in the sheet margin beside its row.',
    'Cut out the dashed window of each mat with a craft knife on a cutting mat. The hole sits at the card’s own art window, so nothing needs lining up.',
    'Slide the real card in behind the mat, both into the one pocket. A full-art card had no mat printed: its whole face is the picture.',
  ];
  const left = (SHEET_W - GRID_W) / 2 + 24;
  steps.forEach((text, i) => {
    page.drawText(`${i + 1}.`, { x: left, y, size: 11, font: bold, color: INK });
    const lines = wrap(text, regular, 11, GRID_W - 72, 3);
    for (const line of lines) {
      page.drawText(line, { x: left + 20, y, size: 11, font: regular, color: INK });
      y -= 16;
    }
    y -= 8;
  });

  y -= 24;
  const sq = PT;
  page.drawRectangle({ x: SHEET_W / 2 - sq / 2, y: y - sq, width: sq, height: sq, borderColor: INK, borderWidth: 1 });
  drawCentered(page, '1 inch', y - sq / 2 - 4, regular, 9, MUTED);
  drawCentered(page, 'This square must measure exactly 1" × 1" (2.54 cm). If it doesn’t, fix your print scale before cutting.', y - sq - 18, regular, 9, MUTED);

  drawCentered(page, 'michi-maker.com', 40, regular, 9, MUTED);
}
