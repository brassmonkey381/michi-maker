/**
 * FREE-tier color search: pick an energy TYPE (Grass/Fire/Water/…) and browse cards of that type.
 * Shown to free/guest users where a paid subscriber gets the full Tri-Color Search palette picker
 * (see ColorSearchSheet). Runs entirely on the existing query grammar — a tap emits
 * `sendBrowseCommand({ type: 'search', query: 'type:<energy>' })`, which the browser (warm or cold)
 * resolves against `card.types`. No colour index, no server RPC.
 *
 * A locked row advertises the paid Tri-Color Search and opens the same TriColorUpsell walkthrough
 * used by the composer gate.
 */
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { sendBrowseCommand } from 'tcgscan-browse';

import { TriColorUpsell } from '@/components/binder/TriColorUpsell';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import type { Catalog } from '@/lib/catalog';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { flag } from '@/lib/flags';

/** MIC-086 ('dev'): Colour by type on the one modal shell; the PRO row first, then the swatches. */
const MODAL_SHELL = flag('modal-shell');

/** The eleven TCG energy types + a vivid swatch each. `query` is the grammar token the tap runs. */
const ENERGY: { type: string; color: string }[] = [
  { type: 'Grass', color: '#63B34E' },
  { type: 'Fire', color: '#E8563B' },
  { type: 'Water', color: '#4B9BE0' },
  { type: 'Lightning', color: '#F2C43B' },
  { type: 'Psychic', color: '#B15BC9' },
  { type: 'Fighting', color: '#C25B34' },
  { type: 'Darkness', color: '#3E4A5C' },
  { type: 'Metal', color: '#8C9BAA' },
  { type: 'Fairy', color: '#E87AB0' },
  { type: 'Dragon', color: '#C9A227' },
  { type: 'Colorless', color: '#C9C6BE' },
];

/**
 * THE SAME SHEET FOR THE OTHER GAMES (2026-09-20). A free user browsing One Piece who tapped the
 * colour button was handed Pokémon's energy types, and every one of them found nothing: the query
 * is `type:<x>` against `card.types`, and One Piece's types are its six colours, Lorcana's its six
 * inks. Counted from the published catalogs, each list is complete and roughly even (about 1,100
 * cards a colour for One Piece, 570 an ink for Lorcana).
 */
const GAME_COLORS: Record<string, { noun: string; list: { type: string; color: string }[] }> = {
  onepiece: {
    noun: 'colour',
    list: [
      { type: 'Red', color: '#D6392E' },
      { type: 'Green', color: '#2E9E5B' },
      { type: 'Blue', color: '#2F7FD1' },
      { type: 'Purple', color: '#8A4FBF' },
      { type: 'Black', color: '#2B2B30' },
      { type: 'Yellow', color: '#EBC334' },
    ],
  },
  lorcana: {
    noun: 'ink',
    list: [
      { type: 'Amber', color: '#F0B02E' },
      { type: 'Amethyst', color: '#8E54B5' },
      { type: 'Emerald', color: '#2F9E62' },
      { type: 'Ruby', color: '#D23A4A' },
      { type: 'Sapphire', color: '#2F84C9' },
      { type: 'Steel', color: '#9AA3AD' },
    ],
  },
};

