/**
 * MIC-102: the Sets tab on /coverage. The latest released set and the upcoming ones, per game.
 *
 * The list is NOT typed here. tcgscan-data publishes browse/sets-calendar.json from the daily card
 * run (TCGplayer's dates through tcgcsv, plus announced sets with no cards yet), so the dates move
 * without anyone editing this repo. This module only reads that file defensively and picks what to
 * show; it has no react-native import so node --test can load it.
 *
 * Rules (owner via Triage, 2026-12-24):
 * - A placeholder date never shows. The publisher drops the promo groups TCGplayer stamps with the
 *   scrape day; here a date that does not parse, or one more than three years out, is treated as no
 *   date, and a set with neither a date nor an announced label is left out.
 * - Side products (release event cards, art series, bundles, starter decks, promos) never count as
 *   the latest main set, and the upcoming list shows main sets only.
 * - Only an announced season or month is shown when that is all the maker has said ("Spring 2027").
 * - Statuses only, never card counts: an upcoming set with cards out says "Some cards revealed".
 */

export type SetKind = 'main' | 'side';

export interface CalendarSet {
  id: string;
  name: string;
  /** yyyy-mm-dd, or null when no day is announced. */
  date: string | null;
  /** What the maker has said when there is no day, e.g. "Spring 2027". */
  dateLabel?: string;
  kind: SetKind;
  /** At least one card is known. */
  revealed: boolean;
}

export interface SetsCalendar {
  asOf: string;
  games: Record<string, CalendarSet[]>;
}

/** The rows of the tab, in the Features table's order, plus Pokémon Japanese. */
export const CALENDAR_GAMES: readonly { key: string; label: string }[] = [
  { key: 'pokemon', label: 'Pokémon' },
  { key: 'pokemon-ja', label: 'Pokémon (Japanese)' },
  { key: 'onepiece', label: 'One Piece' },
  { key: 'lorcana', label: 'Disney Lorcana' },
  { key: 'riftbound', label: 'Riftbound' },
  { key: 'digimon', label: 'Digimon' },
  { key: 'magic', label: 'Magic: The Gathering' },
  { key: 'yugioh', label: 'Yu-Gi-Oh!' },
  { key: 'cyberpunk', label: 'Cyberpunk TCG' },
];

/** How many upcoming sets a game shows. */
export const UPCOMING_MAX = 3;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function validDay(d: unknown, today: string): string | null {
  if (typeof d !== 'string' || !DAY.test(d)) return null;
  const t = Date.parse(`${d}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== d) return null;
  const limit = Date.parse(`${today}T00:00:00Z`) + 3 * 366 * 86400000;
  if (t > limit || d < '1996-01-01') return null;
  return d;
}

/** One set as published, or null when it cannot be shown honestly. */
export function cleanSet(raw: unknown, today: string): CalendarSet | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim() : '';
  if (!name) return null;
  const date = validDay(r.date, today);
  const dateLabel = typeof r.dateLabel === 'string' && r.dateLabel.trim() ? r.dateLabel.trim() : undefined;
  if (!date && !dateLabel) return null;
  return {
    id: r.id == null ? name : String(r.id),
    name,
    // An announced label wins over a day: the publisher sends both only when the day is a stand-in.
    date: dateLabel ? null : date,
    ...(dateLabel ? { dateLabel } : {}),
    kind: r.kind === 'side' ? 'side' : 'main',
    revealed: r.revealed === true,
  };
}

/** The published file, checked. Anything malformed becomes "no sets" for that game, never a crash. */
export function readCalendar(raw: unknown, today: string): SetsCalendar | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const games: Record<string, CalendarSet[]> = {};
  const src = r.games && typeof r.games === 'object' ? (r.games as Record<string, unknown>) : {};
  for (const [k, list] of Object.entries(src)) {
    games[k] = Array.isArray(list) ? list.map((x) => cleanSet(x, today)).filter((x): x is CalendarSet => !!x) : [];
  }
  return { asOf: typeof r.asOf === 'string' ? r.asOf : '', games };
}

export interface GameSets {
  /** The newest released main set, or null. */
  latest: CalendarSet | null;
  /** Sets not out yet, soonest first: dated ones, then the ones with only an announced label. */
  upcoming: CalendarSet[];
}

export function pickSets(sets: readonly CalendarSet[], today: string): GameSets {
  const released = sets.filter((s) => s.date && s.date <= today && s.kind === 'main');
  released.sort((a, b) => (b.date! < a.date! ? -1 : b.date! > a.date! ? 1 : a.name.localeCompare(b.name)));
  const future = sets.filter((s) => (s.date ? s.date > today : !!s.dateLabel));
  future.sort((a, b) => {
    if (a.date && b.date) return a.date < b.date ? -1 : a.date > b.date ? 1 : a.name.localeCompare(b.name);
    if (a.date) return -1;
    if (b.date) return 1;
    return a.name.localeCompare(b.name);
  });
  // Main sets only: release-event cards, Commander decks and structure decks next to a booster are noise here.
  const upcoming = future.filter((s) => s.kind === 'main').slice(0, UPCOMING_MAX);
  return { latest: released[0] ?? null, upcoming };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Jan 29, 2027", or the announced label. Fixed English month names so web and native agree. */
export function setDateText(s: CalendarSet): string {
  if (s.dateLabel) return s.dateLabel;
  if (!s.date) return '';
  const [y, m, d] = s.date.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

/** Today in UTC as yyyy-mm-dd (the dates are release days, not moments). */
export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}
