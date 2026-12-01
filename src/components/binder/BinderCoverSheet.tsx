/**
 * WHICH BINDER IT IS. Just that.
 *
 * Decorating used to live in here too, as a second tab, and it was the wrong room for it: a cover
 * you decorate in a dialog is a copy of the cover, at a dialog's size, away from the pages it
 * belongs with. Decorating now happens in the binder itself, in edit mode, on the real surfaces.
 * This sheet is the catalogue and the one binder-wide switch, and it is reachable from the
 * binder's toolbar and from its ⋯ menu on My binders alike.
 */
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { BinderCoverPicker } from '@/components/binder/BinderCoverPicker';
import { ThemedText } from '@/components/themed-text';
import { Palette, Radius, Spacing, Weight } from '@/constants/theme';
import type { BinderCover, DemoBinder } from '@/data/binderTypes';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Section, ToggleRow } from '@/components/ui/modal/ModalParts';
import { flag } from '@/lib/flags';

/** MIC-086 ('dev'): the cover sheet on the one modal shell, wide enough for the picker's preview. */
const MODAL_SHELL = flag('modal-shell');

export function BinderCoverSheet({
  binder,
  onChange,
  onClose,
  shell = MODAL_SHELL,
}: {
  binder: DemoBinder;
  /** A cover, or null for "no binder": the shell and everything placed on it go. */
  onChange: (cover: BinderCover | null) => void;
  onClose: () => void;
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
}) {
  if (shell) {
    const cover = binder.cover;
    return (
      <ModalShell
        title="Binder cover"
        subtitle="Changes apply as you pick."
        onClose={onClose}
        width={720}
        testID="cover-v2"
        secondary={{ label: 'Done', onPress: onClose, testID: 'cover-done' }}>
        {cover ? (
          <Section title="Shelf">
            <ToggleRow
              label="Show cover"
              detail="Use the front cover as this binder's face on the shelf"
              value={!!cover.showCover}
              onChange={(v) => onChange({ ...cover, showCover: v })}
              testID="cover-show"
            />
          </Section>
        ) : null}
        <Section title="Binder">
          <BinderCoverPicker binder={binder} onChange={onChange} shell />
          <ThemedText type="small" themeColor="textSecondary">
            To put art on its covers, open the binder in Edit and pick FC, IFC, IBC or BC.
          </ThemedText>
        </Section>
      </ModalShell>
    );
  }
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable onPress={(e) => e.stopPropagation()} style={styles.card}>
          <ThemedText type="subtitle">Binder cover</ThemedText>
          {binder.cover ? (
            <Pressable
              onPress={() =>
                onChange({ ...binder.cover!, showCover: !binder.cover!.showCover })
              }
              style={styles.showRow}
              hitSlop={4}>
              <View style={[styles.check, binder.cover.showCover && styles.checkOn]}>
                {binder.cover.showCover ? (
                  <ThemedText type="small" style={styles.checkMark}>
                    ✓
                  </ThemedText>
                ) : null}
              </View>
              {/* THE SWITCH PEOPLE MISSED (owner, 2026-10-13): body size and bold, so it reads
                  as the decision it is rather than a footnote under the title. */}
              <ThemedText type="default" style={styles.showText}>
                Show cover: use the front cover as this binder&apos;s face on the shelf
              </ThemedText>
            </Pressable>
          ) : null}
          <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
            Which binder these pages live in. To put art on its covers, open the binder, switch to
            Edit, and pick FC, IFC, IBC or BC in the filmstrip.
          </ThemedText>
          <BinderCoverPicker binder={binder} onChange={onChange} />
          <Pressable onPress={onClose} style={styles.done} hitSlop={6}>
            <ThemedText type="smallBold">Done</ThemedText>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.three,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.sheet,
    padding: Spacing.three,
    gap: Spacing.two,
    maxWidth: 720,
    width: '100%',
  },
  sub: { marginTop: -4 },
  showRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.one },
  showText: { fontWeight: Weight.semibold },
  check: {
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  checkMark: { color: Palette.accentText },
  done: { alignSelf: 'flex-end', paddingVertical: Spacing.one, paddingHorizontal: Spacing.two },
});
