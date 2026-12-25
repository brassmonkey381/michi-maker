/**
 * THE ART VIEW: a page that shows its cards as their artwork.
 *
 * Every card on a page is a different frame design, and a page of mixed eras reads as five
 * borders before it reads as five pictures. The art view puts the illustration first. Two views,
 * chosen per page (`binder_pages.art_view`), both approved by the owner on 2026-10-24 from
 * rendered mock-ups (scripts/lab/windowed-stock-card.mjs):
 *
 *   window     Each windowed card is cropped to its ART WINDOW, which is laid at the full width of
 *              a plain black stock card with NO rescaling in either direction and never cropped at
 *              the sides, and under it the card's name, a dex line, and series, set, number,
 *              illustrator and year. A full-art card has no window to cut, so it stays as it is.
 *   connected  The bare windows, edge to edge, no pockets and no gaps, so a page whose cards share
 *              one continuing illustration (Saboteri's city, a Pokémon Center skyline) reads as
 *              that illustration. The sheet needs cells of one shape, so the PAGE picks the cut
 *              (connectedCut): a page whose cards are all full art is cut to the ART INSIDE THE
 *              BORDER, whole, and spaced by the band it lost, so the picture that runs off one
 *              full-art card meets the next (owner, 2026-10-24, the Saboteri promos; see
 *              ART_FULL_GAP_OVER_W); any other page cuts every card to the window, full art
 *              included.
 *
 * ONE WINDOW FOR EVERY ERA was the first cut (2026-10-24); since 2026-10-30 a card's own FRAME CLASS
 * (cardFrame, frames.json from the data server) says where its art is, and the single window below
 * is the fallback for a card with no class. The crop was a single rectangle in fractions of the card, measured on
 * thirteen scans from EX-era promos to Mega Evolution: the inner edge of the art sits at x 6.9–8.6%
 * and 91.7–93.3%, y 8.9–10.3% and 46.2–50%, and this is the intersection. It trims up to two
 * percent of art from the widest windows and never shows frame, and one window is what makes the
 * connected sheet line up. A per-set table could claw back the trim; the evolution-stage tab sits
 * inside every modern window and is kept. Cards whose art is neither windowed nor full (V, ex,
 * Radiant, Gold Star) are cut like a windowed card, which is the known gap.
 *
 * PURE: no react-native, so `node --test` reaches all of it.
 */
import type { CatalogCard } from '../lib/catalog.ts';
import { dexNumber, speciesOf } from './collectorBinders.ts';

export type ArtView = 'window' | 'connected';

export const ART_VIEWS: { id: ArtView | 'card'; label: string; blurb: string }[] = [
  { id: 'card', label: 'Full card', blurb: 'The card as it is, frame and all.' },
  { id: 'window', label: 'Art window', blurb: 'The illustration on a plain stock card with the name, set and number.' },
  { id: 'connected', label: 'Connected art', blurb: 'The illustrations edge to edge, for cards that share one picture.' },
];

/** Whatever the column holds, as a view or nothing. An unknown value is the plain page. */
export function normalizeArtView(raw: unknown): ArtView | undefined {
  return raw === 'window' || raw === 'connected' ? raw : undefined;
}

/**
 * THE ART VIEW AT THREE LEVELS (owner, 2026-10-27: "binders need a binder wide setting for art
 * view / mats; it's annoying to alter at each page; make it editable at the pocket level and
 * multi-select pocket level too, like sleeves"). The binder says what every page shows
 * (PageStyle.artView), a page can say otherwise (DemoPage.artView), a pocket can say otherwise
 * again (DemoSlot.artView). A stored 'card' is the full card SAID OUT LOUD, so a page can be plain
 * inside a windowed binder and a pocket can stay a whole card on a windowed page. Absent or null
 * is "whatever the layer above says". Connected art is a page's shape (the sheet has no pockets),
 * so a pocket may choose only the full card or the art window, and a connected page overrides
 * its pockets. Mirrors resolveWear for sleeves.
 */
export type ArtViewSetting = ArtView | 'card';

/** What a pocket may say for itself: the full card or the art window, never connected. */
export type PocketArtView = 'card' | 'window';

export function normalizeArtViewSetting(raw: unknown): ArtViewSetting | undefined {
  return raw === 'window' || raw === 'connected' || raw === 'card' ? raw : undefined;
}

export function normalizePocketArtView(raw: unknown): PocketArtView | undefined {
  return raw === 'window' || raw === 'card' ? raw : undefined;
}

