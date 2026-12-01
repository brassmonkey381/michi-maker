/**
 * The "Card labels" help panel — opened by the "?" next to the Card labels toggle. A tabbed
 * explainer so it can grow beyond rarity codes: today a **Fields** overview (what each toggle
 * shows) and a **Rarity codes** reference (short Japanese code → English rarity + symbol). Add a
 * tab by extending TABS and the switch in the body.
 */
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { pillChip } from '@/constants/ui';
import { Segmented } from '@/components/ui/modal/ModalParts';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { pickerFields, type CaptionFieldKey } from '@/data/cardCaption';
import { RARITY_TABLE, type RarityGroup } from '@/data/rarityCode';

type TabId = 'fields' | 'rarity' | 'tiles';
const TABS: { id: TabId; label: string }[] = [
  { id: 'fields', label: 'Fields' },
  { id: 'rarity', label: 'Rarity codes' },
  { id: 'tiles', label: 'Card tiles' },
];

/** One-line description of what each caption field shows. */
const FIELD_HELP: Record<CaptionFieldKey, string> = {
  series: 'Series, shortened (SWSH, SV, SM) — a chip along the bottom of the card',
  set: 'Set name (e.g. Vivid Voltage), on its own line across the card',
  artist: 'Illustrator, on its own row across the card above the codes',
  rarityCode: 'Short rarity code, under the card (see the Rarity codes tab)',
  number: 'Collector number with the set size (e.g. 088/198)',
  stage: 'Evolution stage (Basic, Stage 1, …), under the card',
  released: 'Full release date (e.g. Mar 15, 2022), under the card',
  price: 'Latest market value for the finish you own — bottom-right of the card',
  finish: 'Print finish of the copy you own — a coloured N / H / RH chip on the card itself',
  art: 'Artist and source of each art pocket, across the bottom of the picture',
};

const GROUP_TITLES: Record<RarityGroup, string> = {
  main: 'Main set',
  secret: 'Secret / alternate art',
  special: 'Specialized & historical',
};

