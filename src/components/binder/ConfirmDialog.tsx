/**
 * A small cross-platform confirmation dialog (RN Alert is unreliable on web). Rendered by the
 * binder editor before destructive actions — deleting a page or a binder.
 */

import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Dialog } from 'tcgscan-ui';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { FontSize, Palette, Radii, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { flag } from '@/lib/flags';
import { ModalShell } from '@/components/ui/modal/ModalShell';

/** MIC-086 ('dev'): confirmations on the one modal shell (a sheet on a phone, like every other). */
const MODAL_SHELL = flag('modal-shell');

/** MIC-045 M6: confirmations on the kit Dialog (X, consequence block, equal buttons, danger tint). */
const KIT_DIALOG = flag('ui-overlays');

export interface ConfirmSpec {
  title: string;
  message?: string;
  confirmLabel?: string;
  /** When true, the confirm button reads as destructive (red). */
  destructive?: boolean;
  /** When set, the user must type this exact text (trimmed, case-insensitive) to enable the
   *  confirm button — the "type the name to delete" gate for the most destructive actions. */
  requireText?: string;
  /** What goes, in the kit dialog's grey block ("9 pages and 81 cards will be gone"). */
  consequence?: { title: string; detail?: string; thumb?: ReactNode };
  /** The safe button's label (default "Cancel"; "Keep it" for a delete). */
  cancelLabel?: string;
  onConfirm: () => void;
}

export function ConfirmDialog({ spec, onClose, shell = MODAL_SHELL }: { spec: ConfirmSpec | null; onClose: () => void; /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */ shell?: boolean }) {
  const theme = useTheme();
  const [text, setText] = useState('');
  // Reset the typed confirmation whenever a dialog opens or closes (spec identity changes).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setText('');
  }, [spec]);
  if (!spec) return null;

  const need = spec.requireText?.trim().toLowerCase() ?? '';
  const canConfirm = !need || text.trim().toLowerCase() === need;
  const close = () => {
    setText('');
    onClose();
  };

  if (shell) {
    return (
      <ModalShell
        title={spec.title}
        subtitle={spec.consequence ? spec.message : undefined}
        onClose={close}
        testID="confirm-v2"
        secondary={{ label: spec.cancelLabel ?? (spec.destructive ? 'Keep it' : 'Cancel'), onPress: close, testID: 'confirm-v2-cancel' }}
        primary={{
          label: spec.confirmLabel ?? 'Confirm',
          tone: spec.destructive ? 'danger' : undefined,
          disabled: !canConfirm,
          testID: 'confirm-v2-go',
          onPress: () => {
            spec.onConfirm();
            close();
          },
        }}>
        {spec.consequence ? (
          <View style={styles.v2Consequence}>
            {spec.consequence.thumb ?? null}
            <View style={styles.v2ConsequenceText}>
              <Text style={styles.v2ConsequenceTitle}>{spec.consequence.title}</Text>
              {spec.consequence.detail ? <Text style={styles.v2Small}>{spec.consequence.detail}</Text> : null}
            </View>
          </View>
        ) : spec.message ? (
          <Text style={styles.v2Body}>{spec.message}</Text>
        ) : null}
        {spec.requireText ? (
          <View style={styles.kitGate}>
            <Text style={styles.v2Small}>{`Type "${spec.requireText}" to confirm.`}</Text>
            <TextInput
              value={text}
              onChangeText={setText}
              accessibilityLabel={`Type ${spec.requireText} to confirm`}
              placeholder={spec.requireText}
              placeholderTextColor={theme.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              testID="confirm-v2-text"
              style={[styles.input, styles.kitInput, { color: theme.text, borderColor: canConfirm && text ? Palette.accent : theme.backgroundSelected }]}
            />
          </View>
        ) : null}
      </ModalShell>
    );
  }

  if (KIT_DIALOG) {
    return (
      <Dialog
        visible
        closeButton
        maxWidth={440}
        title={spec.title}
        body={spec.consequence ? undefined : spec.message}
        consequence={spec.consequence}
        onClose={close}
        cancel={{ label: spec.cancelLabel ?? (spec.destructive ? 'Keep it' : 'Cancel'), onPress: close }}
        confirm={{
          label: spec.confirmLabel ?? 'Confirm',
          tone: spec.destructive ? 'danger' : undefined,
          disabled: !canConfirm,
          onPress: () => {
            spec.onConfirm();
            close();
          },
        }}>
        {spec.requireText ? (
          <View style={styles.kitGate}>
            <View style={styles.kitGateRow}>
              <ThemedText type="small" themeColor="textSecondary">Type</ThemedText>
              <View style={[styles.kitChip, { backgroundColor: theme.backgroundElement }]}>
                <Text style={[styles.kitChipText, { color: theme.text }]}>{spec.requireText}</Text>
              </View>
              <ThemedText type="small" themeColor="textSecondary">to confirm</ThemedText>
            </View>
            <TextInput
              value={text}
              onChangeText={setText}
              accessibilityLabel={`Type ${spec.requireText} to confirm`}
              placeholderTextColor={theme.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              style={[styles.input, styles.kitInput, { color: theme.text, borderColor: canConfirm && text ? Palette.accent : theme.backgroundSelected }]}
            />
          </View>
        ) : null}
      </Dialog>
    );
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable onPress={(e) => e.stopPropagation()} style={styles.cardWrap}>
          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="subtitle" style={styles.title}>
              {spec.title}
            </ThemedText>
            {spec.message ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.message}>
                {spec.message}
              </ThemedText>
            ) : null}
            {spec.requireText ? (
              <>
                <ThemedText type="small" themeColor="textSecondary" style={styles.gateLabel}>
                  Type <ThemedText type="smallBold">{spec.requireText}</ThemedText> to confirm.
                </ThemedText>
                <TextInput
                  value={text}
                  onChangeText={setText}
                  placeholder={spec.requireText}
                  placeholderTextColor={theme.textSecondary}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoFocus
                  style={[styles.input, { color: theme.text, borderColor: theme.backgroundSelected }]}
                />
              </>
            ) : null}
            <View style={styles.row}>
              <Pressable
                onPress={close}
                style={({ pressed }) => [
                  styles.btn,
                  { borderColor: theme.backgroundSelected },
                  pressed && styles.pressed,
                ]}>
                <ThemedText type="smallBold">Cancel</ThemedText>
              </Pressable>
              <Pressable
                disabled={!canConfirm}
                onPress={() => {
                  spec.onConfirm();
                  close();
                }}
                style={({ pressed }) => [
                  styles.btn,
                  spec.destructive ? styles.btnDanger : styles.btnPrimary,
                  !canConfirm && styles.btnDisabled,
                  pressed && styles.pressed,
                ]}>
                <ThemedText type="smallBold" style={styles.btnFilledText}>
                  {spec.confirmLabel ?? 'Confirm'}
                </ThemedText>
              </Pressable>
            </View>
          </ThemedView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: Palette.scrim45,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  cardWrap: { width: '100%', maxWidth: 360 },
  card: { borderRadius: Radii.page, padding: Spacing.four, gap: Spacing.three },
  title: { fontSize: FontSize.h2, lineHeight: 26 },
  message: { lineHeight: 20 },
  row: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.two, marginTop: Spacing.one },
  btn: {
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  btnPrimary: { backgroundColor: Palette.accent },
  btnDanger: { backgroundColor: Palette.danger },
  btnDisabled: { opacity: 0.4 },
  btnFilledText: { color: Palette.accentText },
  pressed: { opacity: 0.7 },
  gateLabel: { lineHeight: 20 },
  kitGate: { gap: Spacing.two },
  kitGateRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  kitChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  kitChipText: { fontSize: FontSize.sm, fontWeight: '700' },
  kitInput: { borderWidth: 1.5, minHeight: 44 },
  v2Consequence: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: Spacing.three, borderRadius: Radius.lg, backgroundColor: Palette.panelAlt },
  v2ConsequenceText: { flex: 1, minWidth: 0, gap: 2 },
  v2ConsequenceTitle: { fontSize: FontSize.body, fontWeight: '600', color: Palette.ink },
  v2Body: { fontSize: FontSize.body, lineHeight: 21, color: Palette.ink2 },
  v2Small: { fontSize: FontSize.label, lineHeight: 18, color: Palette.muted },
  input: {
    borderWidth: 1,
    borderRadius: Radius.control,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: FontSize.body,
  },
});
