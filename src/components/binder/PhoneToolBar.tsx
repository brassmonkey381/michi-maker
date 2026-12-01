/**
 * THE PHONE EDITOR'S TOOL BAR (owner, 2026-11-05, picking option C from the phone mock-ups): one
 * row at the bottom of the screen, in thumb reach, with the next action filled in the middle.
 * The header above it drops to one row, so the page gets the height the old tool rows took.
 *
 *   Add      opens the card browser on the first empty pocket of this page. Cards and your own
 *            art both go in through that one sheet (owner: "combine Art and Add a card").
 *   Select   multi-select, the way Similar is searched over one or several cards. The same chip
 *            as the page edge's (owner, 2026-11-05): ⊕, and pressed again with pockets chosen it
 *            opens their actions rather than dropping them.
 *   Complete the raised one: fills the empty pockets from what the page holds.
 *   Arrange  the cards this page has, seated several ways.
 *   Settings everything else: this page's tools (redo, your art, send, delete) and how the
 *            binder looks, in one sheet (owner, 2026-11-05: "replace More with Settings").
 *
 * No "+ Page" here: a turn past the last page grows the binder (BinderPages' step), as long as
 * that page holds something.
 */
import { SELECT_GLYPH, SELECT_ON, SELECT_WORD } from '@/constants/selectButton';
import { forwardRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FontSize, Palette, Radius, Shadows, Weight } from '@/constants/theme';
import { flag } from '@/lib/flags';

/**
 * MIC-086 ('dev'): a floating bar, so it keeps its own container; only its words come up to the
 * 13 pt floor. The tap target is each tab's whole column (pad, word and padding, over 44 pt), so
 * the owner's slim 30 pt pads stay.
 */
const MODAL_SHELL = flag('modal-shell');

export function PhoneToolBar({
  onAdd,
  onSelect,
  selectOn,
  selectCount,
  onSelectActions,
  onComplete,
  completeDisabled,
  completeRef,
  onArrange,
  onSettings,
  undo,
  onLayoutHeight,
  corner,
}: {
  /** Hung off the bar's top-right edge: the hand's spread and controls buttons (HandCorner). */
  corner?: React.ReactNode;
  /** MIC-017 phone-nav: Undo takes Settings' place (Settings moves to the header); a long press redoes. */
  undo?: { onUndo: () => void; onRedo: () => void; canUndo: boolean };
  onAdd: () => void;
  onSelect: () => void;
  selectOn: boolean;
  /** Pockets chosen so far; with any, the Select tab opens their actions (onSelectActions). */
  selectCount: number;
  onSelectActions: () => void;
  onComplete: () => void;
  completeDisabled: boolean;
  /** The seeded walkthrough measures Complete through this (BinderScreen's completeRef). */
  completeRef: React.RefObject<View | null>;
  onArrange: () => void;
  onSettings: () => void;
  onLayoutHeight: (h: number) => void;
}) {
  const insets = useSafeAreaInsets();
  // In a phone browser tab the browser's own bar already sits over the home-indicator area, so the
  // safe-area inset under the tabs was about half an inch of dead space above Safari's bar (owner,
  // 2026-11-29). Only a home-screen web app or the native app reaches that edge and needs it.
  const bottomPad = Platform.OS === 'web' && !inStandaloneWebApp() ? 4 : Math.max(insets.bottom, 10);
  return (
    <View
      style={[styles.bar, { paddingBottom: bottomPad }]}
      onLayout={(e) => onLayoutHeight(e.nativeEvent.layout.height)}
      testID="phone-tool-bar">
      {corner ? (
        <View style={styles.corner} pointerEvents="box-none">
          {corner}
        </View>
      ) : null}
      <Tab glyph="＋" word="Add" label="Add a card or a picture to this page" onPress={onAdd} testID="phone-tab-add" />
      <Tab
        glyph={SELECT_GLYPH}
        word={SELECT_WORD}
        label={selectOn ? (selectCount > 0 ? `Actions for ${selectCount} selected pockets` : 'Stop selecting') : 'Select several pockets'}
        on={selectOn}
        onColor={SELECT_ON}
        count={selectOn ? selectCount : 0}
        onPress={selectOn && selectCount > 0 ? onSelectActions : onSelect}
        testID="phone-tab-select"
      />
      {/* Wrapped so the walkthrough can measure it; collapsable={false} keeps the wrapper real on Android. */}
      <View ref={completeRef} collapsable={false} style={styles.raisedWrap}>
        <Pressable
          onPress={onComplete}
          disabled={completeDisabled}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityState={{ disabled: completeDisabled }}
          accessibilityLabel="Complete this page: fill the empty pockets from the cards already here"
          testID="tool-complete"
          style={({ pressed }) => [styles.raised, completeDisabled && styles.raisedOff, pressed && !completeDisabled && styles.pressed]}>
          <Text style={styles.raisedGlyph}>✦</Text>
        </Pressable>
        <Text style={[styles.word, MODAL_SHELL && v2.word, styles.wordHot]}>Complete</Text>
      </View>
      <Tab glyph="☷" word="Arrange" label="Arrange the cards on this page" onPress={onArrange} testID="tool-arrange" />
      {undo ? (
        <Tab glyph="↶" word="Undo" label="Undo. Press and hold to redo." onPress={undo.onUndo} onLongPress={undo.onRedo} disabled={!undo.canUndo} testID="tool-undo" />
      ) : (
        <Tab glyph="⚙" word="Settings" label="Settings: this page's tools and how the binder looks" onPress={onSettings} testID="binder-settings-btn" />
      )}
    </View>
  );
}

