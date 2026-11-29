/**
 * THE CARD TRAY (owner, 2026-10-21: "a scratch work dock / tray"): the cards that are in this
 * binder but on no page. A card taken off a page while rearranging, or displaced from a full page
 * by an Arrange template, waits here and goes back into any pocket on any page.
 *
 * Sits at the head of the Cards side, docked or as a sheet, so the place cards come FROM is also
 * the place they wait. Same handling as the slice tray's chips, on purpose: drag a card onto a
 * pocket (web/desktop), or tap it then tap a pocket; a pocket's own bar has "Tray" to send a card
 * here, and a card dragged off a page onto this strip lands here too (BinderScreen measures it).
 * The × discards the card from the binder; Undo brings it back.
 *
 * Store-backed (DemoBinder.tray), so it survives reload and undo. Pure presentation: the drop
 * hit-test and every store call live in BinderScreen, which owns the page grids.
 */
import { Image } from 'expo-image';
import { memo, useMemo, useState, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS, type SharedValue } from 'react-native-reanimated';

import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import type { DemoSlot } from '@/data/binderTypes';
import { cardThumbUrl } from '@/lib/catalogConfig';

const CHIP_W = 56;
const CHIP_H = 78;
/** Twice the chip (owner, 2026-11-05: "a large image for all the cards in the tray"). */
const LARGE = 2;