/** Pocket, then page, then binder: the first layer that says something wins; 'card' wins with the full card. */
export function resolveArtView(...layers: (ArtViewSetting | null | undefined)[]): ArtView | undefined {
  for (const layer of layers) {
    if (layer === 'card') return undefined;
    if (layer) return layer;
  }
  return undefined;
}

/** A page's choices: hand it up to the binder, or one of the views. */
export const PAGE_ART_VIEWS: { id: ArtViewSetting | 'inherit'; label: string; blurb: string }[] = [
  { id: 'inherit', label: 'Use binder\u2019s', blurb: 'Whatever the binder shows on every page.' },
  ...ART_VIEWS,
];

/** A pocket's choices: hand it up to the page, the full card, or the art window. */
export const POCKET_ART_VIEWS: { id: PocketArtView | 'inherit'; label: string; blurb: string }[] = [
  { id: 'inherit', label: 'Use page\u2019s', blurb: 'Whatever the page shows.' },
  { id: 'card', label: 'Full card', blurb: 'The card as it is, frame and all.' },
  { id: 'window', label: 'Art window', blurb: 'The illustration on a plain stock card with the name, set and number.' },
];

/** A rectangle in fractions of the card image: left, top, right, bottom. */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * THE FRAME CLASSES (docs/ART-FRAMES-HANDOFF.md; data-science measured, tcgscan-data publishes).
 * Every card the pipeline has classified carries `CatalogCard.frame`, a class id such as
 * `pk-sv-pokemon`, and `frames.json` beside the catalogue maps each class to its rectangle:
 *
 *   window  the art inside a printed frame: cut to the frame's inner edge
 *   bleed   the art runs to the card edge and on behind the attack text (V, VMAX, GX, EX, ex):
 *           cut at the weakness bar, where the art ends (owner, 2026-10-29)
 *   full    the art is the whole card inside a border: cut inside the border
 *
 * Rectangles are in the card's printed orientation. The one landscape class (pk-break) never
 * joins a portrait sheet. 133 classes on 2026-10-30, Pokémon only; ART_WINDOW below stays the
 * fallback for a card with no class, so nothing breaks while the table fills.
 */
export type FrameKind = 'window' | 'bleed' | 'full';

/** What the cut needs to know about a card: its class, and the full-art flag and kind behind it. */
export type ArtCardLike = Partial<Pick<CatalogCard, 'fullArt' | 'fullArtKind'>> & { frame?: string };

export interface FrameClass extends Rect {
  kind: FrameKind;
  orientation: 'portrait' | 'landscape';
}

export type FrameTable = Readonly<Record<string, FrameClass>>;

const frac = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

/** frames.json as fetched, kept only where every field is sane: a bad row falls back, never throws. */
export function normalizeFrames(raw: unknown): FrameTable {
  const out: Record<string, FrameClass> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue;
    const f = v as Record<string, unknown>;
    const kind = f.kind === 'window' || f.kind === 'bleed' || f.kind === 'full' ? f.kind : null;
    const orientation = f.orientation === 'landscape' ? 'landscape' : f.orientation === 'portrait' ? 'portrait' : null;
    if (!kind || !orientation) continue;
    if (!frac(f.x0) || !frac(f.y0) || !frac(f.x1) || !frac(f.y1) || f.x1 <= f.x0 || f.y1 <= f.y0) continue;
    out[id] = { kind, orientation, x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1 };
  }
  return out;
}

/** The art window as fractions of the card: left, top, right, bottom. The fallback for a card with no class. */
export const ART_WINDOW: Rect = { x0: 0.086, y0: 0.103, x1: 0.917, y1: 0.462 };

/** Card box aspect, height over width. The same 88/63 as binderLayout, kept here so this stays pure. */
const CARD_H_OVER_W = 88 / 63;

/** A rectangle's height over its width, on the card's own proportions. */
export function rectAspect(r: Rect): number {
  return ((r.y1 - r.y0) * CARD_H_OVER_W) / (r.x1 - r.x0);
}

/** The window's height over its width, on the card's own proportions. */
export const ART_WINDOW_H_OVER_W = rectAspect(ART_WINDOW);

/**
 * Where to draw the whole card picture so that `rect` fills a box `boxW` wide: the picture's
 * size, and its offset from the box's top-left (negative, since the rectangle is inside it). The
 * renderer clips to the box. One place for the arithmetic, so a stock card and a connected cell
 * cut the same way. The picture keeps the card's proportions: no rescaling in one direction only.
 */