/** Rarity sections: unique "code → English name · symbol" rows, grouped and deduped. */
const RARITY_SECTIONS: { group: RarityGroup; rows: { jp: string; desc: string }[] }[] = (
  ['main', 'secret', 'special'] as const
).map((group) => {
  const seen = new Set<string>();
  const rows: { jp: string; desc: string }[] = [];
  for (const e of RARITY_TABLE) {
    if (e.group !== group) continue;
    const desc = `${e.tier} · ${e.symbol}`;
    const key = `${e.jp}|${desc}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ jp: e.jp, desc });
  }
  return { group, rows };
});

export function LabelsHelp({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<TabId>('fields');

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={styles.title}>Card labels</Text>
        <Pressable onPress={onClose} hitSlop={8}>
          <Text style={styles.close}>Close</Text>
        </Pressable>
      </View>

      <View style={styles.tabBar}>
        {TABS.map((t) => {
          const active = t.id === tab;
          return (
            <Pressable
              key={t.id}
              onPress={() => setTab(t.id)}
              style={[pillChip.base, active && pillChip.active]}>
              <Text style={[pillChip.text, active && pillChip.textActive]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
        {tab === 'fields' ? <FieldsTab /> : tab === 'rarity' ? <RarityTab /> : <TilesTab />}
      </ScrollView>
    </View>
  );
}

/**
 * MIC-086 ('dev'): the same three tabs on the one modal shell. A Segmented for the tabs, the
 * intros at the 13 pt floor, a 44 pt ×. CaptionControls opens this under the 'modal-shell' flag.
 */
export function LabelsHelpSheet({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<TabId>('fields');
  return (
    <ModalShell title="Card labels" onClose={onClose} width={460} testID="labels-help-v2">
      <Segmented value={tab} options={TABS.map((t) => ({ value: t.id, label: t.label }))} onChange={setTab} testID="labels-help-v2-tab" />
      <View style={styles.v2Body}>{tab === 'fields' ? <FieldsTab v2 /> : tab === 'rarity' ? <RarityTab v2 /> : <TilesTab v2 />}</View>
    </ModalShell>
  );
}

function FieldsTab({ v2 }: { v2?: boolean }) {
  return (
    <>
      {v2 ? (
        <Text style={[styles.intro, styles.v2Intro]}>What each field shows, on the card or in the line under it.</Text>
      ) : (
        <Text style={styles.intro}>
          Show a card’s details. Most draw on the card itself — codes along the bottom edge, the
          artist above them, the price in the corner — while the quieter ones sit in a line
          underneath, joined by “ * ”. Order is fixed however you turn them on, and a field stays
          blank when the catalog has nothing for it.
        </Text>
      )}
      {pickerFields().map((f) => (
        <View key={f.key} style={styles.row}>
          <Text style={styles.rowLabel}>{f.label}</Text>
          <Text style={styles.rowDesc}>{FIELD_HELP[f.key]}</Text>
        </View>
      ))}
    </>
  );
}

/** Badges & marks that appear ON card tiles / in the card panel across the browse surfaces. */
const TILE_HELP: { code: string; desc: string }[] = [
  { code: '$ tag', desc: 'Bottom-left: latest market value (USD)' },
  { code: 'JP', desc: 'Bottom-right: Japanese printing' },
  { code: '✓', desc: 'Selected in multi-select (⧉ Select, or Ctrl/Shift-click on web)' },
  { code: 'V-UNION', desc: 'An assembled 2×2 group tile, tap places all four pieces' },
  { code: 'ring', desc: 'Keyboard focus (web): arrow keys move it, Enter opens, Esc closes' },
  { code: 'Tap a card', desc: 'Opens its panel: value, evolves from/to, add, ≈ similar, view set/artist' },
  { code: 'may differ', desc: 'Panel caveat: the image shown is a clean twin of this exact printing' },
];

function TilesTab({ v2 }: { v2?: boolean }) {
  return (
    <>
      <Text style={[styles.intro, v2 && styles.v2Intro]}>
        Marks and badges you’ll see on card tiles and in the card panel when browsing.
      </Text>
      {TILE_HELP.map((r) => (
        <View key={r.code} style={styles.row}>
          <Text style={styles.rowLabel}>{r.code}</Text>
          <Text style={styles.rowDesc}>{r.desc}</Text>
        </View>
      ))}
    </>
  );
}

function RarityTab({ v2 }: { v2?: boolean }) {
  return (
    <>
      <Text style={[styles.intro, v2 && styles.v2Intro]}>
        Short Japanese codes shown in place of the English rarity. Unmapped rarities show their
        full name.
      </Text>
      {RARITY_SECTIONS.map((section) => (
        <View key={section.group} style={styles.section}>
          <Text style={[styles.sectionTitle, v2 && styles.v2Intro]}>{GROUP_TITLES[section.group]}</Text>
          {section.rows.map((r) => (
            <View key={`${section.group}-${r.jp}-${r.desc}`} style={styles.row}>
              <Text style={styles.rowCode}>{r.jp}</Text>
              <Text style={styles.rowDesc}>{r.desc}</Text>
            </View>
          ))}
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  panel: {
    alignSelf: 'center',
    marginTop: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.lg,
    backgroundColor: Palette.panel,
    borderWidth: 1,
    borderColor: Palette.hairline,
    gap: Spacing.two,
    maxWidth: 460,
    width: '100%',
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: FontSize.control, fontWeight: Weight.semibold, color: Palette.ink },
  close: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.accent },
  tabBar: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  body: { maxHeight: 320 },
  bodyContent: { gap: Spacing.two },
  intro: { fontSize: FontSize.xs, color: Palette.muted, lineHeight: 15 },
  section: { gap: 2 },
  sectionTitle: {
    fontSize: FontSize.xs,
    fontWeight: Weight.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    color: Palette.muted,
    marginTop: Spacing.one,
  },
  row: { flexDirection: 'row', gap: Spacing.two, alignItems: 'baseline' },
  rowCode: { width: 52, fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.ink },
  rowLabel: { width: 84, fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.ink },
  rowDesc: { flex: 1, fontSize: FontSize.label, color: Palette.ink2 },
  v2Body: { gap: Spacing.three },
  v2Intro: { fontSize: FontSize.label, lineHeight: 18 },
});
