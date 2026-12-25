/**
 * "Build a binder" wizard — proposes michi-method pages from the FREE copies in the user's
 * collection (see src/data/binderWizard.ts), lets them tick which theme pages to keep and
 * whether to sweep the remainder into colour-blocked bulk pages, then creates the whole binder
 * in one atomic store commit and opens it. Every pocket carries collection provenance.
 *
 * Needs the catalog (a signed-in perk) to read species/artist/set metadata — same gating story
 * as the ✨ Fill sheet.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { fetchCardDetail, type CardDetail } from 'tcgscan-browse';

import { SignInPerk } from '@/components/auth/SignInPerk';
import { TcgscanSynergyNote } from '@/components/monetization/BundleOffer';
import { CapGateOffer } from '@/components/monetization/CapGateOffer';
import { trialOfferVisible } from '@/components/monetization/TrialCta';
import { LogoLoader } from '@/components/brand/LogoLoader';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { FontSize, Palette, Radii, Radius, Spacing, Weight } from '@/constants/theme';
import {
  DEFAULT_SHAPE,
  WIZARD_SHAPES,
  buildPages,
  capProposals,
  proposePages,
  wizardMaxPages,
  type FreeCard,
  type PageShape,
  type WizardProposal,
} from '@/data/binderWizard';
import { binderLimitMessage, binderTrialMessage } from '@/data/limitMessages';
import { useCatalog } from '@/hooks/use-catalog';
import { useTrial } from '@/hooks/use-trial';
import { track, trackCapGate, trackCapGateDismissed } from '@/lib/analytics';
import { usePriceSummary } from '@/lib/prices';
import type { ThemeScore } from '@/data/storyBinder';
import { STORY_THEMES } from '@/data/storyThemes';
import { scoreThemesBounded } from '@/lib/themeScores';
import { useBinders } from '@/store/binders';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Checklist, Field, Segmented } from '@/components/ui/modal/ModalParts';
import { CheckRows } from '@/components/ui/modal/parts/D';
import { flag } from '@/lib/flags';

/** MIC-086 ('dev'): the build wizard on the one modal shell; the Build button pinned in the footer. */
const MODAL_SHELL = flag('modal-shell');

/**
 * MIC-022 (Brian, 2026-12-24: "why does BUILD BINDER take so long now / time out?"). The theme scores used to be 45
 * whole-catalog calls in a row with no limit: measured 20 calls in 60.6 s, 14 of them refused by the server's own
 * statement timeout. Now they are scored over the free cards only (about 0.25 s each), five at a time, each call
 * given up after THEME_CALL_MS and the whole pass after THEME_DEADLINE_MS. A theme not back in time is a scene page
 * the plan goes ahead without; nothing arrives later to change a plan already on screen.
 */
const THEME_CALL_MS = 6000;
const THEME_DEADLINE_MS = 12000;
const THEME_CONCURRENCY = 5;
/** Evolution lines feed evolution pages: waited for, but never past this. */
const EVO_DEADLINE_MS = 6000;

