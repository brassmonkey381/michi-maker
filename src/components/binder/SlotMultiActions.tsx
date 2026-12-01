/**
 * The bulk-action modal for a multi-selection of pockets (Ctrl/Cmd-click several pockets in the
 * editor, then release the modifier). Offers the actions that make sense across many pockets —
 * duplicate each into the next free pocket, or clear them all. Cancel just drops the selection.
 */
import { Modal, Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { FontSize, Palette, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { ActionRows, type ActionRow } from '@/components/ui/modal/parts/B';
import { flag } from '@/lib/flags';

/** MIC-086 ('dev'): the same actions, in the same order, as rows on the one modal shell. */
const MODAL_SHELL = flag('modal-shell');

export function SlotMultiActions({
  count,
  onDuplicate,
  onRemove,
  onFindSimilar,
  onAddToBinder,
  onMerge,
  mergeHint,
  onStyle,
  onClose,
  shell = MODAL_SHELL,
}: {
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
  count: number;
  /** Sleeves and art backings for every selected pocket at once (owner, 2026-10-25). */
  onStyle?: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
  /** Two neighbouring pieces of one picture: join them into one pocket (see data/sliceMerge). */
  onMerge?: () => void;
  /** Why two selected art pieces cannot be merged, shown in place of the button. */
  mergeHint?: string;
  /** Provided only when similarity search is available and ≥1 card is selected — shows a
   *  "Find similar to all" action that opens the card browse seeded with the selection. */
  onFindSimilar?: () => void;
  /** Copy the selected cards into ANOTHER binder (provided when ≥1 card is selected). */
  onAddToBinder?: () => void;
  /** Dismiss without acting (drops the selection). */
  onClose: () => void;
}) {
  const theme = useTheme();
  if (count <= 0) return null;
  const label = `${count} pocket${count === 1 ? '' : 's'} selected`;
  if (shell) {
    const rows: ActionRow[] = [];
    if (onMerge) rows.push({ key: 'merge', glyph: '⧉', label: 'Merge into one piece', onPress: onMerge, testID: 'multi-merge' });
    else if (mergeHint) rows.push({ key: 'merge', glyph: '⧉', label: 'Merge into one piece', detail: mergeHint, onPress: () => {}, disabled: true });
    if (onAddToBinder) rows.push({ key: 'add', glyph: '＋', label: 'Add to another binder…', onPress: onAddToBinder, testID: 'multi-add' });
    if (onFindSimilar) rows.push({ key: 'similar', glyph: '≈', label: 'Find similar to all', onPress: onFindSimilar, testID: 'multi-similar' });
    if (onStyle) rows.push({ key: 'style', glyph: '◐', label: 'Sleeves & backing…', onPress: onStyle, testID: 'multi-style' });
    rows.push({ key: 'dup', glyph: '⎘', label: 'Duplicate', detail: 'Each into the next free pocket', onPress: onDuplicate, testID: 'multi-duplicate' });
    rows.push({ key: 'remove', glyph: '✕', label: 'Remove', onPress: onRemove, danger: true, testID: 'multi-remove' });
    return (
      <ModalShell title={label} onClose={onClose} width={380} testID="multi-actions-v2" secondary={{ label: 'Cancel', onPress: onClose, testID: 'multi-cancel' }}>
        <ActionRows rows={rows} />
      </ModalShell>
    );
  }
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable onPress={(e) => e.stopPropagation()} style={styles.cardWrap}>
          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="subtitle" style={styles.title}>
              {label}
            </ThemedText>
            {onMerge ? (
              <Pressable
                onPress={onMerge}
                testID="multi-merge"
                style={({ pressed }) => [styles.btn, styles.btnPrimary, pressed && styles.pressed]}>
                <ThemedText type="smallBold" style={styles.btnFilledText}>
                  Merge into one piece
                </ThemedText>
              </Pressable>
            ) : mergeHint ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
                {mergeHint}
              </ThemedText>
            ) : null}
            {onAddToBinder ? (
              <Pressable
                onPress={onAddToBinder}
                style={({ pressed }) => [styles.btn, styles.btnPrimary, pressed && styles.pressed]}>
                <ThemedText type="smallBold" style={styles.btnFilledText}>
                  Add to another binder…
                </ThemedText>
              </Pressable>
            ) : null}
            {onFindSimilar ? (
              <Pressable
                onPress={onFindSimilar}
                style={({ pressed }) => [
                  styles.btn,
                  onAddToBinder ? styles.btnOutline : styles.btnPrimary,
                  onAddToBinder ? { borderColor: theme.backgroundSelected } : null,
                  pressed && styles.pressed,
                ]}>
                <ThemedText type="smallBold" style={onAddToBinder ? undefined : styles.btnFilledText}>
                  ≈ Find similar to all
                </ThemedText>
              </Pressable>
            ) : null}
            {onStyle ? (
              <Pressable
                onPress={onStyle}
                testID="multi-style"
                style={({ pressed }) => [
                  styles.btn,
                  styles.btnOutline,
                  { borderColor: theme.backgroundSelected },
                  pressed && styles.pressed,
                ]}>
                <ThemedText type="smallBold">Sleeves & backing…</ThemedText>
              </Pressable>
            ) : null}
            <Pressable
              onPress={onDuplicate}
              style={({ pressed }) => [
                styles.btn,
                onFindSimilar || onAddToBinder ? styles.btnOutline : styles.btnPrimary,
                onFindSimilar || onAddToBinder ? { borderColor: theme.backgroundSelected } : null,
                pressed && styles.pressed,
              ]}>
              <ThemedText
                type="smallBold"
                style={onFindSimilar || onAddToBinder ? undefined : styles.btnFilledText}>
                Duplicate
              </ThemedText>
            </Pressable>
            <Pressable
              onPress={onRemove}
              style={({ pressed }) => [styles.btn, styles.btnDanger, pressed && styles.pressed]}>
              <ThemedText type="smallBold" style={styles.btnFilledText}>
                Remove
              </ThemedText>
            </Pressable>
            <Pressable
              onPress={onClose}
              style={({ pressed }) => [
                styles.btn,
                styles.btnOutline,
                { borderColor: theme.backgroundSelected },
                pressed && styles.pressed,
              ]}>
              <ThemedText type="smallBold">Cancel</ThemedText>
            </Pressable>
          </ThemedView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Palette.scrim40, padding: Spacing.four },
  cardWrap: { width: '100%', maxWidth: 320 },
  card: { borderRadius: Radius.lg, padding: Spacing.four, gap: Spacing.two },
  title: { textAlign: 'center', fontSize: FontSize.md, marginBottom: Spacing.one },
  btn: { paddingVertical: Spacing.three, borderRadius: Radius.control, alignItems: 'center' },
  btnPrimary: { backgroundColor: Palette.accent },
  btnDanger: { backgroundColor: Palette.danger },
  btnOutline: { borderWidth: 1 },
  btnFilledText: { color: Palette.accentText },
  hint: { textAlign: 'center', marginBottom: Spacing.one },
  pressed: { opacity: 0.75 },
});
