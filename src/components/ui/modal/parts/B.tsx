/**
 * Batch B's small parts for the one modal (MIC-086 round 4). Kept out of ModalParts.tsx so the
 * parallel batches do not collide; the lead can fold any of them in later.
 *
 *   TextAction   a 44 pt text link for a Field's action slot ("Keep all", "Restore all")
 *   ActionRows   tappable rows, each 48 pt, with an optional glyph and a one-line hint (two lines
 *                on a disabled row, whose hint says why)
 */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';

export function TextAction({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      testID={testID}
      style={({ pressed }) => [s.text, (pressed || disabled) && s.dim]}>
      <Text style={s.textLabel}>{label}</Text>
    </Pressable>
  );
}

export interface ActionRow {
  key: string;
  label: string;
  detail?: string;
  glyph?: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  testID?: string;
}

export function ActionRows({ rows, testID, children }: { rows: readonly ActionRow[]; testID?: string; children?: ReactNode }) {
  return (
    <View style={s.list} testID={testID}>
      {rows.map((r, i) => (
        <Pressable
          key={r.key}
          onPress={r.disabled ? undefined : r.onPress}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!r.disabled }}
          testID={r.testID}
          style={({ pressed }) => [s.row, i === rows.length - 1 && !children && s.rowLast, (pressed || r.disabled) && s.dim]}>
          {r.glyph != null ? <Text style={s.glyph}>{r.glyph}</Text> : null}
          <View style={s.flex1}>
            <Text style={[s.rowLabel, r.danger && s.danger]} numberOfLines={1}>
              {r.label}
            </Text>
            {r.detail ? (
              <Text style={s.hint} numberOfLines={r.disabled ? 2 : 1}>
                {r.detail}
              </Text>
            ) : null}
          </View>
        </Pressable>
      ))}
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  flex1: { flex: 1, minWidth: 0 },
  dim: { opacity: 0.55 },
  text: { minHeight: 44, minWidth: 44, paddingHorizontal: Spacing.two, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.control },
  textLabel: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.link },
  list: { borderWidth: 1, borderColor: Palette.hairline, borderRadius: Radius.lg, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 48, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderBottomWidth: 1, borderBottomColor: Palette.hairline, backgroundColor: Palette.surface },
  rowLast: { borderBottomWidth: 0 },
  glyph: { width: 28, textAlign: 'center', fontSize: 18, color: Palette.ink2 },
  rowLabel: { fontSize: FontSize.body, lineHeight: 20, color: Palette.ink },
  danger: { color: Palette.danger, fontWeight: Weight.semibold },
  hint: { fontSize: FontSize.label, lineHeight: 18, color: Palette.muted },
});