export function EnergyColorSheet({
  catalog,
  game = 'pokemon',
  onClose,
  shell = MODAL_SHELL,
}: {
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
  catalog: Catalog | null;
  /** Which game the browser behind this sheet is showing. Pokémon's energy types by default. */
  game?: string;
  onClose: () => void;
}) {
  const [upsell, setUpsell] = useState(false);
  const other = GAME_COLORS[game];
  const swatches = other?.list ?? ENERGY;
  const noun = other?.noun ?? 'energy type';

  const pick = (type: string) => {
    sendBrowseCommand({ type: 'search', query: `type:${type.toLowerCase()}` });
    onClose();
  };

  if (shell) {
    return (
      <>
        <ModalShell title="Search by color" subtitle={`Pick one ${noun} to browse its cards.`} onClose={onClose} testID="energy-color-v2">
          <Pressable onPress={() => setUpsell(true)} accessibilityRole="button" style={({ pressed }) => [styles.upsellRow, pressed && styles.pressed]}>
            <View style={styles.upsellText}>
              <View style={styles.upsellHead}>
                <Text style={styles.upsellTitle}>Tri-Color Search</Text>
                <View style={styles.proPill}>
                  <Text style={[styles.proPillText, styles.v2Pill]}>PRO</Text>
                </View>
              </View>
              <Text style={[styles.upsellDesc, styles.v2Desc]}>Mix up to three colours and rank every card by how close its artwork is.</Text>
              <Text style={styles.upsellCta}>See how it works →</Text>
            </View>
          </Pressable>
          {/* Round 6 (63): four to a row from the left edge, so an odd last row lines up under the rest. */}
          <View style={styles.v2Grid}>
            {swatches.map((e) => (
              <Pressable key={e.type} onPress={() => pick(e.type)} accessibilityRole="button" accessibilityLabel={e.type} style={({ pressed }) => [styles.swatchItem, styles.v2SwatchItem, pressed && styles.pressed]}>
                <View style={[styles.swatch, { backgroundColor: e.color }]} />
                <Text style={styles.swatchLabel}>{e.type}</Text>
              </Pressable>
            ))}
          </View>
        </ModalShell>
        <TriColorUpsell visible={upsell} onClose={() => setUpsell(false)} catalog={catalog} onBeforeUpgrade={onClose} />
      </>
    );
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.headerRow}>
            <Text style={styles.title}>Search by color</Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <Text style={styles.close}>✕</Text>
            </Pressable>
          </View>

          {/* THE PAID SEARCH FIRST, and looking like the better thing, because it is. Below the
              energy grid it read as a footnote to the free feature; a reader picking a colour had
              already chosen before they met it. Owner decision 2026-09-10. */}
          <Pressable onPress={() => setUpsell(true)} style={({ pressed }) => [styles.upsellRow, pressed && styles.pressed]}>
            <View style={styles.upsellText}>
              <View style={styles.upsellHead}>
                <Text style={styles.upsellTitle}>Tri-Color Search</Text>
                <View style={styles.proPill}>
                  <Text style={styles.proPillText}>PRO</Text>
                </View>
              </View>
              <Text style={styles.upsellDesc}>
                Mix up to three colours and rank every card by how close its artwork actually is. Far
                beyond one {noun}.
              </Text>
              <Text style={styles.upsellCta}>See how it works →</Text>
            </View>
          </Pressable>

          <Text style={styles.hint}>Or pick one {noun} to browse its cards.</Text>
          <ScrollView contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false}>
            {swatches.map((e) => (
              <Pressable key={e.type} onPress={() => pick(e.type)} style={styles.swatchItem}>
                <View style={[styles.swatch, { backgroundColor: e.color }]} />
                <Text style={styles.swatchLabel}>{e.type}</Text>
              </Pressable>
            ))}
          </ScrollView>

        </Pressable>
      </Pressable>

      <TriColorUpsell
        visible={upsell}
        onClose={() => setUpsell(false)}
        catalog={catalog}
        onBeforeUpgrade={onClose}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: Palette.scrim45, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Palette.surface,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.six,
    gap: Spacing.three,
    maxHeight: '80%',
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { flex: 1, fontSize: FontSize.body, fontWeight: Weight.bold, color: Palette.ink },
  close: { fontSize: FontSize.md, color: Palette.muted, paddingHorizontal: Spacing.two },
  hint: { fontSize: FontSize.control, color: Palette.ink2, lineHeight: 19 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three, justifyContent: 'center', paddingVertical: Spacing.one },
  swatchItem: { alignItems: 'center', gap: 4, width: 72 },
  swatch: { width: 56, height: 56, borderRadius: Radius.control, borderWidth: 2, borderColor: Palette.surface },
  swatchLabel: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.ink2 },
  upsellRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.panel,
    // The accent border and tint the app uses for the thing it wants you to look at, not the
    // hairline-on-panel it wore as a footnote.
    borderWidth: 2,
    borderColor: Palette.accent,
    backgroundColor: Palette.accentSoft,
  },
  upsellHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  upsellCta: { fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.accent, marginTop: 2 },
  pressed: { opacity: 0.75 },
  upsellText: { flex: 1, gap: 2 },
  upsellTitle: { fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.ink },
  upsellDesc: { fontSize: FontSize.label, color: Palette.ink2, lineHeight: 16 },
  proPill: {
    paddingVertical: 2,
    paddingHorizontal: Spacing.two,
    borderRadius: Radius.pill,
    backgroundColor: Palette.accent,
    borderWidth: 0,
    borderColor: Palette.accent,
  },
  proPillText: { fontSize: FontSize.tag, color: Palette.accentText, fontWeight: '700', letterSpacing: 0.5 },
  // MIC-086: the 13 pt floor for the pill and the one-line pitch.
  v2Pill: { fontSize: FontSize.label },
  v2Desc: { lineHeight: 18 },
  v2Grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start', rowGap: Spacing.three, paddingVertical: Spacing.one },
  v2SwatchItem: { width: '25%', minHeight: 44 },
});
