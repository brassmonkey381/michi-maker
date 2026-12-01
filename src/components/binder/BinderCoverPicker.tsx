/**
 * CHOOSING WHICH BINDER YOUR PAGES LIVE IN.
 *
 * Two decisions, in the order anyone actually makes them: which binder, then which colour. The
 * preview beside them is the real renderer at a smaller size, not an illustration of it, so what
 * you pick is exactly what you get, down to the thread.
 *
 * A model carries its own page grid, and switching between a 9-pocket and a 12-pocket binder does
 * NOT re-page anything: the pages a binder already has are the owner's, and silently regridding
 * them would move cards. The mismatch is stated instead, and left to them.
 */
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { CoverSurface } from '@/components/binder/BinderCover';
import { ThemedText } from '@/components/themed-text';
import { Segmented } from '@/components/ui/modal/ModalParts';
import { Palette, Spacing, Weight } from '@/constants/theme';
import {
  BINDER_MODELS,
  binderColourway,
  binderModel,
  COVER_SURFACES,
  COVER_SURFACE_LABELS,
  type BinderModel,
} from '@/data/binderModels';
import type { BinderCover, DemoBinder } from '@/data/binderTypes';

/** Whether a binder's pages match what this model's sheets actually hold. */
function pageMismatch(binder: DemoBinder, model: BinderModel): string | null {
  const off = binder.pages.filter((p) => p.rows !== model.rows || p.cols !== model.cols).length;
  if (off === 0) return null;
  const all = off === binder.pages.length;
  return `${all ? 'Your pages are' : `${off} of your pages are`} not ${model.cols}x${model.rows}. They are left exactly as they are; nothing is re-paged.`;
}

/** MIC-086 round 6 (row 51): the four surfaces as one Segmented on a phone-width sheet. */
const SURFACE_SEG_LABELS: Record<(typeof COVER_SURFACES)[number], string> = {
  front: 'Front',
  frontInside: 'Inside front',
  backInside: 'Inside back',
  back: 'Back',
};

