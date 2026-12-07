/**
 * THE LAYERS TRAY — what is on this cover surface, front-most first, the way Photoshop lists it.
 *
 * Always on screen while a surface is being decorated: docked, it sits under the Art dock's
 * header on EVERY tab, so switching to Artwork to fetch a piece does not lose sight of the
 * stack; when the dock cannot dock it floats as a card over the binder instead. Either way it
 * costs the pages nothing — an overlay and a dock are both outside the height budget.
 *
 * A row is `[thumb] [name] [eye] [lock] [✕ on the selected row]`, and a selected row is the
 * canvas's selection: the two are one piece of state. Tapping a row selects; tapping it again
 * does nothing, deliberately — a toggle here would deselect the thing you just reached for.
 *
 * ORDER. `items` is BOTTOM-FIRST (array order is z-order, later draws on top), so the tray shows
 * `[...items].reverse()` and maps a row back through rowToIndex. Reorder is the ▲ ▼ pair on the
 * selected row plus "to top / to bottom"; a drag grip can come later without changing the data.
 */
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { FontSize, Fonts, Palette, Radius, Weight } from '@/constants/theme';
import type { CoverDecoration } from '@/data/binderTypes';
import {
  MAX_DECORATIONS_PER_SURFACE,
  defaultName,
  moveDecoration,
  patchDecoration,
  removeDecoration,
  rowToIndex,
} from '@/data/coverDecorations';
import { fontFamilyFor } from '@/data/decorationFonts';
import { cardThumbUrl } from '@/lib/catalogConfig';
import { flag } from '@/lib/flags';

/**
 * MIC-086 ('dev'): the tray stays its own container (a strip in the dock, a card over the binder),
 * but its controls come up to the house rules: 44 pt eye / lock / order / delete, 13 pt text.
 */
const MODAL_SHELL = flag('modal-shell');

const ROW_H = 36;
const THUMB = 24;

