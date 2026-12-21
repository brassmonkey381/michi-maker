/**
 * THE MAT TABLE'S CELLS (MIC-092, owner 2026-12-20: "a mix between F and G"). One setting is one
 * cell, 46 px tall: its name at the left, what it is set to at the right, on one line, two cells to a
 * row. The whole cell is the button.
 */
import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DropdownSelect, type DropdownOption } from '@/components/ui/DropdownSelect';
import { Palette } from '@/constants/theme';

export const CellLabel = ({ children }: { children: string }) => <Text style={cellStyles.label} numberOfLines={1}>{children}</Text>;

/** The colour or picture a setting holds, small. */
export function CellSwatch({ colour, picture }: { colour?: string; picture?: string }) {
  return (
    <View style={[cellStyles.swatch, colour ? { backgroundColor: colour } : null]}>
      {picture ? <Image source={{ uri: picture }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" transition={0} /> : null}
    </View>
  );
}

export function CellFace({ label, value, swatch, picture, up = false }: { label: string; value: string; swatch?: string; picture?: string; up?: boolean }) {
  return (
    <>
      <CellLabel>{label}</CellLabel>
      <View style={cellStyles.value}>
        {swatch || picture ? <CellSwatch colour={swatch} picture={picture} /> : null}
        <Text style={cellStyles.text} numberOfLines={1}>{value}</Text>
      </View>
      <Text style={cellStyles.chevron}>{up ? '▴' : '▾'}</Text>
    </>
  );
}

/** Two cells side by side with the rule above them. */
export const CellRow = ({ children }: { children: ReactNode }) => <View style={cellStyles.row}>{children}</View>;

/** One of many: the cell opens the house dropdown. */
export function SelectCell<T extends string>({ label, value, options, onChange, left, testID }: { label: string; value: T; options: readonly DropdownOption<T>[]; onChange: (id: T) => void; left?: boolean; testID?: string }) {
  return (
    <View style={cellStyles.half}>
      <DropdownSelect
        label={label}
        value={value}
        options={options}
        onChange={onChange}
        caption={false}
        minWidth={0}
        testID={testID}
        trigger={(open, expanded, said) => (
          <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={said} aria-expanded={expanded} style={({ pressed }) => [cellStyles.cell, left && cellStyles.left, expanded && cellStyles.on, pressed && cellStyles.pressed]}>
            <CellFace label={label} value={options.find((o) => o.id === value)?.label ?? ''} up={expanded} />
          </Pressable>
        )}
      />
    </View>
  );
}

/** On or off: a tick box and its name, the whole cell the target. */
export function CheckCell({ label, on, onPress, accessibilityLabel, left, testID }: { label: string; on: boolean; onPress: () => void; accessibilityLabel?: string; left?: boolean; testID?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" aria-checked={on} accessibilityLabel={accessibilityLabel ?? label} testID={testID} style={({ pressed }) => [cellStyles.half, cellStyles.cell, left && cellStyles.left, pressed && cellStyles.pressed]}>
      <View style={[cellStyles.box, on && cellStyles.boxOn]}>{on ? <Text style={cellStyles.tick}>✓</Text> : null}</View>
      <Text style={cellStyles.check} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export const cellStyles = StyleSheet.create({
  row: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: Palette.hairline },
  /** Half the row whatever is in it, so the middle rule lines up; a cell alone takes the whole row. */
  half: { flexGrow: 1, flexShrink: 1, flexBasis: '50%', minWidth: 0 },
  cell: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10 },
  left: { borderLeftWidth: 1, borderLeftColor: Palette.hairline },
  on: { backgroundColor: Palette.accentSoft },
  pressed: { opacity: 0.7 },
  label: { fontSize: 13, color: Palette.muted },
  value: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6 },
  text: { flexShrink: 1, fontSize: 14, fontWeight: '600', color: Palette.ink },
  input: { minHeight: 44, minWidth: 84, padding: 0, textAlign: 'right' },
  chevron: { fontSize: 13, color: Palette.muted },
  swatch: { width: 22, height: 22, borderRadius: 6, borderWidth: 1, borderColor: Palette.hairlineStrong, overflow: 'hidden' },
  box: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: Palette.muted, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  tick: { color: Palette.accentText, fontSize: 13, lineHeight: 16, fontWeight: '700' },
  check: { flexShrink: 1, fontSize: 14, color: Palette.ink },
});