export function placement(boxW: number, rect: Rect): { width: number; height: number; left: number; top: number } {
  const width = boxW / (rect.x1 - rect.x0);
  const height = width * CARD_H_OVER_W;
  return { width, height, left: -rect.x0 * width, top: -rect.y0 * height };
}

/**
 * placement() for a box taller than the rectangle (the Gallery look, MIC-108): the rectangle fills
 * the box's height and is cut evenly at both sides, so the art grows without showing the card
 * around it. A box no taller than the rectangle is placement() exactly.
 */
export function coverPlacement(boxW: number, boxH: number, rect: Rect): { width: number; height: number; left: number; top: number } {
  const rw = rect.x1 - rect.x0;
  const rh = rect.y1 - rect.y0;
  const width = Math.max(boxW / rw, boxH / (rh * CARD_H_OVER_W));
  const height = width * CARD_H_OVER_W;
  return { width, height, left: -rect.x0 * width - (rw * width - boxW) / 2, top: -rect.y0 * height - (rh * height - boxH) / 2 };
}

/**
 * THE GALLERY WINDOW (MIC-108, owner 2026-12-25: "too sparse"): the art box's height over its
 * width. Taller than the art window (0.6), so the art takes the room the table left, and cut at
 * the sides no further than two thirds of the illustration's width.
 */
export const GALLERY_ASPECT = 0.9;

/** The art box's height over width on a stock card: the rectangle's own, or Gallery's when taller. */
export function stockWindowAspect(rect: Rect, compact: boolean): number {
  const a = rectAspect(rect);
  return compact ? Math.max(a, GALLERY_ASPECT) : a;
}

/**
 * FACTS EVERY CARD SHARES (MIC-108 step 3): the row labels whose value is the same on every stock
 * card of the page (a page of one set shares Series, Set and Released). Needs two cards or more.
 */
export function sharedLabels(cards: readonly (readonly { label: string; value: string }[])[]): Set<string> {
  const out = new Set<string>();
  if (cards.length < 2) return out;
  for (const r of cards[0]) if (cards.every((c) => c.some((x) => x.label === r.label && x.value === r.value))) out.add(r.label);
  return out;
}

/**
 * The art box for a page that shows its shared facts once: as tall as the card leaves room for,
 * with the name and `rowsLeft` table rows under it (StockCard's measures, in 300ths of the width),
 * never shorter than the rectangle and never taller than Gallery's.
 */
export function onceAspect(rect: Rect, w: number, h: number, rowsLeft: number): number {
  const u = w / 300;
  const margin = Math.round(w * 0.07);
  const ww = Math.max(1, w - margin * 2);
  const room = h - margin - (38 + 18 + 14) * u - 24 * u - rowsLeft * 24 * u;
  return Math.min(GALLERY_ASPECT, Math.max(rectAspect(rect), room / ww));
}

/** Gallery's one small line under the name: "Surging Sparks · 078/191", from the rows it shows. */
export function galleryLine(rows: readonly { label: string; value: string }[]): string {
  return rows
    .filter((r) => r.label === 'Set' || r.label === 'Number')
    .map((r) => r.value)
    .join(' \u00b7 ');
}

/** placement() for the art window, or for a card's own rectangle when it has one. */
export function windowPlacement(boxW: number, rect: Rect = ART_WINDOW): { width: number; height: number; left: number; top: number } {
  return placement(boxW, rect);
}

/**
 * THE BORDER OF A FULL-ART CARD, as fractions of the card: the silver band and the rounded corners.
 * Measured on all 34 Saboteri promo scans: the band's median is 4.1% on the left, 3.6% on the
 * right (the scans sit a little to one side) and 2.7% top and bottom, and the cut is half a
 * percent inside that, because the scans vary by a pixel or two and a hairline of band at a seam
 * reads as a crack through the picture (owner, 2026-10-24: "slightly off"). The fallback for a
 * full-art card with no class (pk-full and its set splits carry their own measured border).
 */
export const ART_FULL_TRIM = { left: 0.047, right: 0.042, top: 0.033, bottom: 0.033 } as const;

/** The same border as a rectangle. */
export const ART_FULL_RECT: Rect = { x0: ART_FULL_TRIM.left, y0: ART_FULL_TRIM.top, x1: 1 - ART_FULL_TRIM.right, y1: 1 - ART_FULL_TRIM.bottom };