export function LayersTray({
  items,
  selected,
  onSelect,
  onChange,
  floating = false,
}: {
  items: CoverDecoration[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  onChange: (next: CoverDecoration[]) => void;
  /** Drawn as a card over the binder rather than as a strip inside the dock. */
  floating?: boolean;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; draft: string } | null>(null);
  const rows = [...items].reverse();
  const count = items.length;

  const commit = (next: CoverDecoration[]) => {
    if (next !== items) onChange(next);
  };

  return (
    <View style={[styles.tray, floating && styles.floating, floating && MODAL_SHELL && v2.floating]} testID="cover-layers">
      <Pressable
        onPress={() => setCollapsed((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: !collapsed }}
        style={[styles.head, MODAL_SHELL && v2.head]}>
        {MODAL_SHELL ? (
          <Text style={v2.heading} accessibilityRole="header">
            Layers
          </Text>
        ) : (
          <ThemedText type="smallBold">Layers</ThemedText>
        )}
        <Text style={[styles.count, MODAL_SHELL && v2.text, count >= MAX_DECORATIONS_PER_SURFACE && styles.countFull]}>
          {count} / {MAX_DECORATIONS_PER_SURFACE}
        </Text>
        <Text style={[styles.chevron, MODAL_SHELL && v2.text]}>{collapsed ? '▸' : '▾'}</Text>
      </Pressable>
      {collapsed ? null : count === 0 ? (
        <Text style={[styles.empty, MODAL_SHELL && v2.text]}>Nothing on this surface yet. Add text, art or a sticker.</Text>
      ) : (
        <ScrollView style={[styles.list, MODAL_SHELL && v2.list]} keyboardShouldPersistTaps="handled">
          {rows.map((d, row) => {
            const index = rowToIndex(count, row);
            const on = d.id === selected;
            const isTop = index === count - 1;
            const isBottom = index === 0;
            if (MODAL_SHELL) {
              // Round 6 (17): the row picks; eye and lock sit at its end; the selected row's
              // ▲ ▼ ✕ drop to an indented second line. No button inside another.
              const thumb = (
                <View style={[styles.thumb, v2.thumb]}>
                  <LayerThumb d={d} />
                </View>
              );
              return (
                <View key={d.id} style={[v2.item, on && styles.rowOn, d.hidden && styles.rowHidden]}>
                  <View style={v2.line}>
                    {renaming?.id === d.id ? (
                      <View style={v2.pick}>
                        {thumb}
                        <TextInput
                          autoFocus
                          value={renaming.draft}
                          onChangeText={(draft) => setRenaming({ id: d.id, draft })}
                          onSubmitEditing={() => {
                            const name = renaming.draft.trim();
                            commit(patchDecoration(items, d.id, { name: name || undefined }));
                            setRenaming(null);
                          }}
                          onBlur={() => setRenaming(null)}
                          style={styles.rename}
                        />
                      </View>
                    ) : (
                      <Pressable
                        onPress={() => {
                          if (!on) onSelect(d.id);
                        }}
                        onLongPress={() => setRenaming({ id: d.id, draft: d.name ?? '' })}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={`${defaultName(d, index)}${d.hidden ? ', hidden' : ''}${d.locked ? ', locked' : ''}`}
                        testID={`cover-layer-${d.id}`}
                        style={v2.pick}>
                        {thumb}
                        <Text numberOfLines={1} style={[styles.name, styles.nameWrap, on && styles.nameOn]}>
                          {defaultName(d, index)}
                        </Text>
                      </Pressable>
                    )}
                    <Tiny
                      label={d.hidden ? '◌' : '◉'}
                      hint={d.hidden ? 'Show' : 'Hide'}
                      on={!d.hidden}
                      onPress={() => commit(patchDecoration(items, d.id, { hidden: !d.hidden }))}
                      testID={`cover-layer-eye-${d.id}`}
                    />
                    <Tiny
                      label=""
                      lock={!!d.locked}
                      hint={d.locked ? 'Unlock' : 'Lock'}
                      on={!!d.locked}
                      onPress={() => commit(patchDecoration(items, d.id, { locked: !d.locked }))}
                    />
                  </View>
                  {on ? (
                    <View style={v2.second}>
                      <Tiny label="▲" hint="Bring forward" disabled={isTop} onPress={() => commit(moveDecoration(items, d.id, index + 1))} />
                      <Tiny label="▼" hint="Send backward" disabled={isBottom} onPress={() => commit(moveDecoration(items, d.id, index - 1))} />
                      <Tiny
                        label="✕"
                        hint="Delete"
                        danger
                        onPress={() => {
                          commit(removeDecoration(items, d.id));
                          onSelect(null);
                        }}
                        testID={`cover-layer-delete-${d.id}`}
                      />
                    </View>
                  ) : null}
                </View>
              );
            }
            return (
              <Pressable
                key={d.id}
                onPress={() => {
                  if (!on) onSelect(d.id);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${defaultName(d, index)}${d.hidden ? ', hidden' : ''}${d.locked ? ', locked' : ''}`}
                testID={`cover-layer-${d.id}`}
                style={[styles.row, MODAL_SHELL && v2.row, on && styles.rowOn, d.hidden && styles.rowHidden]}>
                <View style={[styles.thumb, MODAL_SHELL && v2.thumb]}>
                  <LayerThumb d={d} />
                </View>
                {renaming?.id === d.id ? (
                  <TextInput
                    autoFocus
                    value={renaming.draft}
                    onChangeText={(draft) => setRenaming({ id: d.id, draft })}
                    onSubmitEditing={() => {
                      const name = renaming.draft.trim();
                      commit(patchDecoration(items, d.id, { name: name || undefined }));
                      setRenaming(null);
                    }}
                    onBlur={() => setRenaming(null)}
                    style={styles.rename}
                  />
                ) : (
                  <Pressable
                    onLongPress={() => setRenaming({ id: d.id, draft: d.name ?? '' })}
                    onPress={() => {
                      if (!on) onSelect(d.id);
                    }}
                    style={styles.nameWrap}>
                    <Text numberOfLines={1} style={[styles.name, on && styles.nameOn]}>
                      {defaultName(d, index)}
                    </Text>
                  </Pressable>
                )}
                {on ? (
                  <View style={styles.orderBtns}>
                    <Tiny label="▲" hint="Bring forward" disabled={isTop} onPress={() => commit(moveDecoration(items, d.id, index + 1))} />
                    <Tiny label="▼" hint="Send backward" disabled={isBottom} onPress={() => commit(moveDecoration(items, d.id, index - 1))} />
                  </View>
                ) : null}
                <Tiny
                  label={d.hidden ? '◌' : '◉'}
                  hint={d.hidden ? 'Show' : 'Hide'}
                  onPress={() => commit(patchDecoration(items, d.id, { hidden: !d.hidden }))}
                  testID={`cover-layer-eye-${d.id}`}
                />
                <Tiny
                  label={d.locked ? '🔒' : '🔓'}
                  hint={d.locked ? 'Unlock' : 'Lock'}
                  dim={!d.locked}
                  onPress={() => commit(patchDecoration(items, d.id, { locked: !d.locked }))}
                />
                {on ? (
                  <Tiny
                    label="✕"
                    hint="Delete"
                    danger
                    onPress={() => {
                      commit(removeDecoration(items, d.id));
                      onSelect(null);
                    }}
                    testID={`cover-layer-delete-${d.id}`}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

/** A 24px picture of the row: the image, or the first two characters of the text in its font. */
function LayerThumb({ d }: { d: CoverDecoration }) {
  if (d.kind === 'text') {
    return (
      <View style={[styles.textThumb, { backgroundColor: d.bg && d.bg.shape !== 'none' ? d.bg.color : Palette.panel }]}>
        <Text numberOfLines={1} style={{ fontFamily: fontFamilyFor(d.font, Fonts as Record<string, string>), fontSize: 11, color: d.color }}>
          {d.text.trim().slice(0, 2) || 'Aa'}
        </Text>
      </View>
    );
  }
  const uri = d.cardId ? cardThumbUrl(d.cardId, 245) : d.imageUrl;
  if (!uri) return <View style={styles.textThumb} />;
  return <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" cachePolicy="memory-disk" transition={0} />;
}

function Tiny({
  label,
  hint,
  onPress,
  disabled = false,
  danger = false,
  dim = false,
  on,
  lock,
  testID,
}: {
  label: string;
  hint: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  dim?: boolean;
  /** Round 6 (17): an on/off glyph, accent when on and muted when off. */
  on?: boolean;
  /** Round 6 (17): draw the lock (closed when true) instead of `label`, in the same one colour. */
  lock?: boolean;
  testID?: string;
}) {
  const tone = on === undefined ? null : on ? Palette.accent : Palette.muted;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={MODAL_SHELL ? 0 : 4}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={hint}
      style={({ pressed }) => [styles.tiny, MODAL_SHELL && v2.tiny, pressed && styles.pressed, disabled && styles.disabled]}>
      {lock !== undefined && tone ? (
        <LockGlyph closed={lock} color={tone} />
      ) : (
        <Text style={[styles.tinyText, MODAL_SHELL && v2.tinyText, danger && styles.tinyDanger, dim && styles.tinyDim, tone ? { color: tone } : null]}>{label}</Text>
      )}
    </Pressable>
  );
}

/** A one-colour padlock, drawn so it matches the eye beside it (an emoji lock brings its own colours). */
function LockGlyph({ closed, color }: { closed: boolean; color: string }) {
  return (
    <View style={lockStyles.wrap} importantForAccessibility="no-hide-descendants">
      <View style={[lockStyles.shackle, { borderColor: color }, !closed && lockStyles.shackleOpen]} />
      <View style={[lockStyles.body, { backgroundColor: color }]} />
    </View>
  );
}

const lockStyles = StyleSheet.create({
  wrap: { width: 14, height: 16, alignItems: 'center', justifyContent: 'flex-end' },
  shackle: { width: 9, height: 8, borderWidth: 2, borderBottomWidth: 0, borderTopLeftRadius: 5, borderTopRightRadius: 5, marginBottom: -1 },
  shackleOpen: { transform: [{ translateX: 4 }, { translateY: -2 }] },
  body: { width: 14, height: 9, borderRadius: 2 },
});

const styles = StyleSheet.create({
  tray: {
    borderRadius: Radius.control,
    backgroundColor: Palette.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Palette.hairlineStrong,
    overflow: 'hidden',
  },
  floating: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    width: 300,
    zIndex: 80,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, height: 28 },
  count: { fontSize: FontSize.sm, color: Palette.muted, marginLeft: 'auto' },
  countFull: { color: Palette.danger, fontWeight: Weight.semibold },
  chevron: { fontSize: FontSize.sm, color: Palette.muted2 },
  empty: { fontSize: FontSize.sm, color: Palette.muted, paddingHorizontal: 10, paddingBottom: 10 },
  list: { maxHeight: ROW_H * 6 },
  row: { flexDirection: 'row', alignItems: 'center', height: ROW_H, paddingHorizontal: 6, gap: 6, borderLeftWidth: 2, borderLeftColor: 'transparent' },
  rowOn: { backgroundColor: Palette.panel, borderLeftColor: Palette.accent },
  rowHidden: { opacity: 0.45 },
  thumb: { width: THUMB, height: THUMB, borderRadius: 4, overflow: 'hidden', backgroundColor: Palette.chromeDeepest },
  textThumb: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  nameWrap: { flex: 1, minWidth: 0 },
  name: { fontSize: FontSize.label, color: Palette.ink2 },
  nameOn: { color: Palette.ink, fontWeight: Weight.semibold },
  rename: { flex: 1, minWidth: 0, fontSize: FontSize.label, color: Palette.ink, paddingVertical: 2, paddingHorizontal: 6, borderRadius: 4, backgroundColor: Palette.panel },
  orderBtns: { flexDirection: 'row', gap: 2 },
  tiny: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 4 },
  tinyText: { fontSize: 12, color: Palette.ink2 },
  tinyDanger: { color: Palette.danger },
  tinyDim: { opacity: 0.4 },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.25 },
});

/** MIC-086 ('dev'): the house rules on the tray's own controls. */
const V2_ROW = 48;
const v2 = StyleSheet.create({
  floating: { width: 360 },
  head: { height: 44 },
  text: { fontSize: FontSize.label },
  list: { maxHeight: V2_ROW * 5 },
  row: { height: V2_ROW, gap: 2 },
  thumb: { width: 32, height: 32 },
  tiny: { width: 44, height: 44, borderRadius: Radius.control },
  tinyText: { fontSize: 16 },
  heading: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.muted, letterSpacing: 0.5, textTransform: 'uppercase' },
  item: { borderLeftWidth: 2, borderLeftColor: 'transparent', paddingHorizontal: 6 },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: V2_ROW, gap: 2 },
  pick: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  // Indented to the name's left edge (32 thumb + 8 gap).
  second: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 40, paddingBottom: 4 },
});