/** A web app opened from the home screen draws to the bottom edge itself, like the native app. */
function inStandaloneWebApp(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

const Tab = forwardRef<View, { glyph: string; word: string; label: string; on?: boolean; onColor?: string; count?: number; onPress: () => void; onLongPress?: () => void; disabled?: boolean; testID: string }>(function Tab(
  { glyph, word, label, on = false, onColor, count = 0, onPress, onLongPress, disabled = false, testID },
  ref,
) {
  return (
    <Pressable
      ref={ref}
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      testID={testID}
      style={({ pressed }) => [styles.tab, pressed && styles.pressed, disabled && { opacity: 0.4 }]}>
      <View style={[styles.icon, on && styles.iconOn, on && onColor ? { backgroundColor: onColor } : null]}>
        <Text style={[styles.glyph, on && styles.glyphOn]}>{glyph}</Text>
        {count > 0 ? (
          <View style={[styles.count, MODAL_SHELL && v2.count]} testID={`${testID}-count`}>
            <Text style={[styles.countText, MODAL_SHELL && v2.countText]}>{count}</Text>
          </View>
        ) : null}
      </View>
      <Text style={[styles.word, MODAL_SHELL && v2.word, on && styles.wordHot, on && onColor ? { color: onColor } : null]} numberOfLines={MODAL_SHELL ? 1 : undefined}>
        {word}
      </Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    // THE TABS SHARE THE WIDTH (owner, 2026-11-07: "they look kind of odd at their current
    // spacing ... dynamically stretch"): each tab is a flex column and its button fills it, so
    // five pads span a small phone edge to edge; Complete's column is a little wider.
    justifyContent: 'space-between',
    gap: 6,
    // Slimmer since 2026-11-29 (owner): pads 34 to 30, top padding 6 to 3. hitSlop keeps the taps at 44.
    paddingTop: 3,
    paddingHorizontal: 8,
    borderTopWidth: 1,
    borderTopColor: Palette.hairline,
    backgroundColor: Palette.surface,
    zIndex: 30,
  },
  corner: { position: 'absolute', right: 10, bottom: '100%', marginBottom: 6 },
  tab: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: 2 },
  icon: { alignSelf: 'stretch', height: 30, borderRadius: Radius.control, backgroundColor: Palette.accentSoft, alignItems: 'center', justifyContent: 'center' },
  iconOn: { backgroundColor: Palette.accent },
  count: {
    position: 'absolute',
    top: -6,
    right: -8,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: Palette.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { fontSize: 11, lineHeight: 14, fontWeight: Weight.bold, color: Palette.surface },
  glyph: { fontSize: FontSize.md, lineHeight: 20, color: Palette.ink },
  glyphOn: { color: Palette.accentText },
  word: { fontSize: FontSize.xs, fontWeight: Weight.semibold, color: Palette.ink2 },
  wordHot: { color: Palette.accent },
  // No longer raised (owner, 2026-11-29): its top edge lines up with the other pads; the accent fill marks it.
  raisedWrap: { flex: 1.25, minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: 2 },
  raised: {
    alignSelf: 'stretch',
    height: 30,
    borderRadius: Radius.control,
    backgroundColor: Palette.accent,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.page,
  },
  raisedOff: { opacity: 0.35 },
  raisedGlyph: { fontSize: 20, lineHeight: 22, color: Palette.accentText },
  pressed: { opacity: 0.6 },
});

const v2 = StyleSheet.create({
  word: { fontSize: FontSize.label },
  count: { minWidth: 20, height: 20, borderRadius: 10, top: -7 },
  countText: { fontSize: FontSize.label, lineHeight: 16 },
});
