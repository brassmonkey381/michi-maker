/**
 * THE ARTWORK PANEL, DOCKED — the left-hand half of the two-panel editor.
 *
 * Same panel either way; this only decides where it is drawn. Docked it is a column pinned to an
 * edge with no scrim, so the binder beside it stays visible AND clickable — you can keep tapping
 * pockets while it is open, which is the entire reason for having it beside the page instead of
 * over it. Too narrow to dock, it opens as a centred modal instead: covering the binder honestly
 * for a moment beats sitting beside it in a column too thin to show a piece.
 *
 * It exists as its own component rather than a second CardPicker because the two panels are not
 * interchangeable. Only one card browser may be mounted at a time — `browseState` in
 * tcgscan-browse is a module-level singleton that every CatalogBrowser hydrates from and writes
 * back to, and `sendBrowseCommand` is a broadcast — so two browsers would silently corrupt each
 * other's query, sort and similarity state. One browser, one tray.
 */
import { useState, type ReactNode } from 'react';
import Animated from 'react-native-reanimated';

import { CARD_PICKER_RAIL_WIDTH } from '@/components/binder/CardPicker';
import { DockRailFace, markDockOpened } from '@/components/binder/DockRailFace';
import { useDockResize } from '@/components/binder/DockResizeHandle';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { ArtistShelf } from '@/components/binder/ArtistShelf';
import { UPLOAD_RULE } from '@/constants/uploadRule';
import { ArtUploadButton } from '@/components/binder/ArtUploadButton';
import { ArtworkPanel } from '@/components/binder/ArtworkPanel';
import { ThemedView } from '@/components/themed-view';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { sheet } from '@/constants/ui';
import type { ArtAttribution } from '@/data/artworkLibrary';
import type { SavedSlice } from '@/data/savedSlices';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Field, Segmented } from '@/components/ui/modal/ModalParts';
import { TextAction } from '@/components/ui/modal/parts/B';
import { flag } from '@/lib/flags';

/**
 * MIC-086 ('dev'): too narrow to dock, the panel opens on the one modal shell: the shell's × in
 * place of "Close Art Dock", the tabs as a 44 pt Segmented. Docked and the rail are unchanged.
 */
const MODAL_SHELL = flag('modal-shell');
type DockTab = 'art' | 'insert' | 'cover';
const TAB_LABEL: Record<DockTab, string> = { art: 'Artwork', insert: 'Inserts', cover: 'Cover' };

/** The tonal inserts, the same set the picker's Insert tab offered. */
const INSERT_COLOURS = [
  '#1F2937',
  '#374151',
  '#6B7280',
  '#9CA3AF',
  '#E5E7EB',
  '#FEF3C7',
  '#FDE68A',
  '#FCA5A5',
  '#BFDBFE',
  '#A7F3D0',
  '#DDD6FE',
  '#F5D0FE',
];

export interface ArtworkDockProps {
  visible: boolean;
  /** Collapsed to a rail: always present, always in the same place (CARD_PICKER_RAIL_WIDTH). */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /** False when the window cannot spare the width — the panel becomes a centred modal instead. */
  docked: boolean;
  /** Elastic: whatever the page did not need. */
  width: number;
  /** Which edge. The picker takes the right, so this is the left, but neither is hard-coded here. */
  side?: 'left' | 'right';
  onClose: () => void;
  armedId: string | null;
  onArm: (slice: SavedSlice | null) => void;
  onDragStart: (slice: SavedSlice) => void;
  onDrop: (slice: SavedSlice, windowX: number, windowY: number) => void;
  onRemove: (slice: SavedSlice) => void;
  onNewSlice: () => void;
  /** See ArtworkPanel: which pieces are placed somewhere, for the filter and Tidy up. */
  usedSignatures?: ReadonlySet<string>;
  onToast?: (message: string) => void;
  /** Inserts live on this side too — see the tab note below. */
  onPickInsert?: (color: string, rowSpan: number, colSpan: number) => void;
  /** A picture insert, one pocket, from an upload or the artists shelf (see CardPicker's). */
  onPickPictureInsert?: (imageUrl: string, attribution: ArtAttribution) => void;
  onClear?: () => void;
  /** Dragging the inner edge — see the same props on CardPicker. */
  onResize?: (px: number) => void;
  onResizeReset?: () => void;
  resizeMin?: number;
  resizeMax?: number;
  /**
   * THE COVER'S OWN TOOLS, when a cover surface is the thing being decorated.
   *
   * They used to sit under the binder: a name, a hint and a row of nine buttons, three lines of
   * chrome that pushed the pages down and were the last reason /binder ever scrolled. They belong
   * here — decorating a cover is exactly the work this panel is for, and a panel is the one place
   * in this layout that costs the pages nothing.
   */
  coverTools?: ReactNode;
  /**
   * THE LAYERS TRAY, under the head on EVERY tab. Fetching a piece from Artwork must not lose
   * sight of what is already on the cover, so the stack stays put while the tab changes.
   */
  coverLayers?: ReactNode;
  ghostOn: SharedValue<number>;
  ghostX: SharedValue<number>;
  ghostY: SharedValue<number>;
}