export function CardTray({
  slots,
  armedId,
  onArm,
  onDragStart,
  onDrop,
  onRemove,
  onClear,
  large,
  onToggleLarge,
  ghostOn,
  ghostX,
  ghostY,
  trayRef,
}: {
  slots: readonly DemoSlot[];
  armedId: string | null;
  onArm: (slotId: string | null) => void;
  onDragStart: (slot: DemoSlot) => void;
  onDrop: (slot: DemoSlot, windowX: number, windowY: number) => void;
  onRemove: (slot: DemoSlot) => void;
  /** Empty the tray in one go (owner, 2026-10-22): one commit, one Undo. */
  onClear: () => void;
  /** Chips at twice the size; the switch sits in the header row, so the tray grows no taller shut. */
  large: boolean;
  onToggleLarge: () => void;
  ghostOn: SharedValue<number>;
  ghostX: SharedValue<number>;
  ghostY: SharedValue<number>;
  /** The strip's own view, so a card dragged off a page can be dropped onto it. */
  trayRef: RefObject<View | null>;
}) {
  // SHUT WHILE EMPTY (owner, 2026-10-25): the explainer cost two lines at the top of the picker
  // on every pocket, on a phone most of all. The header stays, and a tap opens the explainer; the
  // first card to land in the tray opens it on its own, so the card is never hidden.
  const [open, setOpen] = useState(slots.length > 0);
  const [hadCards, setHadCards] = useState(slots.length > 0);
  if (slots.length > 0 && !hadCards) {
    setHadCards(true);
    setOpen(true);
  }
  const ordered = useMemo(() => [...slots].sort((a, b) => a.col - b.col), [slots]);
  // AN EMPTY TRAY TAKES NO ROW ON A PHONE (owner, 2026-10-29): it has nothing to show, and the
  // row sat between the sheet's title and the search box. It appears the moment a card lands in
  // it, from the Tray button on a card's bar. Wide windows keep the row as the tray's handle.
  const narrow = useWindowDimensions().width < 500;
  if (narrow && ordered.length === 0) return <View ref={trayRef} collapsable={false} />;
  return (
    <View ref={trayRef} style={styles.tray} collapsable={false}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        style={styles.header}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}>
        <Text style={styles.headerTitle}>Tray{ordered.length ? ` · ${ordered.length}` : ''}</Text>
        <View style={styles.headerRight}>
          {ordered.length ? (
            <>
              {/* SMALL OR LARGE PICTURES, in the row the header already has. */}
              <View style={styles.sizeGroup} accessibilityRole="radiogroup">
                {(['S', 'L'] as const).map((k) => {
                  const on = (k === 'L') === large;
                  return (
                    <Pressable
                      key={k}
                      onPress={() => {
                        if (!on) onToggleLarge();
                      }}
                      hitSlop={6}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={k === 'L' ? 'Large pictures' : 'Small pictures'}
                      testID={`tray-size-${k}`}
                      style={[styles.sizeBtn, on && styles.sizeBtnOn]}>
                      <Text style={[styles.sizeText, on && styles.sizeTextOn]}>{k}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Pressable onPress={onClear} hitSlop={8} style={styles.clearBtn} accessibilityRole="button" accessibilityLabel="Clear the tray">
                <Text style={styles.clearBtnText}>Clear tray</Text>
              </Pressable>
            </>
          ) : null}
          <Text style={styles.chevron}>{open ? '▾' : '▸'}</Text>
        </View>
      </Pressable>
      {open ? (
        ordered.length === 0 ? (
          <Text style={styles.emptyText}>
            Drag cards off a page to keep them here.
          </Text>
        ) : (
          <View style={styles.strip}>
            {ordered.map((slot) => (
              <TrayChip
                key={slot.id}
                slot={slot}
                large={large}
                armed={slot.id === armedId}
                onArm={onArm}
                onDragStart={onDragStart}
                onDrop={onDrop}
                onRemove={onRemove}
                ghostOn={ghostOn}
                ghostX={ghostX}
                ghostY={ghostY}
              />
            ))}
          </View>
        )
      ) : null}
    </View>
  );
}

export const TrayChip = memo(function TrayChip({
  slot,
  large,
  armed,
  onArm,
  onDragStart,
  onDrop,
  onRemove,
  ghostOn,
  ghostX,
  ghostY,
  removeOnlyArmed,
  upOnly = false,
  size,
}: {
  /** The hand (MIC-017): an exact card size from its layout, instead of S or L. */
  size?: { w: number; h: number };
  /** The hand (MIC-017): the × shows only on the armed card, not on all 24. */
  removeOnlyArmed?: boolean;
  /** The phone hand's pages (owner, 2026-11-28): only an upward drag picks the card up; sideways is a page turn. */
  upOnly?: boolean;
  slot: DemoSlot;
  large: boolean;
  armed: boolean;
  onArm: (slotId: string | null) => void;
  onDragStart: (slot: DemoSlot) => void;
  onDrop: (slot: DemoSlot, windowX: number, windowY: number) => void;
  onRemove: (slot: DemoSlot) => void;
  ghostOn: SharedValue<number>;
  ghostX: SharedValue<number>;
  ghostY: SharedValue<number>;
}) {
  const gesture = useMemo(() => {
    const pan = upOnly
      ? Gesture.Pan().activeOffsetY([-8, 8]).failOffsetX([-14, 14])
      : Gesture.Pan().activeOffsetX([-8, 8]).activeOffsetY([-8, 8]);
    pan
      .onStart((e) => {
        ghostOn.value = 1;
        ghostX.value = e.absoluteX;
        ghostY.value = e.absoluteY;
        runOnJS(onDragStart)(slot);
      })
      .onUpdate((e) => {
        ghostX.value = e.absoluteX;
        ghostY.value = e.absoluteY;
      })
      .onEnd((e) => {
        ghostOn.value = 0;
        runOnJS(onDrop)(slot, e.absoluteX, e.absoluteY);
      })
      .onFinalize(() => {
        ghostOn.value = 0;
      });
    const tap = Gesture.Tap().onEnd(() => {
      runOnJS(onArm)(armed ? null : slot.id);
    });
    return Gesture.Exclusive(pan, tap);
  }, [slot, armed, upOnly, onArm, onDragStart, onDrop, ghostOn, ghostX, ghostY]);

  return (
    <View style={size ? null : styles.chipWrap}>
      <GestureDetector gesture={gesture}>
        <View style={[styles.chip, large && styles.chipLarge, size && { width: size.w, height: size.h }, armed && styles.chipArmed]} accessibilityRole="button" accessibilityLabel={armed ? 'Tray card, armed: tap a pocket to place it' : 'Tray card: tap to arm, or drag to a pocket'}>
          {slot.cardId ? (
            <Image source={{ uri: cardThumbUrl(slot.cardId, large || (size && size.w > 100) ? 'full' : 245) }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" transition={0} />
          ) : null}
        </View>
      </GestureDetector>
      {removeOnlyArmed && !armed ? null : (
      <Pressable onPress={() => onRemove(slot)} hitSlop={10} accessibilityLabel="Remove this card from the tray" style={styles.remove}>
        <Text style={styles.removeText}>×</Text>
      </Pressable>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  tray: {
    borderBottomWidth: 1,
    borderBottomColor: Palette.hairline,
    backgroundColor: Palette.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  headerTitle: { fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.ink2 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  clearBtn: { paddingVertical: 3, paddingHorizontal: 9, borderRadius: Radius.pill, backgroundColor: Palette.panel },
  clearBtnText: { fontSize: FontSize.sm, fontWeight: Weight.semibold, color: Palette.ink2 },
  chevron: { fontSize: FontSize.md, color: Palette.muted },
  emptyText: { fontSize: FontSize.sm, color: Palette.muted3, lineHeight: 17, paddingHorizontal: Spacing.three, paddingBottom: Spacing.three },
  strip: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  chipWrap: { paddingTop: 6, paddingRight: 6 },
  chip: {
    width: CHIP_W,
    height: CHIP_H,
    borderRadius: Radius.thumb,
    overflow: 'hidden',
    backgroundColor: Palette.chromeDeepest,
    borderWidth: 1,
    borderColor: Palette.controlBorder,
  },
  chipLarge: { width: CHIP_W * LARGE, height: CHIP_H * LARGE },
  chipArmed: { borderWidth: 2, borderColor: Palette.accent },
  sizeGroup: { flexDirection: 'row', borderRadius: Radius.pill, backgroundColor: Palette.panel, padding: 2 },
  sizeBtn: { paddingVertical: 2, paddingHorizontal: 8, borderRadius: Radius.pill },
  sizeBtnOn: { backgroundColor: Palette.accent },
  sizeText: { fontSize: FontSize.sm, fontWeight: Weight.bold, color: Palette.ink2 },
  sizeTextOn: { color: Palette.accentText },
  remove: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Palette.toast,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeText: { color: Palette.white, fontSize: FontSize.sm, fontWeight: Weight.bold, lineHeight: 14 },
});
