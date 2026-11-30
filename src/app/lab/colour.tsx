/**
 * /lab/colour : the owner's colour lab (MIC-080 round 2, owner 2026-11-30 on Discover "Binders in
 * pink": "yes add that"). Admins only; everyone else gets the not-found page.
 *
 * Pick one of Discover's eight swatches. Every binder Discover shows for it, then the ones that
 * just missed, each with its pages drawn: how much of each page is the colour on a meter with the
 * bar marked, the sum that made the number, and per card its three art colours and its share.
 * Pages that count are green, near misses (at least 70% of the bar) amber. READ ONLY.
 */
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { labToSrgb, type Lab } from 'tcgscan-browse';

import { BinderGrid } from '@/components/binder/BinderGrid';
import { Chip, LabButton, LabGate, Line, Meter, Panel, Segmented, labStyles, type ChipTone } from '@/components/lab/LabUi';
import { Breakpoints, FontSize, MaxContentWidthWide, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import type { DemoPage } from '@/data/binderTypes';
import type { ColourFamily } from '@/data/colourFamilies';
import { fmtShare, sumLine, type PageVerdict, type ScoredPage } from '@/data/colourLab';
import { cardColours, runColourLab, type ColourLab, type ColourLabBinder } from '@/data/colourLabRepo';
import { SWATCHES } from '@/data/discoverSearch';
import { useImageManifest } from '@/lib/catalogConfig';

export default function ColourLabScreen() {
  return (
    <LabGate title="Colour lab" lab="colour">
      {() => <ColourLabView />}
    </LabGate>
  );
}

type Show = 'near' | 'all';
const SHOW_OPTIONS = [
  { value: 'near' as const, label: 'Counting and near' },
  { value: 'all' as const, label: 'Every page' },
];

function ColourLabView() {
  useImageManifest();
  const { width } = useWindowDimensions();
  const [family, setFamily] = useState<ColourFamily | null>(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ColourLab | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState<Show>('near');
  const [limit, setLimit] = useState(10);
  const req = useRef(0);

  const pick = async (f: ColourFamily) => {
    const id = ++req.current;
    setFamily(f);
    setBusy(true);
    setError(null);
    setLimit(10);
    try {
      const r = await runColourLab(f);
      if (id === req.current) setRes(r);
    } catch (e) {
      if (id === req.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === req.current) setBusy(false);
    }
  };

  // The content column's width (PageShell's wide max, less its gutters).
  const column = Math.min(width, MaxContentWidthWide) - Spacing.three * 2;
  const wide = width >= Breakpoints.rail;
  const pageW = wide ? 200 : Math.floor((column - Spacing.three * 2 - Spacing.two) / 2);

  return (
    <View style={styles.page}>
      <Line tone="muted">Pick a colour to see why each binder shows up for it on Discover, page by page.</Line>
      <View style={styles.swatches} accessibilityRole="radiogroup">
        {SWATCHES.map((s) => {
          const on = s.name === family;
          return (
            <Pressable
              key={s.name}
              onPress={() => pick(s.name)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={s.name}
              testID={`lab-swatch-${s.name}`}
              style={({ pressed }) => [styles.swatchHit, pressed && styles.dim]}>
              <View style={[styles.swatch, { backgroundColor: s.hex }, on && styles.swatchOn]} />
              <Text style={[styles.swatchName, on && styles.bold]}>{s.name}</Text>
            </Pressable>
          );
        })}
      </View>
      {busy ? <ActivityIndicator /> : null}
      {error ? <Line tone="danger">{error}</Line> : null}
      {res && !busy ? (
        <>
          <Summary r={res} />
          <Segmented value={show} options={SHOW_OPTIONS} onChange={setShow} testID="lab-colour-show" />
          {res.binders.slice(0, limit).map((b) => (
            <BinderBlock key={b.binder.id} b={b} r={res} show={show} pageW={pageW} />
          ))}
          {res.binders.length > limit ? <LabButton label={`Show ${Math.min(10, res.binders.length - limit)} more binders`} onPress={() => setLimit((n) => n + 10)} /> : null}
        </>
      ) : null}
    </View>
  );
}

function Summary({ r }: { r: ColourLab }) {
  const nearOnly = r.binders.filter((b) => b.discoverRank === null).length;
  return (
    <Panel title={`${r.family}: how a page counts`} testID="lab-colour-summary">
      <View style={styles.stats}>
        <Stat n={String(r.discoverCount)} label="binders on Discover" />
        <Stat n={String(nearOnly)} label="near misses" />
        <Stat n={r.cardCount.toLocaleString()} label={`${r.family} cards`} />
        <Stat n={fmtShare(r.bar)} label="bar a page needs" />
      </View>
      <View style={styles.rule}>
        <Meter value={r.bar * 1.3} mark={r.bar} max={r.bar * 2} colour={r.hex} width={120} />
        <Text style={styles.small}>{`fill = the page's ${r.family} share, black tick = the bar (${fmtShare(r.bar)})`}</Text>
      </View>
      <Text style={styles.small}>{`1. A card counts when ${r.family} is its first or second colour and at least ${fmtShare(r.cardFloor)} of its art.`}</Text>
      <Text style={styles.small}>{`2. A page's share is its cards' ${r.family} added up, divided by its filled pockets (at least ${r.floor}).`}</Text>
      <Text style={styles.small}>{`3. The page counts at ${fmtShare(r.bar)} or more with ${r.minCards}+ cards. Near miss: ${fmtShare(r.nearBar)} to ${fmtShare(r.bar)}.`}</Text>
      <Text style={[styles.small, styles.muted]}>{`${(r.ms / 1000).toFixed(1)} s`}</Text>
    </Panel>
  );
}

function Stat({ n, label }: { n: string; label: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statN}>{n}</Text>
      <Text style={styles.small}>{label}</Text>
    </View>
  );
}

const VERDICT: Record<PageVerdict, { text: string; tone: ChipTone }> = {
  counts: { text: 'Counts', tone: 'good' },
  near: { text: 'Near miss', tone: 'warn' },
  few: { text: 'Too few cards', tone: 'warn' },
  held: { text: 'Held by review', tone: 'bad' },
  below: { text: 'Below', tone: 'muted' },
};

function BinderBlock({ b, r, show, pageW }: { b: ColourLabBinder; r: ColourLab; show: Show; pageW: number }) {
  const counting = b.pages.filter((p) => p.score.verdict === 'counts').map((p) => p.score.pageNo);
  const near = b.pages.filter((p) => p.score.verdict === 'near' || p.score.verdict === 'few');
  const visible = show === 'all' ? b.pages : b.pages.filter((p) => p.score.verdict !== 'below');
  const hidden = b.pages.length - visible.length;
  const same = counting.join(',') === b.serverPages.join(',');
  const n = b.serverPages.length;
  return (
    <View style={styles.binder} testID="lab-colour-binder">
      <View style={styles.binderHead}>
        <View style={labStyles.grow}>
          <Text style={styles.title} numberOfLines={1}>
            {b.binder.title}
          </Text>
          {b.binder.authorName ? <Text style={[styles.small, styles.muted]}>{`by ${b.binder.authorName}`}</Text> : null}
        </View>
      </View>
      <View style={styles.chips}>
        {b.discoverRank ? <Chip tone="accent" text={`Discover #${b.discoverRank}`} /> : <Chip tone="muted" text="Not on Discover" />}
        {n ? <Chip tone="good" text={`${n} ${r.family} ${n === 1 ? 'page' : 'pages'}: p. ${b.serverPages.join(', ')}`} /> : null}
        {near.length ? <Chip tone="warn" text={`near: p. ${near.map((p) => p.score.pageNo).join(', ')}`} /> : null}
        {!same && b.discoverRank ? <Chip tone="bad" text={`lab counts p. ${counting.join(', ') || 'none'}`} /> : null}
      </View>
      <View style={styles.pages}>
        {visible.map(({ page, score }) => (
          <PageCard key={page.id} page={page} score={score} r={r} pageStyle={b.binder.pageStyle} width={pageW} />
        ))}
      </View>
      {hidden ? <Text style={[styles.small, styles.muted]}>{`${hidden} more ${hidden === 1 ? 'page' : 'pages'} under ${fmtShare(r.nearBar)} (Every page shows them)`}</Text> : null}
    </View>
  );
}

function PageCard({
  page,
  score,
  r,
  pageStyle,
  width,
}: {
  page: DemoPage;
  score: ScoredPage;
  r: ColourLab;
  pageStyle: Parameters<typeof BinderGrid>[0]['pageStyle'];
  width: number;
}) {
  const v = VERDICT[score.verdict];
  const max = Math.max(r.bar * 2, score.share);
  // Pockets in reading order, one swatch cell per pocket with a card.
  const slots = [...page.slots].filter((s) => s.cardId).sort((a, b) => a.row - b.row || a.col - b.col);
  const cols = Math.max(1, page.cols);
  const cellW = Math.floor((width - (cols - 1) * 3) / cols);
  return (
    <View style={[styles.pageCard, { width }]} testID={`lab-colour-page-${score.verdict}`}>
      <View style={styles.pageHead}>
        <Text style={styles.bold}>{`p. ${score.pageNo}`}</Text>
        <Chip tone={v.tone} text={v.text} />
      </View>
      <BinderGrid page={page} width={width} pageStyle={pageStyle} outerEdge="right" />
      <Meter value={score.share} mark={r.bar} max={max} colour={r.hex} width={width} />
      <Text style={styles.share}>
        <Text style={styles.bold}>{fmtShare(score.share)}</Text>
        <Text style={styles.muted}>{`  bar ${fmtShare(r.bar)}`}</Text>
      </Text>
      <Text style={[styles.small, styles.muted]}>{sumLine(score)}</Text>
      <View style={styles.cells}>
        {slots.map((s) => (
          <SwatchCell key={s.id} colours={cardColours(s.cardId!)} share={r.shareOf.get(s.cardId!)} width={cellW} />
        ))}
      </View>
    </View>
  );
}

const hexOf = (c: Lab) => {
  const { r, g, b } = labToSrgb(c.L, c.a, c.b);
  const h = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
};

/** One card: its three art colours as a strip sized by weight, and its share of the colour. */
function SwatchCell({ colours, share, width }: { colours: Lab[]; share: number | undefined; width: number }) {
  const total = colours.reduce((t, c) => t + c.w, 0) || 1;
  return (
    <View style={[styles.cell, { width }]}>
      <View style={styles.strip}>
        {colours.length ? (
          colours.map((c, i) => <View key={i} style={{ flex: c.w / total, backgroundColor: hexOf(c) }} />)
        ) : (
          <View style={[styles.flex1, { backgroundColor: Palette.hairline }]} />
        )}
      </View>
      <Text style={[styles.cellN, share === undefined && styles.muted]} numberOfLines={1}>
        {share === undefined ? '0' : fmtShare(share)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: Spacing.three, paddingBottom: Spacing.five },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  swatchHit: { minWidth: 52, minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: 2 },
  swatch: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: Palette.swatchBorder },
  swatchOn: { borderWidth: 3, borderColor: Palette.ink },
  swatchName: { fontSize: FontSize.label, color: Palette.ink },
  dim: { opacity: 0.6 },
  bold: { fontWeight: Weight.semibold, color: Palette.ink, fontSize: FontSize.body },
  muted: { color: Palette.muted },
  small: { fontSize: FontSize.label, lineHeight: 18, color: Palette.ink2 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.four },
  stat: { minWidth: 90 },
  statN: { fontSize: FontSize.h2, fontWeight: Weight.bold, color: Palette.ink },
  rule: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two },
  binder: { gap: Spacing.two, borderTopWidth: 1, borderTopColor: Palette.hairlineStrong, paddingTop: Spacing.three },
  binderHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  title: { fontSize: FontSize.md, fontWeight: Weight.semibold, color: Palette.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  pages: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three, alignItems: 'flex-start' },
  pageCard: { gap: Spacing.one },
  pageHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.one },
  share: { fontSize: FontSize.body, color: Palette.ink },
  cells: { flexDirection: 'row', flexWrap: 'wrap', gap: 3 },
  cell: { gap: 1 },
  strip: { flexDirection: 'row', height: 12, borderRadius: Radius.control > 4 ? 3 : Radius.control, overflow: 'hidden' },
  flex1: { flex: 1 },
  cellN: { fontSize: FontSize.label, color: Palette.ink, textAlign: 'center' },
});