export function BuildBinderSheet({
  visible,
  freeCards,
  onClose,
  onBuilt,
  asDemo = false,
  shell = MODAL_SHELL,
}: {
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
  visible: boolean;
  /** Cards with at least one unplaced copy, paired with their free-copy count. Curated pages take
   *  one copy each; extra copies flow into the bulk sweep. */
  freeCards: FreeCard[];
  onClose: () => void;
  /** Called with the new binder's id (the parent navigates + toasts). */
  onBuilt: (binderId: string, pageCount: number) => void;
  /** Build a read-only DEMO binder (the "Try it out!" showcase) — free of the binder cap, not
   *  editable or shareable, at most one per account. Defaults to a normal, editable binder. */
  asDemo?: boolean;
}) {
  const store = useBinders();
  const { catalog, guestGated, error: catalogError, retry: retryCatalog, status: catalogStatus, progress: catalogProgress } = useCatalog(visible);
  // Prices power the Chase board (most-valuable-first page). The summary is a shared
  // load-once fetch that resolves well before the catalog parse; if it ever fails the plan
  // simply proposes without a chase page rather than blocking the wizard.
  const priceSummary = usePriceSummary();

  // Evolution families (id → ordered species) for the free pool. The slim catalog no longer ships
  // evolutionLine in bulk (it's lazy-loaded via rpc/card_detail), so without this every card reads
  // evolutionLine: [] and the wizard proposes NO evolution pages. Fetch it here — chunked at the
  // RPC's 50-id cap, cached forever — and feed it into proposePages. Fails soft to an empty map.
  const freeIdsKey = useMemo(() => freeCards.map((f) => f.id).join(','), [freeCards]);
  const [evoLines, setEvoLines] = useState<ReadonlyMap<string, string[]>>(new Map());
  // Waited for so the plan does not grow evolution pages after it is shown (MIC-022), but never past EVO_DEADLINE_MS.
  const [evoKey, setEvoKey] = useState<string | null>(null);
  const evoDone = evoKey === freeIdsKey || !freeIdsKey;
  useEffect(() => {
    if (!visible || evoKey === freeIdsKey || !freeIdsKey) return;
    const ids = freeIdsKey.split(',');
    let active = true;
    const finish = () => {
      if (active) setEvoKey(freeIdsKey);
      active = false;
    };
    const timer = setTimeout(finish, EVO_DEADLINE_MS);
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
    Promise.all(chunks.map((c) => fetchCardDetail(c).catch((): Record<string, CardDetail> => ({}))))
      .then((results) => {
        if (!active) return;
        const m = new Map<string, string[]>();
        for (const r of results)
          for (const [id, d] of Object.entries(r)) if (d.evolutionLine.length > 0) m.set(id, d.evolutionLine);
        setEvoLines(m);
        finish();
      })
      .catch(finish);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [visible, freeIdsKey, evoKey]);

  // The page the binder is being built for. It changes the plan, not just the drawing: a cluster
  // fills one page, so a 3×4 gathers twelve-card themes where a 3×3 gathers nine.
  const [shape, setShape] = useState<PageShape>(DEFAULT_SHAPE);

  // Scored candidates per story theme (lib/themeScores), over THE FREE CARDS ONLY: null while the read is in flight,
  // so the plan waits for it rather than proposing without scene pages and then changing under the user. Keyed by the
  // free cards, so it is scored again when they change; kept across openings otherwise.
  const pool = useMemo(() => new Set(freeIdsKey ? freeIdsKey.split(',') : []), [freeIdsKey]);
  const [themeRun, setThemeRun] = useState<{ key: string | null; lists: ThemeScore[][] | null; done: number }>({ key: null, lists: null, done: 0 });
  const themeScores = themeRun.key === freeIdsKey ? themeRun.lists : null;
  const themesDone = themeRun.key === freeIdsKey ? themeRun.done : 0;
  useEffect(() => {
    if (!visible || (themeRun.key === freeIdsKey && themeRun.lists)) return;
    const ctl = new AbortController();
    scoreThemesBounded(STORY_THEMES, {
      pool,
      concurrency: THEME_CONCURRENCY,
      timeoutMs: THEME_CALL_MS,
      deadlineMs: THEME_DEADLINE_MS,
      signal: ctl.signal,
      onProgress: (done) => {
        if (!ctl.signal.aborted) setThemeRun((r) => (r.key === freeIdsKey && r.lists ? r : { key: freeIdsKey, lists: null, done }));
      },
    }).then((res) => {
      if (!ctl.signal.aborted) setThemeRun({ key: freeIdsKey, lists: res.lists, done: STORY_THEMES.length });
    });
    return () => ctl.abort();
    // themeRun is read only to skip a pass already done; re-running on its every progress tick would restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, freeIdsKey, pool]);

  const rawPlan = useMemo(
    () =>
      visible && catalog && themeScores && evoDone
        ? proposePages(freeCards, catalog, priceSummary, evoLines, shape, themeScores)
        : null,
    [visible, catalog, priceSummary, freeCards, evoLines, shape, themeScores, evoDone],
  );
  // A short floor so a warm open does not flash the loader for one frame (was 3.5 s; MIC-022 cut it).
  const MIN_LOADER_MS = 600;
  const [minElapsed, setMinElapsed] = useState(false);
  useEffect(() => {
    if (!visible) return;
    const id = setTimeout(() => setMinElapsed(true), MIN_LOADER_MS);
    return () => {
      clearTimeout(id);
      setMinElapsed(false);
    };
  }, [visible]);
  const plan = rawPlan && minElapsed ? rawPlan : null;

  // What the loader shows while it waits: the three reads, each with where it is (MIC-022).
  const catalogFailed = !catalog && !!catalogError;
  const catalogFrac = catalog ? 1 : catalogStatus === 'parsing' ? 0.5 + 0.5 * (catalogProgress || 0) : 0.15;
  const themeFrac = themeScores ? 1 : themesDone / STORY_THEMES.length;
  const progressFrac = Math.min(1, catalogFrac * 0.5 + themeFrac * 0.4 + (evoDone ? 0.1 : 0));
  const steps = [
    { key: 'catalog', label: 'Card catalog', state: catalog ? 'Ready' : catalogStatus === 'parsing' ? `Indexing ${Math.round((catalogProgress || 0) * 100)}%` : 'Loading…' },
    { key: 'themes', label: 'Theme pages', state: themeScores ? 'Ready' : `${themesDone} of ${STORY_THEMES.length}` },
    { key: 'evo', label: 'Evolution lines', state: evoDone ? 'Ready' : 'Loading…' },
  ];
  const loaderView = catalogFailed ? (
    <View style={styles.center} testID="build-error">
      <ThemedText type="smallBold">Couldn’t load the card catalog.</ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.centerText}>
        Check your connection, then try again.
      </ThemedText>
      <Pressable onPress={retryCatalog} accessibilityRole="button" testID="build-retry" style={({ pressed }) => [styles.retry, pressed && { opacity: 0.7 }]}>
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View>
  ) : (
    <View style={styles.center} testID="build-loading">
      <LogoLoader label="Reading your collection…" />
      <View style={styles.bar} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(progressFrac * 100) }}>
        <View style={[styles.barFill, { width: `${Math.round(progressFrac * 100)}%` }]} />
      </View>
      <View style={styles.steps}>
        {steps.map((st) => (
          <View key={st.key} style={styles.step} testID={`build-step-${st.key}`}>
            <ThemedText type="small" themeColor="textSecondary">
              {st.label}
            </ThemedText>
            <ThemedText type="small" style={st.state === 'Ready' ? styles.stepDone : undefined}>
              {st.state === 'Ready' ? '✓ Ready' : st.state}
            </ThemedText>
          </View>
        ))}
      </View>
    </View>
  );

  // Ticked theme pages (default: all proposed) + the bulk sweep toggle.
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [bulkOn, setBulkOn] = useState(true);
  const togglePage = (key: string) =>
    setExcluded((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const chosenThemes = plan ? plan.proposals.filter((p) => !excluded.has(p.key)) : [];
  const chosenRaw: WizardProposal[] = [...chosenThemes, ...(bulkOn && plan ? plan.bulk : [])];
  // Cap the build at a sensible page ceiling (grass bulk goes first, then the rest of the bulk,
  // then evolution pages — see capProposals). The ceiling is the wizard's own taste call capped
  // by THIS user's per-binder page limit, so a build never lands over the tier's cap.
  const maxPages = wizardMaxPages(store.limits.pagesPerBinder);
  const chosen = capProposals(chosenRaw, maxPages);
  const trimmed = chosenRaw.length - chosen.length;
  const cardTotal = chosen.reduce((n, p) => n + p.cardIds.length, 0);
  // A build adds a binder — demo builds ("Try it out!") sit outside the cap, like the store's own
  // createBinder guard. At the cap the button goes quiet and the perk note explains why.
  const atBinderLimit = !asDemo && store.atBinderLimit;

  // Read only for the `offer` prop on the impression below: what a wall put in front of someone is
  // not recoverable after the fact. Held as the boolean rather than the object so the effect does
  // not re-run on every render (useTrial returns a fresh object each time).
  const offersTrial = trialOfferVisible(useTrial());

  // The wizard is the one michi gate with a real "backed out" signal: the wall is a persistent
  // perk inside a sheet the user can close, rather than a toast that always auto-expires. So this
  // is the only place a shown/dismissed pair carries information — see the note in ANALYTICS-
  // CAP-GATES.md about not emitting dismissals for non-interactive toasts.
  const capShown = useRef(false);
  useEffect(() => {
    if (!visible || !atBinderLimit) return;
    if (capShown.current) return; // once per appearance, not once per re-render
    capShown.current = true;
    trackCapGate({
      limit: 'binders',
      surface: 'build_wizard',
      tier: store.tier,
      used: store.binderCount,
      cap: store.limits.binders,
      // Neither a dialog nor a toast: a note inside a sheet they already had open. See `as`.
      as: 'inline',
      is_guest: store.tier === 'guest',
      // The same three-way branch the markup below draws, from the same predicate, so the event
      // and the screen cannot disagree about what was offered.
      offer: store.tier === 'guest' ? 'signin' : offersTrial ? 'trial' : 'upgrade',
    });
  }, [visible, atBinderLimit, store.tier, store.binderCount, store.limits.binders, offersTrial]);
  useEffect(() => {
    if (visible) return;
    // Closed. If the wall was shown and no binder was built, that is a dismissal; a successful
    // build clears the flag first (see build()), so this cannot fire on the converting path.
    if (capShown.current) trackCapGateDismissed({ limit: 'binders', surface: 'build_wizard', via: 'close' });
    capShown.current = false;
  }, [visible]);

  const build = () => {
    if (chosen.length === 0) return;
    const binder = store.createBinder({
      title: asDemo ? 'Example binder' : 'From my collection',
      pages: buildPages(chosen, shape),
      isDemo: asDemo || undefined,
    });
    // The store refuses past the binder cap — leave the sheet open on the perk note below.
    if (!binder) return;
    capShown.current = false; // built successfully; the close below is not a dismissal
    if (asDemo) track('demo.curation', { pages: chosen.length });
    onBuilt(binder.id, chosen.length);
    onClose();
  };

  if (shell) {
    const ready = !!plan && !guestGated && (plan.proposals.length > 0 || plan.bulk.length > 0);
    const shapeKey = `${shape.rows}x${shape.cols}`;
    return (
      <ModalShell
        visible={visible}
        title="Build a binder"
        subtitle={ready ? 'Theme pages from your unplaced cards. Untick any you don’t want.' : undefined}
        onClose={onClose}
        testID="build-v2"
        primary={
          ready
            ? {
                label: `Build binder · ${chosen.length} page${chosen.length === 1 ? '' : 's'}, ${cardTotal} cards`,
                onPress: build,
                disabled: chosen.length === 0 || atBinderLimit,
                testID: 'build-go',
              }
            : undefined
        }>
        {guestGated ? (
          <SignInPerk surface="build_sheet" message="Building from your collection reads the full card catalog. Create a free account to use it." />
        ) : !plan ? (
          loaderView
        ) : !ready ? (
          <Checklist items={[{ tone: 'info', text: 'Nothing left to place. Every owned copy is already in a binder.' }]} />
        ) : (
          <>
            {/* The page first: changing it re-plans everything below. */}
            <Field label="Page">
              <Segmented
                value={shapeKey}
                options={WIZARD_SHAPES.map((o) => ({ value: `${o.shape.rows}x${o.shape.cols}`, label: o.label }))}
                onChange={(v) => {
                  const o = WIZARD_SHAPES.find((w) => `${w.shape.rows}x${w.shape.cols}` === v);
                  if (o) setShape(o.shape);
                }}
                testID="build-shape"
              />
            </Field>
            {atBinderLimit ? (
              store.tier === 'guest' ? (
                <SignInPerk surface="binder_cap" message={binderLimitMessage(store.tier, store.limits)} />
              ) : (
                <CapGateOffer
                  message={binderLimitMessage(store.tier, store.limits)}
                  trialMessage={binderTrialMessage(store.limits)}
                  surface="build_wizard"
                  onBeforePress={() => {
                    // Clear before closing, or the close effect records a dismissal for a conversion.
                    capShown.current = false;
                    onClose();
                  }}
                />
              )
            ) : null}
            {trimmed > 0 ? (
              <Checklist items={[{ tone: 'info', text: `Capped at ${maxPages} pages: ${trimmed} bulk or evolution page${trimmed === 1 ? '' : 's'} left out.` }]} />
            ) : null}
            <Field label="Pages">
              <CheckRows
                rows={[
                  ...plan.proposals.map((p) => ({ key: p.key, title: p.title, detail: p.blurb, aside: `${p.cardIds.length} cards`, on: !excluded.has(p.key) })),
                  ...(plan.bulk.length > 0
                    ? [{ key: '__bulk', title: 'Bulk sweep', detail: 'Everything else, colour-blocked by energy type', aside: `${plan.bulk.length} page${plan.bulk.length === 1 ? '' : 's'}`, on: bulkOn }]
                    : []),
                ]}
                onToggle={(key) => (key === '__bulk' ? setBulkOn((v) => !v) : togglePage(key))}
                testID="build-pages"
              />
            </Field>
            <TcgscanSynergyNote />
          </>
        )}
      </ModalShell>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable onPress={(e) => e.stopPropagation()} style={styles.cardWrap}>
          <ThemedView type="backgroundElement" style={styles.card}>
            <View style={styles.header}>
              <ThemedText type="subtitle" style={styles.title}>
                Build a binder
              </ThemedText>
              <Pressable onPress={onClose} hitSlop={8}>
                <ThemedText type="link" themeColor="textSecondary">
                  Close
                </ThemedText>
              </Pressable>
            </View>

            {guestGated ? (
              <SignInPerk surface="build_sheet" message="Building from your collection reads the full card catalog. Create a free account to use it." />
            ) : !plan ? (
              loaderView
            ) : plan.proposals.length === 0 && plan.bulk.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                Nothing left to place. Every owned copy is already in a binder.
              </ThemedText>
            ) : (
              <>
                <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                  Theme pages found in your unplaced cards, evolution lines, single species,
                  artists, colours and more. Untick any you don’t want. Each page is composed
                  around its cards, with room set aside for your own art, and Reclaim can take any
                  card back out. Where a theme runs out of cards, pockets stay open: tap one to
                  browse, or use Fill.
                </ThemedText>

                {/* THE PAGE, chosen before the pages are read — a 12-pocket binder should be
                    planned for twelve, not laid out for nine and left short. Above the list
                    because changing it re-plans everything below. */}
                <View style={styles.shapeRow}>
                  <ThemedText type="small" themeColor="textSecondary">
                    Page
                  </ThemedText>
                  {WIZARD_SHAPES.map((opt) => {
                    const on = opt.shape.rows === shape.rows && opt.shape.cols === shape.cols;
                    return (
                      <Pressable
                        key={opt.label}
                        onPress={() => setShape(opt.shape)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                        style={({ pressed }) => [
                          styles.shapeChip,
                          on && styles.shapeChipOn,
                          pressed && styles.shapePressed,
                        ]}>
                        <ThemedText
                          type="small"
                          style={[styles.shapeChipText, on && styles.shapeChipTextOn]}>
                          {opt.label}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>

                {trimmed > 0 ? (
                  <ThemedText type="small" themeColor="textSecondary" style={styles.trimNote}>
                    Capped at {maxPages} pages, {trimmed} extra bulk/evolution page
                    {trimmed === 1 ? '' : 's'} left out. Untick pages above to swap which ones make it in.
                  </ThemedText>
                ) : null}

                <TcgscanSynergyNote />

                <ScrollView style={styles.list}>
                  {plan.proposals.map((p) => {
                    const on = !excluded.has(p.key);
                    return (
                      <Pressable
                        key={p.key}
                        onPress={() => togglePage(p.key)}
                        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                        <View style={[styles.check, on && styles.checkOn]}>
                          {on ? <Text style={styles.checkMark}>✓</Text> : null}
                        </View>
                        <View style={styles.rowText}>
                          <ThemedText type="smallBold" numberOfLines={1}>
                            {p.title}
                            <ThemedText type="small" themeColor="textSecondary">
                              {'  '}· {p.cardIds.length} cards
                            </ThemedText>
                          </ThemedText>
                          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                            {p.blurb}
                          </ThemedText>
                        </View>
                      </Pressable>
                    );
                  })}

                  {plan.bulk.length > 0 ? (
                    <Pressable
                      onPress={() => setBulkOn((v) => !v)}
                      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                      <View style={[styles.check, bulkOn && styles.checkOn]}>
                        {bulkOn ? <Text style={styles.checkMark}>✓</Text> : null}
                      </View>
                      <View style={styles.rowText}>
                        <ThemedText type="smallBold" numberOfLines={1}>
                          Bulk sweep
                          <ThemedText type="small" themeColor="textSecondary">
                            {'  '}· {plan.bulk.length} page{plan.bulk.length === 1 ? '' : 's'}
                          </ThemedText>
                        </ThemedText>
                        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                          Everything else, colour-blocked by energy type.
                        </ThemedText>
                      </View>
                    </Pressable>
                  ) : null}
                </ScrollView>

                {atBinderLimit ? (
                  store.tier === 'guest' ? (
                    <SignInPerk surface="binder_cap" message={binderLimitMessage(store.tier, store.limits)} />
                  ) : (
                    <CapGateOffer
                      message={binderLimitMessage(store.tier, store.limits)}
                      trialMessage={binderTrialMessage(store.limits)}
                      surface="build_wizard"
                      onBeforePress={() => {
                        // They pressed the offer. Clear the flag BEFORE closing, or the close
                        // effect above records a dismissal against someone who converted --
                        // the same mistake the cap dialog's single onClose used to make.
                        capShown.current = false;
                        onClose();
                      }}
                    />
                  )
                ) : null}

                <Pressable
                  onPress={build}
                  disabled={chosen.length === 0 || atBinderLimit}
                  style={({ pressed }) => [
                    styles.buildBtn,
                    (pressed || chosen.length === 0 || atBinderLimit) && styles.pressed,
                  ]}>
                  <Text style={styles.buildBtnText}>
                    Build binder · {chosen.length} page{chosen.length === 1 ? '' : 's'}, {cardTotal}{' '}
                    cards
                  </Text>
                </Pressable>
              </>
            )}
          </ThemedView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  shapeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
    marginBottom: Spacing.three,
  },
  shapeChip: {
    paddingVertical: 5,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
  },
  shapeChipOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  shapeChipText: { color: Palette.ink2, fontWeight: Weight.semibold },
  shapeChipTextOn: { color: Palette.accentText },
  shapePressed: { opacity: 0.7 },
  backdrop: {
    flex: 1,
    backgroundColor: Palette.scrim45,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  cardWrap: { width: '100%', maxWidth: 460 },
  card: { borderRadius: Radii.page, padding: Spacing.four, gap: Spacing.three, maxHeight: '100%' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: FontSize.h2, lineHeight: 26 },
  sub: { lineHeight: 20 },
  trimNote: { lineHeight: 18, fontStyle: 'italic' },
  center: { paddingVertical: Spacing.four, alignItems: 'center', gap: Spacing.two },
  centerText: { textAlign: 'center' },
  bar: { width: '100%', maxWidth: 280, height: 6, borderRadius: 3, backgroundColor: Palette.hairlineStrong, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: Palette.accent },
  steps: { width: '100%', maxWidth: 280, gap: 2 },
  step: { flexDirection: 'row', justifyContent: 'space-between', minHeight: 22, alignItems: 'center' },
  stepDone: { color: Palette.success },
  retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.four, borderRadius: Radius.pill, backgroundColor: Palette.accent, marginTop: Spacing.one },
  retryText: { color: Palette.accentText, fontSize: FontSize.control, fontWeight: Weight.bold },
  list: { maxHeight: 380 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
  },
  rowText: { flex: 1, gap: 1 },
  check: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Palette.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  checkMark: { color: Palette.accentText, fontSize: FontSize.sm, fontWeight: Weight.bold },
  pressed: { opacity: 0.7 },
  buildBtn: {
    backgroundColor: Palette.accent,
    borderRadius: Radius.pill,
    paddingVertical: Spacing.three,
    alignItems: 'center',
  },
  buildBtnText: { color: Palette.accentText, fontSize: FontSize.md, fontWeight: Weight.semibold },
});
