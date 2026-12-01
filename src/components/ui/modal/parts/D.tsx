/**
 * Batch D's extra modal parts (MIC-086 round 4). Same tokens as ModalParts: 44 pt taps, 13 pt floor.
 *
 *   TextField    a single-line input in the modal field style (Rename)
 *   CheckRows    rows that are each ticked or not, with an optional count on the right
 *   ShortList    a PickerList that shows the first N rows and a "Show all (N)" button
 *   CardFace     a card picture with its name and a line or two under it
 */
import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { InlineButton, PickerList, type PickerRow } from '@/components/ui/modal/ModalParts';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';

export function TextField({
  value,
  onChangeText,
  placeholder,
  onSubmit,
  autoFocus,
  maxLength,
  testID,
}: {
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  onSubmit?: () => void;
  autoFocus?: boolean;
  maxLength?: number;
  testID?: string;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={Palette.muted}
      onSubmitEditing={onSubmit}
      autoFocus={autoFocus}
      maxLength={maxLength}
      accessibilityLabel={placeholder}
      testID={testID}
      style={d.input}
    />
  );
}

export interface CheckRowItem {
  key: string;
  title: string;
  /** A quieter word on the right (a count). */
  aside?: string;
  /** One quieter line under the title. */
  detail?: string;
  on: boolean;
  disabled?: boolean;
  testID?: string;
}

/** Rows that are each ticked or not; the whole 48 pt row taps. */
export function CheckRows({ rows, onToggle, testID }: { rows: readonly CheckRowItem[]; onToggle: (key: string, next: boolean) => void; testID?: string }) {
  return (
    <View style={d.list} testID={testID}>
      {rows.map((r, i) => (
        <Pressable
          key={r.key}
          disabled={r.disabled}
          onPress={() => onToggle(r.key, !r.on)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: r.on, disabled: !!r.disabled }}
          accessibilityLabel={r.aside ? `${r.title}, ${r.aside}` : r.title}
          testID={r.testID}
          style={({ pressed }) => [d.row, i === rows.length - 1 && d.rowLast, (pressed || r.disabled) && d.dim]}>
          <View style={[d.box, r.on && d.boxOn]}>{r.on ? <Text style={d.tick}>✓</Text> : null}</View>
          <View style={d.rowBody}>
            <Text style={d.rowText} numberOfLines={1}>
              {r.title}
            </Text>
            {r.detail ? (
              <Text style={d.aside} numberOfLines={1}>
                {r.detail}
              </Text>
            ) : null}
          </View>
          {r.aside ? <Text style={d.aside}>{r.aside}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

/** A PickerList that shows the first `limit` rows (most recent first: the caller orders them) and a
 *  "Show all (N)" button; `tail` rows (a create row) always show, last. */
export function ShortList({ rows, tail = [], limit = 6 }: { rows: readonly PickerRow[]; tail?: readonly PickerRow[]; limit?: number }) {
  const [all, setAll] = useState(false);
  const cut = !all && rows.length > limit + 1;
  return (
    <View style={d.gap}>
      <PickerList rows={[...(cut ? rows.slice(0, limit) : rows), ...tail]} />
      {cut ? <InlineButton label={`Show all (${rows.length})`} onPress={() => setAll(true)} /> : null}
    </View>
  );
}

/** A card picture with its name and the lines under it, centred (the collection card's head). */
export function CardFace({ uri, name, lines, children }: { uri: string | null | undefined; name?: string; lines: readonly string[]; children?: ReactNode }) {
  return (
    <View style={d.face}>
      {uri ? <Image source={{ uri }} style={d.faceImg} contentFit="contain" cachePolicy="memory-disk" transition={100} draggable={false} /> : null}
      <View style={d.faceText}>
        {name ? <Text style={d.faceName} numberOfLines={2}>
          {name}
        </Text> : null}
        {lines.filter(Boolean).map((l, i) => (
          <Text key={i} style={d.faceLine} numberOfLines={1}>
            {l}
          </Text>
        ))}
        {children}
      </View>
    </View>
  );
}

const d = StyleSheet.create({
  gap: { gap: Spacing.two },
  dim: { opacity: 0.55 },
  input: { minHeight: 44, borderWidth: 1, borderColor: Palette.controlBorder, borderRadius: Radius.control, paddingHorizontal: Spacing.three, fontSize: FontSize.md, color: Palette.ink, backgroundColor: Palette.surface },
  list: { borderWidth: 1, borderColor: Palette.hairline, borderRadius: Radius.lg, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 48, paddingHorizontal: Spacing.three, borderBottomWidth: 1, borderBottomColor: Palette.hairline, backgroundColor: Palette.surface },
  rowLast: { borderBottomWidth: 0 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: Palette.controlBorder, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  tick: { fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.accentText },
  rowBody: { flex: 1, minWidth: 0, paddingVertical: Spacing.two },
  rowText: { fontSize: FontSize.body, color: Palette.ink },
  aside: { fontSize: FontSize.label, color: Palette.muted },
  face: { flexDirection: 'row', gap: Spacing.three, alignItems: 'center' },
  faceImg: { width: 120, height: 120 * (88 / 63), borderRadius: Radius.control },
  faceText: { flex: 1, minWidth: 0, gap: 4 },
  faceName: { fontSize: FontSize.md, fontWeight: Weight.semibold, color: Palette.ink },
  faceLine: { fontSize: FontSize.label, color: Palette.muted },
});
