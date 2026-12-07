/**
 * MOVE THIS PAGE (owner, 2026-09-16). Opened with W while editing. Pick another page by number,
 * then either swap the two, or send this page to sit in front of that one. Both are one commit
 * on the undo stack, and both keep folded art on its pocket pairs the way the filmstrip drag does.
 */
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { PillButton, styles as controls } from '@/components/binder/inspector/controls';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { FontSize, Palette, Radius, Weight } from '@/constants/theme';
import type { DemoPage } from '@/data/binderTypes';
import type { PageStyle } from '@/data/pageStyle';
import { BinderGrid } from '@/components/binder/BinderGrid';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Field, NumberGrid, Segmented } from '@/components/ui/modal/ModalParts';
import { flag } from '@/lib/flags';

/** MIC-086 ('dev'): the sheet on the one modal shell: From -> To, a mode, a page, one Move button. */
const MODAL_SHELL = flag('modal-shell');
type Mode = 'before' | 'swap' | 'end';

export function MovePageSheet({
  pages,
  current,
  onClose,
  onSwap,
  onMoveBefore,
  pageStyle,
  shell = MODAL_SHELL,
}: {
  /** MIC-086: the binder's look, for the From / To pictures. */
  pageStyle?: PageStyle | null;
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
  pages: DemoPage[];
  /** 0-based index of the page being moved. */
  current: number;
  onClose: () => void;
  onSwap: (target: number) => void;
  /** Move the current page to sit in front of `target`; `pages.length` means to the end. */
  onMoveBefore: (target: number) => void;
}) {
  const [target, setTarget] = useState<number | null>(null);
  const label = (i: number) => (pages[i]?.title ? `${i + 1}: ${pages[i].title}` : `Page ${i + 1}`);
  const [mode, setMode] = useState<Mode>('before');
  if (shell) {
    const last = current === pages.length - 1;
    const ready = mode === 'end' ? !last : target != null;
    const where = mode === 'end' ? `After page ${pages.length}` : target == null ? 'Pick a page' : mode === 'swap' ? `Swap with page ${target + 1}` : `Before page ${target + 1}`;
    // Round 6 (31): the To box shows the real neighbour: the page it lands before, the page it
    // swaps with, or the last page it will follow.
    const to = mode === 'end' ? (last ? null : pages[pages.length - 1]) : target != null ? pages[target] : null;
    const go = () => {
      if (mode === 'end') onMoveBefore(pages.length);
      else if (target != null) (mode === 'swap' ? onSwap : onMoveBefore)(target);
    };
    return (
      <ModalShell
        title={`Move page ${current + 1}`}
        subtitle="Pick where it should go."
        onClose={onClose}
        testID="move-page-v2"
        secondary={{ label: 'Cancel', onPress: onClose }}
        primary={{ label: mode === 'swap' ? 'Swap pages' : 'Move page', onPress: go, disabled: !ready, testID: 'move-page-v2-go' }}>
        <View style={styles.fromTo}>
          <View style={styles.box}>
            <View style={styles.mini}>{pages[current] ? <BinderGrid page={pages[current]} width={72} pageStyle={pageStyle} outerEdge="right" /> : null}</View>
            <ThemedText type="small" themeColor="textSecondary">{`Page ${current + 1}`}</ThemedText>
          </View>
          <Text style={styles.arrow}>{mode === 'swap' ? '⇄' : '→'}</Text>
          <View style={styles.box}>
            <View style={[styles.mini, !to && styles.slot]}>{to ? <BinderGrid page={to} width={72} pageStyle={pageStyle} outerEdge="right" /> : null}</View>
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {where}
            </ThemedText>
          </View>
        </View>
        <Field label="Put it">
          <Segmented<Mode>
            value={mode}
            options={[
              { value: 'before', label: 'Before' },
              { value: 'swap', label: 'Swap with' },
              { value: 'end', label: 'At the end', disabled: last },
            ]}
            onChange={setMode}
            testID="move-page-v2-mode"
          />
        </Field>
        <Field label="Page" hint={mode === 'end' ? 'At the end needs no page.' : undefined}>
          <NumberGrid count={pages.length} value={target} current={current} onChange={setTarget} disabled={mode === 'end'} testID="move-page-v2-grid" />
        </Field>
      </ModalShell>
    );
  }
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <ThemedView type="backgroundElement" style={styles.card} testID="move-page-sheet">
          <View style={styles.head}>
            <ThemedText type="subtitle">Move page {current + 1}</ThemedText>
            <Pressable onPress={onClose} hitSlop={10}>
              <Text style={styles.done}>Cancel</Text>
            </Pressable>
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            Pick the other page, then choose what happens.
          </ThemedText>
          <ScrollView style={styles.grid} contentContainerStyle={styles.gridInner}>
            {pages.map((p, i) => {
              const me = i === current;
              const on = i === target;
              return (
                <Pressable
                  key={p.id}
                  disabled={me}
                  onPress={() => setTarget(i)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on, disabled: me }}
                  accessibilityLabel={label(i)}
                  testID={`move-page-${i + 1}`}
                  style={[controls.chip, styles.chip, on && controls.chipActive, me && styles.me]}>
                  <Text style={[controls.chipText, on && controls.chipTextActive]}>{i + 1}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {target == null ? 'No page chosen yet.' : label(target)}
          </ThemedText>
          <View style={styles.actions}>
            <PillButton label={target == null ? 'Swap' : `Swap with ${target + 1}`} disabled={target == null} onPress={() => target != null && onSwap(target)} testID="move-page-swap" />
            <PillButton label={target == null ? 'Move in front of' : `Move in front of ${target + 1}`} disabled={target == null} onPress={() => target != null && onMoveBefore(target)} testID="move-page-before" />
            <PillButton label="Move to the end" disabled={current === pages.length - 1} onPress={() => onMoveBefore(pages.length)} testID="move-page-end" />
          </View>
        </ThemedView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 520, maxHeight: '86%', borderRadius: Radius.panel, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 18, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  done: { fontSize: FontSize.md, fontWeight: Weight.semibold, color: Palette.accent },
  grid: { maxHeight: 220 },
  gridInner: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { minWidth: 40, alignItems: 'center' },
  /** The page being moved: greyed, not a target. */
  me: { opacity: 0.35 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  fromTo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16 },
  box: { alignItems: 'center', gap: 6, width: 120 },
  mini: { width: 72, minHeight: 96 },
  slot: { borderRadius: 6, borderWidth: 1.5, borderStyle: 'dashed', borderColor: Palette.hairlineStrong },
  arrow: { fontSize: 22, color: Palette.muted2 },
});
