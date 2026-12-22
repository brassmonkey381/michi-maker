/**
 * SAME ART, FOR THE DAILY PUZZLE (MIC-096). A puzzle page shows nine pictures, and two prints of one
 * picture on the same page read as a mistake: Brian, 2026-12-22, on a page with two Suicune 026/094,
 * one EB Games and one GameStop, "replace any DUPLICATE card arts".
 *
 * Two catalogue cards are the same art when EITHER
 *  1. they share a base name (the name with its "(...)" notes taken off), a collector number and HP,
 *     and their illustrators do not disagree. Two different Sableye are both 22/100, 60 HP (EX
 *     Sandstorm, Hajime Kusajima; EX Crystal Guardians, Yukiko Baba). A print with no illustrator
 *     on file joins the group only when the others name exactly one illustrator.
 *     Store stamps, Cosmos holo blister prints, deck and prize-pack reprints all keep the number of
 *     the card they copy: Suicune 026/094 is in Phantasmal Flames and three times in Miscellaneous
 *     Cards & Products. A card with no number is never grouped this way.
 *  2. the data server's `alternates` table puts them in one printing group (the recogniser's own
 *     list of prints that look alike), which catches reprints that changed number.
 * Pure: the callers fetch the cards and the alternates pairs.
 */
export interface ArtCard {
  id: string;
  name: string;
  number?: string | null;
  hp?: number | string | null;
  illustrator?: string | null;
}

/** "Shibuzoh." and "shibuzoh" are one illustrator; blank is unknown. */
export const normIllustrator = (s: string | null | undefined): string => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** "Suicune (Cosmos Holo) (Gamestop Exclusive)" -> "suicune". */
export function baseName(name: string): string {
  let s = name.trim();
  for (let i = 0; i < 5 && /\s*\([^()]*\)\s*$/.test(s); i++) s = s.replace(/\s*\([^()]*\)\s*$/, '');
  return s.toLowerCase().replace(/\s+/g, ' ');
}

/** "026/094" and "26/94" are one number; "SV022" and "sv22" too. Empty stays empty. */
export function normNumber(n: string | null | undefined): string {
  return (n ?? '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .split('/')
    .map((part) => part.replace(/^([a-z]*)0+(?=\d)/, '$1'))
    .join('/');
}

/** The rule-1 key, or null when the card has no number to match on. */
export function printKey(c: ArtCard): string | null {
  const num = normNumber(c.number);
  if (!num) return null;
  return `${baseName(c.name)}|${num}|${c.hp ?? ''}`;
}

/**
 * One group id per card: cards that share art share an id. `alternates` is [canonical, member]
 * pairs; a pair whose ids are not among `cards` still links two that are (through the canonical).
 */
export function artGroups(cards: ArtCard[], alternates: readonly (readonly [string, string])[] = []): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    let y = x;
    while (y !== r) { const n = parent.get(y)!; parent.set(y, r); y = n; }
    return r;
  };
  const join = (a: string, b: string) => {
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  };
  // Which illustrators each print key names, so an unknown one can join only an unambiguous group.
  const named = new Map<string, Set<string>>();
  for (const c of cards) {
    const k = printKey(c), who = normIllustrator(c.illustrator);
    if (k && who) named.set(k, (named.get(k) ?? new Set()).add(who));
  }
  for (const c of cards) {
    if (!parent.has(c.id)) parent.set(c.id, c.id);
    const k = printKey(c);
    if (!k) continue;
    const who = normIllustrator(c.illustrator), all = named.get(k);
    if (who) join(c.id, `print:${k}|${who}`);
    else if (!all || all.size === 0) join(c.id, `print:${k}|`);
    else if (all.size === 1) join(c.id, `print:${k}|${[...all][0]}`);
  }
  for (const [canon, member] of alternates) {
    join(`alt:${canon}`, member);
    join(`alt:${canon}`, canon);
  }
  const out = new Map<string, string>();
  for (const c of cards) out.set(c.id, find(c.id));
  return out;
}

/**
 * The first `n` cards in order whose art is not already taken, plus the ids it passed over.
 * `taken` are groups already shown elsewhere on the page (a fix keeps the cards it does not touch).
 */
export function pickDistinctArt<T extends { id: string }>(
  ordered: T[], n: number, groupOf: (id: string) => string, taken: Iterable<string> = [],
): { picked: T[]; skipped: string[] } {
  const seen = new Set(taken);
  const picked: T[] = [], skipped: string[] = [];
  for (const c of ordered) {
    if (picked.length >= n) break;
    const g = groupOf(c.id);
    if (seen.has(g)) { skipped.push(c.id); continue; }
    seen.add(g);
    picked.push(c);
  }
  return { picked, skipped };
}

/**
 * The positions on a page that repeat an earlier card's art (the first of each group stays).
 * [] when every picture is different.
 */
export function duplicatePositions(ids: string[], groupOf: (id: string) => string): number[] {
  const seen = new Set<string>(), out: number[] = [];
  ids.forEach((id, i) => {
    const g = groupOf(id);
    if (seen.has(g)) out.push(i); else seen.add(g);
  });
  return out;
}

/** A pocket as the fix script reads it: its own id (a binder_slots uuid) and the card in it. */
export interface PocketRef {
  id: string;
  card_id: string;
  page_id: string;
  row_index: number;
  col_index: number;
}

/**
 * Which pocket on the puzzle page swaps with which spare pocket. `page` is the puzzle page's pockets
 * in reading order; `spares` the spare pages' pockets in page order. Each repeat (not the first
 * print of a picture) pairs with the first spare whose picture is not on the page yet. Both sides
 * are the POCKETS themselves, so the ids are binder_slots ids, never card ids (the first apply on
 * 2026-12-22 sent a card id as a pocket id and was refused).
 */
export function planArtSwaps<P extends PocketRef>(
  page: P[], spares: P[], groupOf: (cardId: string) => string,
): { swaps: { repeat: P; spare: P }[]; short: number } {
  const cardIds = page.map((p) => String(p.card_id));
  const dup = duplicatePositions(cardIds, groupOf);
  const seen = new Set(cardIds.filter((_, i) => !dup.includes(i)).map(groupOf));
  const swaps: { repeat: P; spare: P }[] = [];
  let next = 0;
  for (const i of dup) {
    while (next < spares.length && seen.has(groupOf(String(spares[next].card_id)))) next++;
    if (next >= spares.length) break;
    const spare = spares[next++];
    seen.add(groupOf(String(spare.card_id)));
    swaps.push({ repeat: page[i], spare });
  }
  return { swaps, short: dup.length - swaps.length };
}
