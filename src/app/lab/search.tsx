/**
 * /lab/search : the owner's search lab (MIC-080). Admins only; everyone else gets the not-found
 * page and nothing is fetched.
 *
 * VISUAL FIRST (round 2, owner 2026-11-30: "right now i see like 10 sections all text based, and i
 * don't understand it"). Type a query: first what Discover shows, as the same thumbnails Discover
 * draws, each with coloured dots for the lanes that found it and a few-word chip per reason. Then
 * one row of thumbnails per lane that answered; lanes that were not asked are one grey line. The
 * parse, timings, notes and the long "why" text are in Details, closed. Test queries (saved on
 * this device, with good / bad marks) are in their own fold. The merged list is data/discoverMerge's
 * own order, so it is Discover's. READ ONLY: no writes and no analytics events.
 */
import { useRouter, type Href } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { BinderThumb } from '@/components/binder/BinderThumb';
import { Chip, Fold, LabButton, LabGate, LabInput, Line, Mono, Panel, labStyles } from '@/components/lab/LabUi';
import { Breakpoints, FontSize, MaxContentWidthWide, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import type { DemoBinder } from '@/data/binderTypes';
import { SWATCHES } from '@/data/discoverSearch';
import {
  DEFAULT_TEST_QUERIES,
  exportVerdicts,
  fmtMs,
  normaliseQueries,
  parseVerdicts,
  setVerdict,
  verdictOf,
  type Verdict,
  type Verdicts,
} from '@/data/searchLab';
import { runLabSearch, type LabLane, type LabRow, type LabSearch, type LaneKey } from '@/data/searchLabRepo';
import { useImageManifest } from '@/lib/catalogConfig';
import { readLab, writeLab } from '@/lib/labStorage';

const hexOf = (name: string) => SWATCHES.find((s) => s.name === name)!.hex;

/** Each lane's short name and colour: the dots on a thumbnail say which lanes found it. */
const LANE: Record<LaneKey, { name: string; colour: string; what: string }> = {
  words: { name: 'Card names', colour: Palette.accent, what: 'binders holding cards whose name or text matches' },
  art: { name: 'Art', colour: hexOf('purple'), what: 'binders holding cards whose artwork shows the words' },
  fallback: { name: 'Backup cards', colour: Palette.muted, what: 'only when both card lanes fail' },
  title: { name: 'Titles and tags', colour: Palette.success, what: 'title, description, @owner, page titles, page tags' },
  colour: { name: 'Colour', colour: hexOf('pink'), what: 'pages mostly in a typed colour' },
};
const LANE_ORDER: LaneKey[] = ['words', 'art', 'title', 'colour', 'fallback'];

type Mark = (q: string, id: string, v: Verdict) => void;

export default function SearchLabScreen() {
  return (
    <LabGate title="Search lab" lab="search">
      {() => <SearchLab />}
    </LabGate>
  );
}

function useTileWidth() {
  const { width } = useWindowDimensions();
  const column = Math.min(width, MaxContentWidthWide) - Spacing.three * 2;
  return width >= Breakpoints.rail ? 180 : Math.floor((column - Spacing.three) / 2);
}

function SearchLab() {
  useImageManifest();
  const { width } = useWindowDimensions();
  const tryCount = width >= Breakpoints.rail ? 8 : 4;
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LabSearch | null>(null);
  const [error, setError] = useState<string | null>(null);
  const req = useRef(0);

  // Verdicts and the saved list, from this device.
  const [verdicts, setVerdicts] = useState<Verdicts>({});
  const [queries, setQueries] = useState<string[]>([...DEFAULT_TEST_QUERIES]);
  useEffect(() => {
    let live = true;
    void Promise.all([readLab('verdicts'), readLab('queries')]).then(([v, qs]) => {
      if (!live) return;
      setVerdicts(parseVerdicts(v));
      if (qs) {
        try {
          const list = normaliseQueries(JSON.parse(qs) as unknown[]);
          if (list.length) setQueries(list);
        } catch {
          /* keep the defaults */
        }
      }
    });
    return () => {
      live = false;
    };
  }, []);
  const mark: Mark = (query, id, v) => {
    setVerdicts((cur) => {
      const next = setVerdict(cur, query, id, verdictOf(cur, query, id) === v ? null : v);
      void writeLab('verdicts', JSON.stringify(next));
      return next;
    });
  };
  const saveQueries = (list: string[]) => {
    const clean = normaliseQueries(list);
    setQueries(clean);
    void writeLab('queries', JSON.stringify(clean));
  };

  const run = async (text = q) => {
    const query = text.trim();
    if (!query) return;
    setQ(query);
    const id = ++req.current;
    setBusy(true);
    setError(null);
    try {
      const r = await runLabSearch(query);
      if (id === req.current) setResult(r);
    } catch (e) {
      if (id === req.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === req.current) setBusy(false);
    }
  };

  return (
    <View style={styles.page}>
      <View style={labStyles.row}>
        <View style={[labStyles.grow, styles.queryBox]}>
          <LabInput value={q} onChangeText={setQ} onSubmitEditing={() => run()} placeholder="Search as on Discover" returnKeyType="search" testID="lab-query" />
        </View>
        <LabButton label="Run" tone="primary" onPress={() => run()} busy={busy} disabled={!q.trim()} testID="lab-run" />
      </View>
      <View style={styles.tryRow}>
        <Text style={styles.small}>Try:</Text>
        {queries.slice(0, tryCount).map((t) => (
          <LabButton key={t} label={t} onPress={() => run(t)} />
        ))}
      </View>
      <Legend />
      {error ? <Line tone="danger">{error}</Line> : null}
      {result ? <Results r={result} verdicts={verdicts} onMark={mark} /> : null}
      <Fold title="test queries (run all, mark good or bad)">{() => <RunAll queries={queries} onSave={saveQueries} verdicts={verdicts} onMark={mark} />}</Fold>
    </View>
  );
}

function Legend() {
  return (
    <View style={styles.legend} testID="lab-legend">
      {LANE_ORDER.map((k) => (
        <Chip key={k} dot={LANE[k].colour} text={LANE[k].name} />
      ))}
    </View>
  );
}

function Results({ r, verdicts, onMark }: { r: LabSearch; verdicts: Verdicts; onMark: Mark }) {
  const answered = LANE_ORDER.map((k) => r.lanes.find((l) => l.run.key === k)!).filter((l) => !l.run.skipped);
  const skipped = r.lanes.filter((l) => l.run.skipped);
  return (
    <View style={styles.page}>
      <Section title="Discover shows" chips={[`${r.merged.length} binders`, fmtMs(r.totalMs)]} testID="lab-merged">
        <TileGrid rows={r.merged} tiles={r.tiles} query={r.query} verdicts={verdicts} onMark={onMark} dots />
      </Section>
      {answered.map((lane) => (
        <LaneSection key={lane.run.key} lane={lane} tiles={r.tiles} />
      ))}
      {skipped.length ? (
        <Text style={[styles.small, styles.muted]} testID="lab-skipped">
          {`Not asked: ${skipped.map((l) => `${LANE[l.run.key].name} (${(l.run.skipped ?? '').replace(/^not asked: /, '')})`).join(' · ')}`}
        </Text>
      ) : null}
      <Fold title="details (parse, timings, notes, full reasons)">{() => <Details r={r} />}</Fold>
    </View>
  );
}

function Section({ title, dot, chips, sub, children, testID }: { title: string; dot?: string; chips: string[]; sub?: string; children: ReactNode; testID?: string }) {
  return (
    <View style={styles.section} testID={testID}>
      <View style={styles.sectionHead}>
        {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
        <Text style={styles.sectionTitle}>{title}</Text>
        {chips.map((c) => (
          <Chip key={c} tone="muted" text={c} />
        ))}
      </View>
      {sub ? <Text style={[styles.small, styles.muted]}>{sub}</Text> : null}
      {children}
    </View>
  );
}

function LaneSection({ lane, tiles }: { lane: LabLane; tiles: Map<string, DemoBinder> }) {
  const meta = LANE[lane.run.key];
  const chips = [lane.run.value === null ? 'no answer' : `${lane.rows.length} binders`, fmtMs(lane.run.ms)];
  return (
    <Section title={meta.name} dot={meta.colour} chips={chips} sub={meta.what} testID={`lab-lane-${lane.run.key}`}>
      {lane.run.error ? <Chip tone="bad" text={lane.run.error} /> : null}
      <TileGrid rows={lane.rows} tiles={tiles} limit={6} />
    </Section>
  );
}

function openBinder(router: ReturnType<typeof useRouter>, id: string) {
  // A new tab on the web, so the lab's results stay put.
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.open(`/binder/${id}`, '_blank', 'noopener');
  else router.push(`/binder/${id}` as Href);
}

function TileGrid({
  rows,
  tiles,
  limit = 12,
  query,
  verdicts,
  onMark,
  dots,
}: {
  rows: (LabRow & { from?: string })[];
  tiles: Map<string, DemoBinder>;
  limit?: number;
  query?: string;
  verdicts?: Verdicts;
  onMark?: Mark;
  dots?: boolean;
}) {
  const router = useRouter();
  const tileW = useTileWidth();
  const [all, setAll] = useState(false);
  if (!rows.length) return <Line tone="muted">No results.</Line>;
  const shown = all ? rows : rows.slice(0, limit);
  return (
    <View style={styles.gridWrap}>
      <View style={styles.grid}>
        {shown.map((r) => {
          const b = tiles.get(r.binder_id);
          const verdict = query && verdicts ? verdictOf(verdicts, query, r.binder_id) : null;
          return (
            <View key={`${r.binder_id}-${r.rank}`} style={[styles.tile, { width: tileW }]} testID="lab-tile">
              {b ? (
                <BinderThumb binder={b} width={tileW} matchPages={r.matchPages} onPress={() => openBinder(router, r.binder_id)} />
              ) : (
                <View style={[styles.noPic, { width: tileW, height: Math.round(tileW * 1.3) }]}>
                  <Text style={styles.noPicText} numberOfLines={3}>
                    {r.title ?? 'No picture'}
                  </Text>
                </View>
              )}
              <View style={styles.tileChips}>
                <Chip text={`#${r.rank}`} tone="muted" />
                {dots ? (r.inLanes ?? []).map((k) => <View key={k} style={[styles.dot, { backgroundColor: LANE[k].colour }]} accessibilityLabel={LANE[k].name} />) : null}
                {(r.chips ?? []).map((c) => (
                  <Chip key={c} text={c} />
                ))}
              </View>
              {query && onMark ? (
                <View style={styles.marks}>
                  <LabButton label="Good" tone={verdict === 'good' ? 'good' : 'plain'} onPress={() => onMark(query, r.binder_id, 'good')} />
                  <LabButton label="Bad" tone={verdict === 'bad' ? 'bad' : 'plain'} onPress={() => onMark(query, r.binder_id, 'bad')} />
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
      {rows.length > limit ? <LabButton label={all ? 'Show fewer' : `Show all ${rows.length}`} onPress={() => setAll((a) => !a)} /> : null}
    </View>
  );
}

function Details({ r }: { r: LabSearch }) {
  const p = r.parsed;
  return (
    <View style={styles.page}>
      <Panel title="How the query parses">
        <Mono>{`words: ${JSON.stringify(p.words)}  fields: ${JSON.stringify(p.fields)}  compares: ${JSON.stringify(p.comparisons)}`}</Mono>
        <Mono>{`price: ${p.minPrice ?? '-'}..${p.maxPrice ?? '-'}  sort: ${p.sort} ${p.sortDir}  colour word: ${r.colourWord ? `${r.colourWord.family}${r.colourWord.onlyColour ? ' (alone, leads)' : ' (follows)'}` : 'none'}`}</Mono>
      </Panel>
      <Panel title="Lanes">
        {r.lanes.map((l) => (
          <View key={l.run.key}>
            <Mono>{`${l.run.label}: ${l.run.skipped ? l.run.skipped : `${l.run.value === null ? 'null' : `${l.rows.length} rows`} in ${fmtMs(l.run.ms)}`}`}</Mono>
            {l.run.error ? <Mono tone="danger">{`  error: ${l.run.error}`}</Mono> : null}
            {l.run.note ? <Mono tone="muted">{`  ${l.run.note}`}</Mono> : null}
          </View>
        ))}
      </Panel>
      <Panel title="Discover's list, in full">
        {r.merged.slice(0, 40).map((row) => (
          <View key={`${row.binder_id}-${row.rank}`} style={styles.detailRow}>
            <Mono>{`${row.rank}. ${row.title ?? row.binder_id}  ·  from ${row.from}  ·  ${row.likes ?? 0} likes${row.score != null ? `  ·  score ${Number(row.score).toFixed(3)}` : ''}${row.hits != null ? `  ·  hits ${row.hits}` : ''}`}</Mono>
            {row.why.map((w) => (
              <Mono key={w} tone="muted">{`  ${w}`}</Mono>
            ))}
            <Mono tone="muted">{`  ${row.binder_id}`}</Mono>
          </View>
        ))}
      </Panel>
    </View>
  );
}

function RunAll({ queries, onSave, verdicts, onMark }: { queries: string[]; onSave: (list: string[]) => void; verdicts: Verdicts; onMark: Mark }) {
  const [adding, setAdding] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [runs, setRuns] = useState<{ query: string; result: LabSearch | null; error: string | null }[]>([]);
  const [exported, setExported] = useState<string | null>(null);
  const stop = useRef(false);

  const runAll = async () => {
    setBusy(true);
    stop.current = false;
    setRuns([]);
    for (let i = 0; i < queries.length && !stop.current; i += 1) {
      const query = queries[i];
      setProgress(`${i + 1} of ${queries.length}: ${query}`);
      try {
        const result = await runLabSearch(query, { explain: false });
        setRuns((cur) => [...cur, { query, result, error: null }]);
      } catch (e) {
        setRuns((cur) => [...cur, { query, result: null, error: e instanceof Error ? e.message : String(e) }]);
      }
    }
    setProgress('');
    setBusy(false);
  };
  const add = () => {
    onSave([...queries, adding]);
    setAdding('');
  };

  return (
    <View style={styles.page} testID="lab-runall">
      <View style={styles.tryRow}>
        {queries.map((query) => (
          <LabButton key={query} label={`${query}  ✕`} a11yLabel={`Remove ${query}`} onPress={() => onSave(queries.filter((x) => x !== query))} />
        ))}
      </View>
      <View style={labStyles.row}>
        <View style={[labStyles.grow, styles.queryBox]}>
          <LabInput value={adding} onChangeText={setAdding} placeholder="Add a test query" onSubmitEditing={add} />
        </View>
        <LabButton label="Add" disabled={!adding.trim()} onPress={add} />
        <LabButton label="Reset list" onPress={() => onSave([...DEFAULT_TEST_QUERIES])} />
      </View>
      <View style={labStyles.row}>
        <LabButton label="Run all" tone="primary" busy={busy} onPress={runAll} testID="lab-runall-go" />
        {busy ? <LabButton label="Stop" onPress={() => (stop.current = true)} /> : null}
        <LabButton label={exported === null ? 'Export marks' : 'Hide export'} onPress={() => setExported((cur) => (cur === null ? exportVerdicts(verdicts) : null))} />
      </View>
      {progress ? <Line tone="muted">{`Running ${progress}`}</Line> : null}
      {exported !== null ? <LabInput multiline value={exported} editable={false} selectTextOnFocus testID="lab-export" /> : null}
      {runs.map(({ query, result, error }) => (
        <Section key={query} title={`"${query}"`} chips={result ? [`${result.merged.length} binders`, fmtMs(result.totalMs)] : []}>
          {error ? <Chip tone="bad" text={error} /> : null}
          {result?.lanes.filter((l) => l.run.error).map((l) => <Chip key={l.run.key} tone="bad" text={`${LANE[l.run.key].name}: ${l.run.error}`} />)}
          {result ? <TileGrid rows={result.merged} tiles={result.tiles} limit={6} query={query} verdicts={verdicts} onMark={onMark} dots /> : null}
        </Section>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: Spacing.three, paddingBottom: Spacing.three },
  queryBox: { minWidth: 200 },
  tryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, alignItems: 'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  small: { fontSize: FontSize.label, lineHeight: 18, color: Palette.ink2 },
  muted: { color: Palette.muted },
  section: { gap: Spacing.two, borderTopWidth: 1, borderTopColor: Palette.hairlineStrong, paddingTop: Spacing.three },
  sectionHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two },
  sectionTitle: { fontSize: FontSize.lg, fontWeight: Weight.semibold, color: Palette.ink },
  dot: { width: 12, height: 12, borderRadius: 6 },
  gridWrap: { gap: Spacing.two },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three, alignItems: 'flex-start' },
  tile: { gap: Spacing.one },
  tileChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, alignItems: 'center' },
  marks: { flexDirection: 'row', gap: Spacing.one },
  noPic: { borderRadius: Radius.control, backgroundColor: Palette.panelAlt, alignItems: 'center', justifyContent: 'center', padding: Spacing.two },
  noPicText: { fontSize: FontSize.label, color: Palette.ink2, textAlign: 'center' },
  detailRow: { gap: 2, paddingVertical: Spacing.one },
});
