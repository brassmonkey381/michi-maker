/**
 * "Add to a binder" chooser — opened when a card is tapped in the home browse. Lists the user's
 * binders (plus a "New binder" row) so a found card can go straight into a binder without first
 * opening the editor. A bottom sheet, matching the card picker's language.
 */
import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { sheet } from '@/constants/ui';
import { binderMetaLine } from '@/data/binderShape';
import { sortByRecentEdit, type DemoBinder } from '@/data/binderTypes';
import { BinderGrid } from '@/components/binder/BinderGrid';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Field, PickerList, SearchField, Segmented } from '@/components/ui/modal/ModalParts';
import { facePage } from '@/data/previewPages';
import { flag } from '@/lib/flags';

/** MIC-086 ('dev'): the chooser on the one modal shell (a card on desktop, a sheet on a phone). */
const MODAL_SHELL = flag('modal-shell');
/** Search shows once the list is long enough to need it. */
const SEARCH_FROM = 6;
/** Rows shown before "Show all (N)". */
const RECENT_SHOWN = 6;

/** "today", "yesterday", "3 days ago", "5 weeks ago": enough to see why the list is in this order. */
function editedAgo(iso: string): string {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
  if (!Number.isFinite(days) || days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 70) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}

export function AddToBinderSheet({
  binders,
  onPick,
  onNew,
  onClose,
  title = 'Add to a binder',
  emptyText = 'You don’t have any binders yet. “New binder” starts one with this card.',
  accessory,
  subtitle,
  sendAs,
  shell = MODAL_SHELL,
  rowNote,
}: {
  /** MIC-091: a line added under each binder's own (e.g. "Adds 40, 2 already in it"). */
  rowNote?: (binder: DemoBinder) => string;
  /**
   * Round 6 (32): sending a page. On the shell this draws a "Send as" Segmented (A copy / Move it)
   * in place of `accessory`; the old sheet keeps drawing `accessory`.
   */
  sendAs?: { move: boolean; onChange: (move: boolean) => void };
  /** MIC-086: one line under the title on the shell ("It goes in the next empty pocket"). */
  subtitle?: string;
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
  binders: DemoBinder[];
  onPick: (binderId: string) => void;
  /** Omit to hide the "New binder" row (e.g. sending a page — there's nothing to seed a new one with). */
  onNew?: () => void;
  onClose: () => void;
  /** Sheet heading; defaults to the card-adding wording. */
  title?: string;
  emptyText?: string;
  /** Optional controls under the header (e.g. the send-page copy/move switch). */
  accessory?: ReactNode;
}) {
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  if (shell) {
    // Most recently edited first (owner, 2026-11-30): the binder you were just in is the likely one.
    // Round 3 (owner review, 2026-12-01): the 6 latest, then "Show all (N)"; search always looks at all.
    const recent = sortByRecentEdit(binders);
    const matched = q.trim() ? recent.filter((b) => b.title.toLowerCase().includes(q.trim().toLowerCase())) : recent;
    // Round 6 (32): hiding a single row behind "Show all" saves nothing, so cap only past one more.
    const capped = !q.trim() && !all && matched.length > RECENT_SHOWN + 1;
    const shown = capped ? matched.slice(0, RECENT_SHOWN) : matched;
    return (
      <ModalShell title={title} subtitle={subtitle} onClose={onClose} testID="add-to-binder-v2">
        {sendAs ? (
          <Field label="Send as">
            <Segmented<'copy' | 'move'>
              value={sendAs.move ? 'move' : 'copy'}
              options={[
                { value: 'copy', label: 'A copy' },
                { value: 'move', label: 'Move it' },
              ]}
              onChange={(v) => sendAs.onChange(v === 'move')}
              testID="add-to-binder-v2-send-as"
            />
          </Field>
        ) : (
          accessory
        )}
        {binders.length >= SEARCH_FROM ? <SearchField value={q} onChangeText={setQ} placeholder="Search your binders" /> : null}
        {binders.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            {emptyText}
          </ThemedText>
        ) : null}
        <PickerList
          rows={[
            ...shown.map((b) => {
              const face = facePage(b.pages);
              return {
                key: b.id,
                title: b.title,
                detail: `${binderMetaLine(b.pages, b.pageCount)}${b.updatedAt ? ` · edited ${editedAgo(b.updatedAt)}` : ''}${rowNote ? ` · ${rowNote(b)}` : ''}`,
                thumb: face ? (
                  <View style={styles.thumb}>
                    <BinderGrid page={face} width={34} pageStyle={b.pageStyle} outerEdge="right" />
                  </View>
                ) : (
                  <View style={[styles.thumb, styles.thumbEmpty]} />
                ),
                onPress: () => onPick(b.id),
              };
            }),
            ...(capped ? [{ key: 'all', title: `Show all (${binders.length})`, onPress: () => setAll(true), testID: 'add-to-binder-v2-all' }] : []),
            ...(onNew ? [{ key: 'new', title: 'New binder', create: true, onPress: onNew }] : []),
          ]}
        />
        {q.trim() && !shown.length ? (
          <ThemedText type="small" themeColor="textSecondary">
            {`No binder called "${q.trim()}".`}
          </ThemedText>
        ) : null}
      </ModalShell>
    );
  }
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={sheet.bottomBackdrop}>
        <Pressable style={styles.backdropFill} onPress={onClose} />
        <ThemedView type="backgroundElement" style={styles.sheet}>
          <View style={sheet.handle} />
          <View style={styles.header}>
            <ThemedText type="subtitle" style={styles.title}>
              {title}
            </ThemedText>
            <Pressable onPress={onClose} hitSlop={10}>
              <Text style={styles.close}>Cancel</Text>
            </Pressable>
          </View>

          {accessory}
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {onNew ? (
              <Pressable onPress={onNew} style={({ pressed }) => [styles.newRow, pressed && styles.pressed]}>
                <Text style={styles.newText}>＋  New binder</Text>
              </Pressable>
            ) : null}
            {binders.map((binder) => (
              <Pressable
                key={binder.id}
                onPress={() => onPick(binder.id)}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                <ThemedText type="smallBold" numberOfLines={1} style={styles.rowTitle}>
                  {binder.title}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {binderMetaLine(binder.pages)}
                </ThemedText>
                {rowNote ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {rowNote(binder)}
                  </ThemedText>
                ) : null}
              </Pressable>
            ))}
            {binders.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
                {emptyText}
              </ThemedText>
            ) : null}
          </ScrollView>
        </ThemedView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdropFill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  sheet: {
    borderTopLeftRadius: Radius.sheet,
    borderTopRightRadius: Radius.sheet,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
    maxHeight: '70%',
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.three },
  title: { flex: 1 },
  close: { fontSize: FontSize.md, fontWeight: Weight.semibold, color: Palette.accent },
  list: { flexGrow: 0 },
  listContent: { gap: Spacing.two, paddingBottom: Spacing.two },
  newRow: {
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.control,
    backgroundColor: Palette.accent,
  },
  newText: { fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.accentText },
  row: {
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.control,
    backgroundColor: Palette.panel,
    gap: 2,
  },
  rowTitle: {},
  pressed: { opacity: 0.7 },
  empty: { paddingVertical: Spacing.three, lineHeight: 20 },
  thumb: { width: 34 },
  thumbEmpty: { height: 46, borderRadius: 4, borderWidth: 1.5, borderStyle: 'dashed', borderColor: Palette.hairlineStrong },
});
