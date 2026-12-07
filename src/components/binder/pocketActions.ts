/**
 * ONE ACTION LIST FOR A PICKED POCKET (MIC-086 D4, behind ?dev=1). The desktop pop-over
 * (PocketPopover) and the phone sheet (PhonePocketSheet) draw the same verbs in the same order
 * with the same words, so the two never drift. Each surface keeps its own layout: the pop-over
 * puts Remove on its own row under a rule, the phone sheet keeps it as the grid's last tile.
 *
 * "My card" wears one fixed glyph; owning a copy adds a ✓ corner badge instead of swapping the
 * glyph for a checkbox, so the tile reads as the same button in both states.
 */
import { flag } from '@/lib/flags';

/** MIC-017: with the hand on, the old tray is the hand. One word on every surface. */
const TRAY_NOUN = flag('editor-hand') ? 'hand' : 'tray';

export type PocketAction = {
  key: string;
  glyph: string;
  word: string;
  label?: string;
  onPress: () => void;
  /** The accent tile (Fill page). */
  hot?: boolean;
  /** The danger tile (Remove). */
  danger?: boolean;
  /** A ✓ corner badge on the tile (My card, when you own a copy). */
  badge?: boolean;
};

export type PocketActionHandlers = {
  onReplace?: () => void;
  onEditArt?: () => void;
  onAutoFill?: () => void;
  onSimilar?: () => void;
  onColors?: () => void;
  onMove?: () => void;
  onToTray?: () => void;
  onDuplicate?: () => void;
  onPickCopy?: () => void;
  hasCopy?: boolean;
  onStyle?: () => void;
  onSplit?: () => void;
  onRemove?: () => void;
};

/** The picked pocket's actions, in the order a person reaches for them; absent handlers drop out. */
export function pocketActions(art: boolean, h: PocketActionHandlers, opts: { withRemove: boolean }): PocketAction[] {
  const out: PocketAction[] = [];
  const push = (a: PocketAction | null | undefined | false) => {
    if (a) out.push(a);
  };
  push(h.onAutoFill && { key: 'fill', glyph: '✦', word: 'Fill page', label: 'Fill page: build the page around this card', onPress: h.onAutoFill, hot: true });
  push(h.onSimilar && { key: 'similar', glyph: '≈', word: 'Similar', label: 'Cards like this one', onPress: h.onSimilar });
  push(h.onColors && { key: 'colors', glyph: '◐', word: 'Colors', label: 'Cards in this one’s colours', onPress: h.onColors });
  push(h.onReplace && { key: 'replace', glyph: '⟳', word: 'Replace', onPress: h.onReplace });
  push(h.onEditArt && { key: 'edit', glyph: '✎', word: 'Edit', label: 'Edit this picture: zoom, rotate, flip, cut', onPress: h.onEditArt });
  push(h.onMove && { key: 'move', glyph: '⇄', word: 'Move', label: 'Move to any pocket on any page', onPress: h.onMove });
  push(h.onToTray && { key: 'tray', glyph: '▭', word: `To ${TRAY_NOUN}`, label: `Send this card to the ${TRAY_NOUN}`, onPress: h.onToTray });
  push(h.onDuplicate && { key: 'dup', glyph: '⧉', word: 'Duplicate', onPress: h.onDuplicate });
  push(
    h.onPickCopy && {
      key: 'mine',
      glyph: '◇',
      word: 'My card',
      label: h.hasCopy ? 'My card: one of yours, change which copy' : 'My card: pick which of your copies this is',
      onPress: h.onPickCopy,
      badge: !!h.hasCopy,
    },
  );
  push(h.onStyle && { key: 'style', glyph: '▢', word: art ? 'Backing' : 'Sleeve', onPress: h.onStyle });
  push(h.onSplit && { key: 'split', glyph: '⊞', word: 'Split', label: 'Split this picture into its pockets', onPress: h.onSplit });
  if (opts.withRemove) push(h.onRemove && { key: 'remove', glyph: '✕', word: 'Remove', label: 'Remove from this pocket', onPress: h.onRemove, danger: true });
  return out;
}