export function ArtworkDock({
  visible,
  collapsed = false,
  onToggleCollapsed,
  docked,
  width,
  side = 'left',
  onClose,
  onPickInsert,
  onPickPictureInsert,
  onClear,
  coverTools,
  coverLayers,
  onResize,
  onResizeReset,
  resizeMin = 0,
  resizeMax = 0,
  shell = MODAL_SHELL,
  ...panel
}: ArtworkDockProps & { /** MIC-086: the narrow-window modal on the one shell (default: the flag). */ shell?: boolean }) {
  const { height: winH } = useWindowDimensions();
  /**
   * ART AND INSERTS, because both are "something that is not a card" and both belong on the side
   * the card browser is not on. Splitting them across the two panels would have put one non-card
   * thing beside the cards and the other opposite it, for no reason a person could name.
   */
  const [tab, setTab] = useState<'art' | 'insert' | 'cover'>('art');
  const [insertError, setInsertError] = useState<string | null>(null);
  // The inner edge is whichever border faces the page, so it is the opposite of `side`. Declared
  // with the other hooks, above every early return, so its order never varies.
  const dockResize = useDockResize({
    edge: side === 'left' ? 'right' : 'left',
    width,
    minWidth: resizeMin,
    maxWidth: resizeMax,
    enabled: !!onResize,
    onCommit: onResize ?? (() => {}),
    onReset: onResizeReset,
    // Folds away toward its own edge, where its rail lives.
    onCollapse: onToggleCollapsed,
    collapseChevron: side === 'left' ? '‹' : '›',
  });
  const tabs = (['art', ...(onPickInsert ? (['insert'] as const) : []), ...(coverTools ? (['cover'] as const) : [])] as const) as readonly ('art' | 'insert' | 'cover')[];
  /**
   * Touching a cover surface IS the request to decorate it, so the panel comes to the front on the
   * cover tab by itself — and steps back to Artwork when the cover is let go, rather than leaving
   * a tab selected that no longer has anything behind it.
   *
   * Adjusted during render against the previous value rather than in an effect: an effect would
   * paint the old tab first and then correct it, which is a visible flicker on the one interaction
   * this panel exists to serve.
   */
  const hasCover = coverTools != null;
  const [sawCover, setSawCover] = useState(hasCover);
  if (sawCover !== hasCover) {
    setSawCover(hasCover);
    setTab(hasCover ? 'cover' : 'art');
  }

  if (!visible) return null;

  // COLLAPSED: a rail on the same edge, holding the same width in the layout it always holds. The
  // panel is never absent while editing — it is either open or it is this.
  if (collapsed) {
    return (
      <Pressable
        testID="artwork-rail"
        onPress={() => {
          markDockOpened();
          onToggleCollapsed?.();
        }}
        accessibilityRole="button"
        accessibilityState={{ expanded: false }}
        accessibilityLabel="Expand your artwork and inserts"
        style={[
          styles.rail,
          // A heavy edge on the page-facing side, as the card rail wears (see CardPicker.rail).
          side === 'left'
            ? { left: 0, borderRightWidth: 3, borderRightColor: Palette.accent }
            : { right: 0, borderLeftWidth: 3, borderLeftColor: Palette.accent },
        ]}>
        <DockRailFace label="Art" chevron={side === 'left' ? '▸' : '◂'} />
      </Pressable>
    );
  }

  const tabContent =
    tab === 'cover' && coverTools ? (
        <ScrollView style={styles.coverBody} contentContainerStyle={styles.coverScroll} keyboardShouldPersistTaps="handled">
          {coverTools}
        </ScrollView>
      ) : tab === 'art' ? (
        <ArtworkPanel {...panel} />
      ) : shell ? (
        // Round 6 (18): Field headings, 13 pt text, Leave empty as a 44 pt text action.
        <ScrollView contentContainerStyle={styles.insertScrollV2} showsVerticalScrollIndicator={false}>
          <Field label="Colours">
            <Text style={styles.insertTextV2}>A plain colour behind a pocket: a divider, a spacer, or a rest between runs of cards.</Text>
            <View style={styles.swatches}>
              {INSERT_COLOURS.map((c) => (
                <Pressable
                  key={c}
                  onPress={() => onPickInsert?.(c, 1, 1)}
                  accessibilityRole="button"
                  accessibilityLabel={`Insert ${c}`}
                  style={[styles.swatch, { backgroundColor: c }]}
                />
              ))}
            </View>
          </Field>
          {onPickPictureInsert ? (
            <Field label="Picture insert" testID="insert-picture">
              <Text style={styles.uploadRule}>{UPLOAD_RULE}</Text>
              <View style={styles.uploadRow}>
                <ArtUploadButton
                  onUploaded={(hosted) => {
                    setInsertError(null);
                    onPickPictureInsert(hosted, { sourceName: 'your upload', origin: 'upload' });
                  }}
                  onError={setInsertError}
                />
                <Text style={[styles.insertTextV2, styles.flex1]}>A picture of your own in one pocket.</Text>
              </View>
              {insertError ? <Text style={[styles.insertError, styles.insertErrorV2]}>{insertError}</Text> : null}
              <ArtistShelf surface="slot" onPick={(hosted, attribution) => onPickPictureInsert(hosted, attribution)} testID="insert-artists" />
            </Field>
          ) : null}
          {onClear ? (
            <View style={styles.clearRowV2}>
              <TextAction label="Leave the pocket empty" onPress={onClear} testID="insert-clear" />
            </View>
          ) : null}
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.insertScroll} showsVerticalScrollIndicator={false}>
          <Text style={styles.insertHint}>
            A plain colour behind a pocket — a divider, a spacer, or a rest between runs of cards.
          </Text>
          <View style={styles.swatches}>
            {INSERT_COLOURS.map((c) => (
              <Pressable
                key={c}
                onPress={() => onPickInsert?.(c, 1, 1)}
                accessibilityRole="button"
                accessibilityLabel={`Insert ${c}`}
                style={[styles.swatch, { backgroundColor: c }]}
              />
            ))}
          </View>
          {onPickPictureInsert ? (
            <View style={styles.pictureInsert} testID="insert-picture">
              <Text style={styles.insertTitle}>Picture insert</Text>
              <Text style={styles.uploadRule}>{UPLOAD_RULE}</Text>
              <View style={styles.uploadRow}>
                <ArtUploadButton
                  onUploaded={(hosted) => {
                    setInsertError(null);
                    onPickPictureInsert(hosted, { sourceName: 'your upload', origin: 'upload' });
                  }}
                  onError={setInsertError}
                />
                <Text style={styles.insertHint}>A picture of your own in one pocket. Drag its corner to make it bigger.</Text>
              </View>
              {insertError ? <Text style={styles.insertError}>{insertError}</Text> : null}
              <ArtistShelf surface="slot" onPick={(hosted, attribution) => onPickPictureInsert(hosted, attribution)} testID="insert-artists" />
            </View>
          ) : null}
          {onClear ? (
            <Pressable onPress={onClear} style={styles.clearBtn} accessibilityRole="button">
              <Text style={styles.clearText}>Leave the pocket empty</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      );
  const body = (
    <>
      <View style={styles.head}>
        <View style={styles.tabs}>
          {tabs.length > 1
            ? tabs.map((t) => (
                <Pressable
                  key={t}
                  onPress={() => setTab(t)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: tab === t }}
                  style={[styles.tab, tab === t && styles.tabOn]}>
                  <Text style={[styles.tabText, tab === t && styles.tabTextOn]}>
                    {t === 'art' ? 'Artwork' : t === 'insert' ? 'Inserts' : 'Cover'}
                  </Text>
                </Pressable>
              ))
            : null}
        </View>
        {/* Named for what it closes, like the card browser's: "Done" beside the binder's own
            Done was two different endings one control apart. */}
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          style={({ pressed }) => [styles.closeBtn, pressed && styles.closeBtnPressed]}>
          <Text style={styles.closeBtnText}>Close Art Dock</Text>
        </Pressable>
      </View>
      {coverLayers ? <View style={styles.layersSlot}>{coverLayers}</View> : null}
      {tabContent}
    </>
  );
  if (docked) {
    return (
      <Animated.View
        testID="artwork-dock"
        style={[
          styles.dock,
          dockResize.widthStyle,
          // The border goes on the side facing the page, whichever edge this is.
          side === 'left'
            ? { left: 0, borderRightWidth: 1, borderRightColor: Palette.hairlineStrong }
            : { right: 0, borderLeftWidth: 1, borderLeftColor: Palette.hairlineStrong },
        ]}>
        {dockResize.handle}
        {body}
      </Animated.View>
    );
  }

  if (shell) {
    return (
      <ModalShell title="Art" onClose={onClose} width={640} testID="artwork-modal-v2">
        {tabs.length > 1 ? (
          <Segmented<DockTab> value={tab} options={tabs.map((t) => ({ value: t, label: TAB_LABEL[t] }))} onChange={setTab} testID="artwork-tabs" />
        ) : null}
        {coverLayers ? <View>{coverLayers}</View> : null}
        {/* A fixed height: the Artwork tab is a FlatList that fills its parent, and the shell's
            body is a ScrollView with no height of its own to give it. */}
        <View style={{ height: Math.max(320, Math.min(560, Math.round(winH * 0.6))) }}>{tabContent}</View>
      </ModalShell>
    );
  }

  // Not enough width to sit beside the page. A centred sheet, not an edge column: a 300px column
  // pinned to the side of a narrow window is neither one thing nor the other.
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={sheet.dialogBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <ThemedView type="backgroundElement" testID="artwork-modal" style={styles.modalCard}>
          {body}
        </ThemedView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  dock: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: Palette.surface,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
    // Above the page, below the drag ghost (100) and the floating layers tray (80) — the same band the
    // card picker's dock sits in, on the opposite edge.
    zIndex: 70,
  },
  modalCard: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '86%',
    alignSelf: 'center',
    borderRadius: Radius.panel,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
  },
  rail: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: CARD_PICKER_RAIL_WIDTH,
    backgroundColor: Palette.panel,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 70,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 6, gap: Spacing.two },
  tabs: { flexDirection: 'row', gap: 4 },
  coverScroll: { paddingBottom: Spacing.three },
  coverBody: { flex: 1, minHeight: 0 },
  layersSlot: { marginBottom: Spacing.two },
  tab: { paddingVertical: 4, paddingHorizontal: 10, borderRadius: Radius.pill },
  tabOn: { backgroundColor: Palette.panel },
  tabText: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.muted2 },
  tabTextOn: { color: Palette.ink2 },
  insertScroll: { gap: Spacing.three, paddingBottom: Spacing.four },
  insertHint: { fontSize: FontSize.sm, color: Palette.muted2, lineHeight: 16 },
  pictureInsert: { gap: Spacing.two },
  insertTitle: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.ink },
  uploadRule: { fontSize: FontSize.label, color: Palette.ink2, lineHeight: 18 },
  uploadRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  insertError: { fontSize: FontSize.sm, color: Palette.danger },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  swatch: { width: 56, height: 78, borderRadius: Radius.thumb, borderWidth: 1, borderColor: Palette.hairline },
  clearBtn: { paddingVertical: 8, alignSelf: 'flex-start' },
  clearText: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.muted2 },
  /** The app's primary chip, as the card browser's and "Done Editing" wear. Slightly tighter than
   *  those two because it shares its row with the Artwork / Inserts / Cover tabs. */
  closeBtn: { paddingVertical: 7, paddingHorizontal: 14, borderRadius: Radius.pill, backgroundColor: Palette.accent },
  closeBtnPressed: { opacity: 0.7 },
  closeBtnText: { fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.accentText },
  insertScrollV2: { gap: Spacing.four, paddingBottom: Spacing.four },
  insertTextV2: { fontSize: FontSize.label, color: Palette.muted2, lineHeight: 18 },
  insertErrorV2: { fontSize: FontSize.label },
  flex1: { flex: 1, minWidth: 0 },
  clearRowV2: { alignItems: 'flex-start' },
});
