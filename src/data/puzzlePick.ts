/**
 * THE DAILY PUZZLE'S STRICTER FIT RULES (MIC-136, owner 2026-12-31: a "dancing and festive" page
 * carried three Ogerpon mask cards, "the mask cards don't even have limbs for dancing!", and no card
 * showed a festival). scripts/puzzles/fill-queue.mjs deals the pages; these are the rules it applies,
 * kept here so they are tested.
 *
 *   1. ONE CARD PER POKEMON: three different Ogerpon prints passed the reprint check (MIC-096), which
 *      only catches the same artwork. A page now takes the best card of each Pokemon (or trainer, or
 *      stadium) by base name.
 *   2. A HOLIDAY MOOD OR ACTION WORD ("festive", "dancing") counts only when it is the card's FIRST tag
 *      of its kind AND a scene: or object: tag on the card backs it (a festival, a stage, confetti).
 *      Cards carry only a few action: tags, so "dancing" in third place used to score half marks; the
 *      tagger also reads printed text, and Ogerpon's attack is called "Teal Dance".
 *   3. NO FOIL SPARKLE: a Scarlet & Violet ex card (frame pk-sv-ex, where the Tera crystal foil lives)
 *      never counts for a sparkle-type word; the glitter is the card stock, not the picture.
 *   4. A PAIR NEEDS ROOM: fewer than MIN_QUALIFYING different Pokemon that show both words, and the
 *      pair is not dealt at all (sign + trees and bridge + ocean had five each).
 */

/** Fewer different Pokemon than this showing both words, and the pair is skipped. */
export const MIN_QUALIFYING = 14;

/** The words a card's foil can fake. */
export const SPARKLE_WORDS: readonly string[] = ['sparkles', 'glitter', 'shine', 'shimmer', 'stars'];

/** The frame of Scarlet & Violet ex cards, the ones printed with Tera crystal foil. */
export const FOIL_FRAMES: readonly string[] = ['pk-sv-ex'];

/**
 * What in the picture has to back a holiday's mood or action word. A word with no entry here is
 * never backed, so it never counts: add it here when it joins SPECIAL_WORDS as a mood or action.
 */
export const SPECIAL_BACKING: Readonly<Record<string, readonly string[]>> = {
  festive: ['festival', 'confetti', 'lantern', 'lanterns', 'fireworks', 'balloons', 'decorations', 'streamers', 'parade', 'party', 'banners', 'garland', 'lights'],
  celebrating: ['confetti', 'fireworks', 'balloons', 'party', 'festival', 'cake', 'streamers', 'parade', 'trophy'],
  dancing: ['stage', 'festival', 'party', 'ballroom', 'crowd', 'music', 'spotlight', 'confetti', 'parade'],
  eerie: ['graveyard', 'ghosts', 'fog', 'mist', 'ruins', 'candles', 'moon', 'night', 'darkness', 'cave'],
  cozy: ['fireplace', 'blanket', 'house', 'room', 'bed', 'cup', 'snow', 'cabin', 'kitchen', 'lamp'],
  tender: ['heart', 'hearts', 'flowers', 'petals'],
};

const SUFFIXES = /\s+(ex|EX|GX|V|VMAX|VSTAR|V-UNION|BREAK|LV\.X|Lv\.X|Prime|LEGEND|Star|☆|δ|◇|\(Prism Star\))$/;
const PREFIXES = /^(Mega|M|Radiant|Shining|Dark|Light|Alolan|Galarian|Hisuian|Paldean|Origin Forme|Black|White|Ancient|Future|Shadow|Crystal)\s+/;

/**
 * The Pokemon (or trainer, stadium, item) a card is OF, so two prints of one count once.
 * "Teal Mask Ogerpon ex" -> "Ogerpon", "Misty's Psyduck" -> "Psyduck", "Pikachu (Full Art)" ->
 * "Pikachu", "Professor's Research [Professor Elm]" -> "Professor's Research". A tag team
 * ("Pheromosa & Buzzwole GX") stays the pair it is.
 */
export function baseName(name: string): string {
  let n = String(name ?? '').trim();
  n = n.replace(/\s*\[[^\]]*\]\s*/g, ' ').replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  n = n.replace(/^[\w.\- ]+\sMask\s+/, '');
  // A trainer's Pokemon ("Misty's Psyduck"), not a card named for its owner ("Professor's Research").
  if (!/^Professor's\s/.test(n)) n = n.replace(/^[A-Z][\w.\-]*'s\s+(?=[A-Z])/, '');
  for (let i = 0; i < 4; i++) {
    const next = n.replace(SUFFIXES, '').replace(PREFIXES, '').trim();
    if (next === n) break;
    n = next;
  }
  return n.toLowerCase();
}

/** The first card of each Pokemon, in the order given (best first). */
export function onePerPokemon<T extends { name: string }>(cards: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const c of cards) {
    const k = baseName(c.name);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}

/**
 * The weight a holiday mood or action word earns on a card: 1 when `ns:word` is the first tag of its
 * kind and a scene: or object: tag from SPECIAL_BACKING[word] is on the card, else 0.
 */
export function specialWeight(tags: readonly string[], word: string, ns: string): number {
  const own = tags.filter((t) => t.startsWith(`${ns}:`));
  if (own[0] !== `${ns}:${word}`) return 0;
  const backing = SPECIAL_BACKING[word] ?? [];
  return tags.some((t) => (t.startsWith('scene:') || t.startsWith('object:')) && backing.includes(t.slice(t.indexOf(':') + 1))) ? 1 : 0;
}

/** True when this card's sparkle could be the foil, not the picture. */
export function foilOnly(frame: string | null | undefined, word: string): boolean {
  return SPARKLE_WORDS.includes(word) && FOIL_FRAMES.includes(String(frame ?? ''));
}