/**
 * THE ART CONTINUES ACROSS THE BANDS (owner, 2026-10-24: "maybe they are meant to connect with
 * some space between the cards"). Saboteri drew the connecting promos to meet with the cards
 * butted whole, silver band against silver band, so the picture jumps the two bands. Cut inside
 * the band and butted, the arts sat a band's width too close and the roads and waves broke at
 * every seam; spaced by exactly the band they lost, they run straight across. This is that
 * space as a share of the ART's width, the gap a connected full-art sheet leaves between cells.
 * Vertically the bands are a hair narrower; the same gap is used and the difference is under a
 * pixel at any pocket size.
 */
export function bandGapOverW(r: Rect): number {
  return (r.x0 + (1 - r.x1)) / (r.x1 - r.x0);
}
export const ART_FULL_GAP_OVER_W = bandGapOverW(ART_FULL_RECT);

/** The trimmed full-art card's height over its width. */
export const ART_FULL_H_OVER_W = rectAspect(ART_FULL_RECT);

/** As windowPlacement, for the art inside a full-art card's border. */
export function fullArtPlacement(boxW: number): { width: number; height: number; left: number; top: number } {
  return placement(boxW, ART_FULL_RECT);
}

/**
 * A CARD'S OWN CUT: its frame class when the table knows it, else the measured full-art border
 * when the catalogue calls it full art, else the art window. `kind` is what the stock card reads:
 * a `full` card has no window to cut and is shown whole; a `window` or `bleed` card is cut and
 * set on the stock card. A landscape class comes back as it is; callers that lay portrait cells
 * (the connected sheet) check `orientation` and leave it out.
 */
export function cardFrame(
  card: ArtCardLike | undefined,
  frames: FrameTable | null | undefined,
): FrameClass {
  const own = card?.frame && frames ? frames[card.frame] : undefined;
  if (own) return own;
  if (isFullArtCard(card)) return { kind: 'full', orientation: 'portrait', ...ART_FULL_RECT };
  return { kind: 'window', orientation: 'portrait', ...ART_WINDOW };
}

/**
 * HOW A SHEET CUTS ITS CARDS: one rectangle for every cell, its aspect, and the gap between cells
 * as a share of the cell's width (the bands a full-art sheet lost, nothing otherwise). The same
 * object drives the grid, the puzzle, and the printed mats, so they cannot disagree.
 */
export interface SheetCut {
  kind: FrameKind;
  rect: Rect;
  aspect: number;
  gapOverW: number;
}

export function cutFor(rect: Rect, kind: FrameKind): SheetCut {
  return { kind, rect, aspect: rectAspect(rect), gapOverW: kind === 'full' ? bandGapOverW(rect) : 0 };
}

/** The two cuts every page could make before the frame table: the fallback window and the Saboteri border. */
export const WINDOW_CUT: SheetCut = cutFor(ART_WINDOW, 'window');
export const FULL_CUT: SheetCut = cutFor(ART_FULL_RECT, 'full');

/** The largest rectangle inside all of them. */
export function intersect(rects: readonly Rect[]): Rect {
  // Always a plain rectangle, never one of the inputs (a FrameClass carries more keys than a Rect).
  return rects.reduce<Rect>((a, r) => ({ x0: Math.max(a.x0, r.x0), y0: Math.max(a.y0, r.y0), x1: Math.min(a.x1, r.x1), y1: Math.min(a.y1, r.y1) }), { x0: 0, y0: 0, x1: 1, y1: 1 });
}

/**
 * The cut a connected page uses, from the cards on it (docs/ART-FRAMES-HANDOFF.md "Connected art
 * with different windows"). Every known portrait card contributes its own rectangle (cardFrame):
 * one class on the page, the common case for cards drawn to connect, cuts its exact rectangle;
 * mixed classes cut to the intersection, which on a mixed Pokémon page trims under 3 percent of
 * art and never shows frame. The sheet is `full` (spaced by the bands) only when every card is;
 * a mix of full and windowed cards is cut to the windows, where the art of the full card is.
 * Landscape classes are left out of the sum. A page the catalogue has not resolved yet, or an
 * empty page, is the fallback window, so the sheet never jumps from full to window as the
 * catalogue loads a page of windowed cards; it jumps the other way at most once.
 */
export function connectedCut(
  cards: (ArtCardLike | undefined)[],
  frames?: FrameTable | null,
): SheetCut {
  const known = cards
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => cardFrame(c, frames))
    .filter((f) => f.orientation === 'portrait');
  if (known.length === 0) return WINDOW_CUT;
  const rect = intersect(known);
  if (known.every((f) => f.kind === 'full')) return cutFor(rect, 'full');
  return cutFor(rect, known.every((f) => f.kind === 'bleed') ? 'bleed' : 'window');
}