export function BinderCoverPicker({
  binder,
  onChange,
  shell = false,
}: {
  binder: DemoBinder;
  /** A cover, or null for "no binder" (the shell and anything placed on it are removed). */
  onChange: (cover: BinderCover | null) => void;
  /**
   * MIC-086 round 6: drawn inside the modal shell. Swatches get 44 pt taps and a check on the
   * picked one, and below 500 px the picker stacks: picture, surfaces as a Segmented, then the
   * full list (the sheet scrolls, not an inner list).
   */
  shell?: boolean;
}) {
  const { width: windowWidth } = useWindowDimensions();
  const stacked = shell && windowWidth < 500;
  const current = binder.cover;
  // ON BY DEFAULT when a cover is first chosen (owner, 2026-10-13); a binder that already has one
  // keeps whatever its owner set.
  const showCover = current ? current.showCover : true;
  const model = binderModel(current?.modelId);
  const colour = binderColourway(model, current?.colourway);
  // Which of the four surfaces the preview is showing. The front is what anyone wants to see first.
  const [surface, setSurface] = useState<(typeof COVER_SURFACES)[number]>('front');

  const choose = (next: BinderModel) => {
    // Keep the colourway if the new model sells one by that name, else take its default.
    const keep = next.colourways.some((c) => c.id === current?.colourway);
    onChange({
      modelId: next.id,
      colourway: keep && current ? current.colourway : next.defaultColourway,
      surfaces: current?.surfaces,
      // Changing the binder must not silently switch "show this cover on the shelf" back off.
      showCover,
    });
  };

  const mismatch = pageMismatch(binder, model);

  const List = stacked ? View : ScrollView;
  const listProps = stacked ? { style: styles.listInner } : { style: styles.list, contentContainerStyle: styles.listInner };

  return (
    <View style={[styles.wrap, stacked && styles.wrapStacked]}>
      <View style={[styles.previewCol, stacked && styles.previewColStacked]}>
        <CoverSurface model={model} colourwayId={colour.id} surface={surface} width={200} />
        {stacked ? (
          <View style={styles.segWrap}>
            <Segmented
              value={surface}
              onChange={setSurface}
              testID="binder-cover-surface"
              options={COVER_SURFACES.map((id) => ({ value: id, label: SURFACE_SEG_LABELS[id] }))}
            />
          </View>
        ) : (
        <View style={styles.surfaceRow}>
          {COVER_SURFACES.map((id) => (
            <Pressable
              key={id}
              onPress={() => setSurface(id)}
              style={[
                styles.chip,
                surface === id && styles.chipOn,
              ]}>
              <ThemedText type="small" style={surface === id ? styles.chipOnText : undefined}>
                {COVER_SURFACE_LABELS[id]}
              </ThemedText>
            </Pressable>
          ))}
        </View>
        )}
      </View>

      <List {...listProps}>
        {/* NO BINDER (owner, 2026-10-13): the way back to bare pages, and the way to drop a cover
            that was picked by mistake. It is the first entry so it is a choice like the others. */}
        <Pressable
          onPress={() => (current ? onChange(null) : undefined)}
          accessibilityRole="button"
          accessibilityState={{ selected: !current }}
          testID="binder-cover-none"
          style={[styles.model, !current && styles.modelOn]}>
          <ThemedText type="smallBold">No binder cover</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {current
              ? 'Remove the cover. Anything placed on its covers goes with it.'
              : shell
                ? 'The pages on their own, no shell.'
                : 'The pages on their own, no shell. Pick a binder below to give them one.'}
          </ThemedText>
        </Pressable>
        {BINDER_MODELS.map((m) => {
          const on = !!current && m.id === model.id;
          return (
            <Pressable
              key={m.id}
              onPress={() => choose(m)}
              style={[styles.model, on && styles.modelOn]}>
              <ThemedText type="smallBold">{m.name}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {m.brand} · {m.cols}x{m.rows} pockets · {m.sheets} sheets · up to {m.capacity} cards
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" style={styles.blurb}>
                {m.blurb}
              </ThemedText>
              {on ? (
                <View style={[styles.swatchRow, shell && styles.swatchRowShell]}>
                  {m.colourways.map((c) =>
                    shell ? (
                      // 44 pt tap around the 28 pt dot; picked = accent ring + tick.
                      <Pressable
                        key={c.id}
                        onPress={() => onChange({ modelId: m.id, colourway: c.id, surfaces: current?.surfaces, showCover })}
                        accessibilityLabel={c.name}
                        accessibilityState={{ selected: c.id === colour.id }}
                        style={styles.swatchHit}>
                        <View style={[styles.swatchRing, c.id === colour.id && styles.swatchRingOn]}>
                          <View style={[styles.swatch, styles.swatchShell, { backgroundColor: c.shell, borderColor: c.stitch }]}>
                            {c.id === colour.id ? <Text style={styles.swatchTick}>{'\u2713'}</Text> : null}
                          </View>
                        </View>
                      </Pressable>
                    ) : (
                    <Pressable
                      key={c.id}
                      onPress={() => onChange({ modelId: m.id, colourway: c.id, surfaces: current?.surfaces, showCover })}
                      accessibilityLabel={c.name}
                      style={[
                        styles.swatch,
                        { backgroundColor: c.shell, borderColor: c.id === colour.id ? Palette.accent : c.stitch },
                        c.id === colour.id && styles.swatchOn,
                      ]}
                    />
                    ),
                  )}
                </View>
              ) : null}
              {on ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {colour.name}
                </ThemedText>
              ) : null}
            </Pressable>
          );
        })}
        {mismatch ? (
          <ThemedText type="small" themeColor="textSecondary" style={styles.note}>
            {mismatch}
          </ThemedText>
        ) : null}
      </List>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
  wrapStacked: { flexDirection: 'column', alignItems: 'stretch' },
  previewCol: { alignItems: 'center', gap: Spacing.two },
  previewColStacked: { gap: Spacing.three },
  segWrap: { alignSelf: 'stretch' },
  surfaceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center', maxWidth: 210 },
  chip: {
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  chipOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  chipOnText: { color: Palette.accentText },
  list: { flex: 1, maxHeight: 420 },
  listInner: { gap: Spacing.two, paddingBottom: Spacing.two },
  model: {
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    borderRadius: 12,
    padding: Spacing.two,
    gap: 4,
  },
  modelOn: { borderColor: Palette.accent, backgroundColor: Palette.accentSoft },
  blurb: { marginTop: 2 },
  swatchRow: { flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 2 },
  swatchOn: { borderWidth: 3 },
  swatchRowShell: { gap: 0, marginTop: 2, marginLeft: -8 },
  swatchHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  swatchRing: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  swatchRingOn: { borderColor: Palette.accent },
  swatchShell: { alignItems: 'center', justifyContent: 'center' },
  swatchTick: { color: Palette.white, fontSize: 13, fontWeight: Weight.bold, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 2 },
  note: { marginTop: Spacing.one },
});
