/**
 * MIC-086 round 4, batch C: the few parts the batch's surfaces needed that ModalParts does not
 * have. Same tokens, 44 pt taps, 13 pt floor.
 *
 *   Lede        the one paragraph a prompt has (body size, muted)
 *   FinePrint   the small print under an offer (13 pt, left; `center` for one under a lone visual)
 *   ErrorLine   a failure, in red
 *   CheckRows   rows that are each ticked or not, the whole row the tap target (Keep binders)
 *   CodeChips   codes to copy by hand (selectable, dashed)
 *   ActionToast the binder toast with its actions at 44 pt (the kit toast's are 36) and a 44 pt ×
 */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';

export function Lede({ children, center }: { children: ReactNode; center?: boolean }) {
  return <Text style={[c.lede, center && c.center]}>{children}</Text>;
}

export function FinePrint({ children, center }: { children: ReactNode; center?: boolean }) {
  return <Text style={[c.fine, center && c.center]}>{children}</Text>;
}

export function ErrorLine({ children }: { children: ReactNode }) {
  return <Text style={c.error}>{children}</Text>;
}

export interface CheckRow {
  key: string;
  label: string;
  checked: boolean;
  /** Words on the right ("Keep" / "Lock"); `danger` draws them red. */
  right?: string;
  danger?: boolean;
  disabled?: boolean;
  /** A long statement (an attestation) wraps instead of truncating. */
  multiline?: boolean;
}

export function CheckRows({ rows, onToggle, testID }: { rows: readonly CheckRow[]; onToggle: (key: string) => void; testID?: string }) {
  return (
    <View style={c.rows} testID={testID}>
      {rows.map((r) => (
        <Pressable
          key={r.key}
          onPress={() => onToggle(r.key)}
          disabled={r.disabled}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: r.checked, disabled: !!r.disabled }}
          accessibilityLabel={r.label}
          style={({ pressed }) => [c.row, r.multiline && c.rowTall, r.disabled && c.muted, pressed && c.dim]}>
          <View style={[c.box, r.checked && c.boxOn]}>{r.checked ? <Text style={c.tick}>✓</Text> : null}</View>
          <Text style={c.rowLabel} numberOfLines={r.multiline ? undefined : 1}>
            {r.label}
          </Text>
          {r.right ? <Text style={[c.right, r.danger && c.danger]}>{r.right}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

export function CodeChips({ codes }: { codes: readonly string[] }) {
  return (
    <View style={c.codes}>
      {codes.map((code) => (
        <Text key={code} style={c.code} selectable>
          {code}
        </Text>
      ))}
    </View>
  );
}

/**
 * A toast whose buttons are full taps. The host owns the timer (binder/Toast already dismisses on
 * its own clock), so this only draws: a mark for the kind of news, an optional picture, the
 * message, up to two actions, and the ×.
 *
 * Two rows (round 6): the mark, picture, message and a × pinned top right; then the actions on
 * their own row under the message. No wrapping, so the × never drops below a long message.
 */
export function ActionToast({
  message,
  kind = 'info',
  thumb,
  actions = [],
  onClose,
  testID,
}: {
  message: string;
  kind?: 'info' | 'success' | 'limit' | 'error';
  thumb?: ReactNode;
  actions?: readonly { label: string; onPress: () => void }[];
  onClose: () => void;
  testID?: string;
}) {
  const mark = kind === 'success' ? '✓' : kind === 'info' ? null : '!';
  const shown = actions.slice(-2);
  return (
    <View style={[c.toast, kind === 'limit' && c.toastLimit]} accessibilityRole="alert" testID={testID ?? 'action-toast'}>
      <View style={c.toastTop}>
        {mark ? <Text style={[c.toastMark, kind === 'success' ? c.markOk : c.markWarn]}>{mark}</Text> : null}
        {thumb ?? null}
        <Text style={c.toastText} numberOfLines={3}>
          {message}
        </Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss" style={({ pressed }) => [c.toastX, pressed && c.dim]}>
          <Text style={c.toastXText}>×</Text>
        </Pressable>
      </View>
      {shown.length > 0 ? (
        <View style={c.toastActions}>
          {shown.map((a) => (
            <Pressable key={a.label} onPress={a.onPress} accessibilityRole="button" style={({ pressed }) => [c.toastBtn, kind === 'limit' && c.toastBtnLimit, pressed && c.dim]}>
              <Text style={c.toastBtnText} numberOfLines={1}>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const c = StyleSheet.create({
  lede: { fontSize: FontSize.body, lineHeight: 20, color: Palette.muted },
  center: { textAlign: 'center' },
  fine: { fontSize: FontSize.label, lineHeight: 18, color: Palette.muted },
  error: { fontSize: FontSize.label, lineHeight: 18, color: Palette.danger },
  rows: { borderWidth: 1, borderColor: Palette.hairline, borderRadius: Radius.lg, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: 48,
    paddingHorizontal: Spacing.three,
    borderBottomWidth: 1,
    borderBottomColor: Palette.hairline,
    backgroundColor: Palette.surface,
  },
  rowTall: { alignItems: 'flex-start', paddingVertical: Spacing.three },
  muted: { opacity: 0.55 },
  dim: { opacity: 0.6 },
  box: {
    width: 22,
    height: 22,
    borderRadius: Radius.xs,
    borderWidth: 1.5,
    borderColor: Palette.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  tick: { color: Palette.accentText, fontSize: FontSize.label, fontWeight: Weight.bold, lineHeight: 16 },
  rowLabel: { flex: 1, fontSize: FontSize.body, lineHeight: 20, color: Palette.ink },
  right: { fontSize: FontSize.label, color: Palette.muted },
  danger: { color: Palette.danger },
  toast: {
    gap: Spacing.one,
    minHeight: 56,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.one,
    paddingVertical: Spacing.one,
    borderRadius: Radius.lg,
    backgroundColor: Palette.chromeDeep,
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  toastTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  toastActions: { flexDirection: 'row', gap: Spacing.two, paddingRight: Spacing.two, paddingBottom: Spacing.two },
  toastLimit: { borderWidth: 1, borderColor: Palette.accent },
  toastMark: { fontSize: FontSize.control, lineHeight: 20, fontWeight: Weight.bold, paddingVertical: 12 },
  markOk: { color: Palette.accent },
  markWarn: { color: Palette.onDarkMuted },
  toastText: { flex: 1, minWidth: 0, fontSize: FontSize.body, lineHeight: 20, color: Palette.white, paddingVertical: 12 },
  toastBtn: {
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastBtnLimit: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  toastBtnText: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.white },
  toastX: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  toastXText: { fontSize: 22, color: Palette.onDarkMuted },
  codes: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  code: {
    fontSize: 20,
    fontWeight: Weight.bold,
    letterSpacing: 3,
    color: Palette.ink,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Palette.accent,
    borderRadius: Radius.control,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
});