/** The cell's height over its width for a cut. */
export function connectedCellAspect(cut: SheetCut): number {
  return cut.aspect;
}

/**
 * A card with no window to cut. The catalogue's own flag first (the Full art filter's), then the
 * pipeline's kind for cards the flag has not assessed, exactly as the arranger reads it
 * (arrange.ts artClassOf). cardFrame() consults the frame table first and this second.
 */
export function isFullArtCard(card: ArtCardLike | undefined): boolean {
  if (!card) return false;
  if (card.fullArt === true) return true;
  return /^(special_illustration_rare|illustration_rare|named_full_art|measured|double_rare)$/.test(card.fullArtKind ?? '');
}

/** What the stock card says under the window. Blank fields are left out, so a row never reads "SET". */
export interface StockCardText {
  name: string;
  /** "160 HP", for the right side of the name line; '' for a card without HP. */
  hp: string;
  /** The rarity as the catalogue names it, under the HP; '' when unknown. */
  rarity: string;
  rows: { label: string; value: string }[];
  /** The dex number, three digits, for the faint watermark in the card's bottom corner; '' when unknown. */
  dex: string;
}

export function stockCardText(card: Pick<CatalogCard, 'name' | 'seriesId' | 'setName' | 'number' | 'illustrator' | 'releaseDate'> & Partial<Pick<CatalogCard, 'hp' | 'rarity'>> | undefined, fallbackName = ''): StockCardText {
  if (!card) return { name: fallbackName, hp: '', rarity: '', rows: [], dex: '' };
  // The approved mock-up (scripts/lab/windowed-stock-card.mjs) set the dex number large and faint
  // in the bottom corner. The number comes from the species the card is a card of. The "No. 093 ·
  // Ghost · Stage 1" line under the name was dropped on 2026-11-03 (owner): HP and rarity took the
  // name line's right side instead.
  const n = dexNumber(speciesOf(card.name));
  const dex = n > 0 ? String(n).padStart(3, '0') : '';
  const rows = [
    ['Series', card.seriesId],
    ['Set', card.setName],
    ['Number', card.number],
    ['Illustrator', card.illustrator],
    ['Released', releasedLabel(card.releaseDate)],
  ]
    .filter(([, v]) => !!v)
    .map(([label, value]) => ({ label, value }));
  return { name: card.name || fallbackName, hp: card.hp ? `${card.hp} HP` : '', rarity: card.rarity ?? '', rows, dex };
}

/** The smallest a stock card's name is set before it is cut with "...": 65% of its size. */
export const NAME_MIN_SCALE = 0.65;

/**
 * HOW THE STOCK CARD SETS ITS NAME (owner, 2026-12-25, MIC-107). `nameW` and `cornerW` are the
 * name's and the HP-over-rarity corner's natural widths at full size, `room` the width under the
 * window, `gap` the space between them. A name that fits beside the corner stays there. One that
 * does not takes the whole line, and the HP and rarity go on one small line under it. A name too
 * long even for the whole line shrinks to fit, down to NAME_MIN_SCALE, and only then is cut.
 * Shared by the app (ArtViewCard), the share picture (api/og-image-binder.js copies it) and the
 * printed mats (placeholderPdf.ts).
 */
export function nameFit(nameW: number, cornerW: number, room: number, gap: number): { stacked: boolean; scale: number } {
  if (!(nameW > 0) || !(room > 0)) return { stacked: false, scale: 1 };
  // 3% short of the room: type does not scale exactly, and a name set to the pixel runs over.
  const scale = nameW <= room ? 1 : Math.max(NAME_MIN_SCALE, (room / nameW) * 0.97);
  if (!(cornerW > 0)) return { stacked: false, scale };
  if (nameW + gap + cornerW <= room * 0.97) return { stacked: false, scale: 1 };
  return { stacked: true, scale };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Aug 2019" from "2019-08-02"; the year alone when the month is missing; '' when there is no date. */
export function releasedLabel(releaseDate: string | undefined): string {
  if (!releaseDate) return '';
  const m = /^(\d{4})(?:-(\d{2}))?/.exec(releaseDate);
  if (!m) return releaseDate;
  const month = m[2] ? MONTHS[Number(m[2]) - 1] : undefined;
  return month ? `${month} ${m[1]}` : m[1];
}
