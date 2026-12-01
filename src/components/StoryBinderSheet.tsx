/**
 * STORY BINDER (early access, VIP only, unadvertised).
 *
 * Pick a story — Seasons, Day to night, Habitats, Moods, Weather — and the sheet builds a whole
 * binder from the illustration-tagged cards: a cover page, then one two-page spread per theme,
 * each designed on its own (see `src/data/storyBinder.ts`), with every reserved art panel dressed
 * automatically from Pexels and Pixabay (`src/lib/stockArt.ts`). Nothing is capped: a six-theme
 * story builds thirteen pages and fills every panel.
 *
 * The build is two phases. The PAGES land in one `createBinder` call, so the binder exists and
 * can be opened at once. The ART then arrives panel by panel — each is a search, a download into
 * the user's bucket and a `placeArtPanels` — with a progress line here, and the sheet hands off
 * to the binder when the last panel is in. Closing the sheet mid-way leaves the panels already
 * placed and stops fetching the rest; the binder keeps its reserved gaps, which Slice Studio can
 * fill by hand.
 *
 * TWO WAYS TO BUILD (2026-10-21). "Themed spreads" is the original: one two-page spread per theme,
 * the strongest cards seated nearest the art. "Curated pages" is the owner's later method, rated
 * one of the best for binder building: each page seeded with one tight identity (an evolution
 * family, one hand, one palette, a clique of lookalikes), filled only while a candidate keeps that
 * identity, trimmed to a template size and seated by the arranger (data/storyPages). Curated pages
 * take longer to plan (likeness is read from the data server per page) and skip the dressed cover.
 *
 * The gate is `limits.multiPageCompose` (VIP, the same flag as "pages around this card"): this is
 * an experiment the owner wants to play with before deciding how it is sold, so nothing on any
 * marketing surface mentions it. The entry point is one small button on My binders that only a
 * VIP sees.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { findSimilarToMany, loadColorIndex } from 'tcgscan-browse';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { FontSize, Palette, Radii, Radius, Spacing, Weight } from '@/constants/theme';
import { uuidv4, type DemoBinder, type DemoPage } from '@/data/binderTypes';
import { WIZARD_SHAPES } from '@/data/binderWizard';
import { planStoryBinder, themeCandidates, type ArtJob, type PageShape, type RarityMode, type StoryPlan, type ThemeScore } from '@/data/storyBinder';
import { planPages, type PagesProviders, type PoolCard } from '@/data/storyPages';
import { applyCoverArt, dropCoverArt, planStoryCover } from '@/data/storyCover';
import { STORY_TEMPLATES, type StoryTemplate } from '@/data/storyThemes';
import { hasBinderCovers } from '@/data/tiers';
import { useCatalog } from '@/hooks/use-catalog';
import { useOwnedCards } from '@/hooks/use-owned-cards';
import { track } from '@/lib/analytics';
import { depthOfCards } from '@/lib/depth';
import { similarityAmong } from '@/lib/similarity';
import { fetchStockArtForAspect, fetchStockArtForPanel } from '@/lib/stockArt';
import { scoreThemes } from '@/lib/themeScores';
import { useAuth } from '@/store/auth';
import { useBinders } from '@/store/binders';
import { DropdownSelect } from '@/components/ui/DropdownSelect';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Checklist, Field, MoreOptions, PriceLine, Segmented, ToggleRow } from '@/components/ui/modal/ModalParts';
import { flag } from '@/lib/flags';

/** MIC-086 ('dev'): Story binder on the one modal shell: the story first, rare choices folded, Build pinned. */
const MODAL_SHELL = flag('modal-shell');

type Source = 'catalog' | 'collection';
type BuildMode = 'spreads' | 'pages';
/** How strict the curated fill is: the likeness floor a fill card must clear (data/storyPages). */
const FILL_FLOORS = { strict: 0.68, fuller: 0.62 } as const;
type FillStrictness = keyof typeof FILL_FLOORS;

interface Progress {
  done: number;
  total: number;
  label: string;
  failed: number;
}

export function StoryBinderSheet({
  visible,
  onClose,
  onBuilt,
  onCap,
  shell = MODAL_SHELL,
}: {
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
  visible: boolean;
  onClose: () => void;
  /** The binder exists and its art is in (or was skipped): the parent opens it. */
  onBuilt: (binderId: string, pageCount: number, artPlaced: number, artFailed: number) => void;
  /** The store refused a new binder (binder cap). */
  onCap: () => void;
}) {
  const store = useBinders();
  // THE STORE, LIVE. `build` runs for a minute after the tap that started it, and the `store` it
  // closed over is the render's snapshot: its `placeArtPanels` looks the binder up in a `binders`
  // array that does not yet contain the one `createBinder` just added, and returns without a word.
  // Every panel stayed a reserved gap on the first real build for exactly this reason. Read the
  // latest store through a ref at the moment each panel is placed.
  const storeRef = useRef(store);
  useEffect(() => {
    storeRef.current = store;
  }, [store]);
  const owned0 = useOwnedCards();
  const owned = owned0;
  const { profile } = useAuth();
  const coversAllowed = hasBinderCovers(store.tier);

  const [templateId, setTemplateId] = useState<string>(STORY_TEMPLATES[0].id);
  const [shape, setShape] = useState<PageShape>(WIZARD_SHAPES[WIZARD_SHAPES.length - 1].shape);
  const [source, setSource] = useState<Source>('catalog');
  const [rarity, setRarity] = useState<RarityMode>('illustration');
  const [withArt, setWithArt] = useState(true);
  const [withCover, setWithCover] = useState(true);
  const [mode, setMode] = useState<BuildMode>('spreads');
  const [perTheme, setPerTheme] = useState(3);
  const [strictness, setStrictness] = useState<FillStrictness>('strict');
  // Curated pages read card facts (line, hand, class, type) off the catalogue; spreads do not need it.
  const { catalog } = useCatalog(visible && mode === 'pages');
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelled = useRef(false);

  const template: StoryTemplate = STORY_TEMPLATES.find((t) => t.id === templateId) ?? STORY_TEMPLATES[0];

  // THE SCORING HAPPENS ON THE SERVER (see lib/themeScores). This used to download the whole
  // tagged corpus and score it here; the corpus is not downloadable any more, so the sheet asks
  // for one scored candidate list per theme in the chosen template and plans from that.
  //
  // RE-FETCHED ON TEMPLATE AND SOURCE, NOT ON EVERY CONTROL. Of the four things the sheet lets you
  // change, only those two alter which cards are scored; `shape` is pure layout and `rarity` is a
  // filter over rows already in hand (themeCandidates applies it). So a session is a handful of
  // calls, and the two controls people fiddle with most stay instant.
  // KEYED, not cleared. The obvious shape is to setRanked(null) at the top of the effect and fill
  // it in when the read lands, but that is a synchronous setState in an effect body and the
  // compiler rules refuse it. Carrying the request key WITH the answer says the same thing without
  // the extra render: a result whose key is not the current one is simply not shown.
  const [ranked, setRanked] = useState<{ key: string; lists: ThemeScore[][] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const rankKey = `${template.id}|${source === 'collection' ? `c:${owned0?.size ?? 0}` : 'all'}`;
  useEffect(() => {
    if (!visible || ranked?.key === rankKey) return;
    let live = true;
    const pool = source === 'collection' ? owned0 ?? new Set<string>() : null;
    scoreThemes(template.spreads, { pool }).then((lists) => {
      if (!live) return;
      setRanked({ key: rankKey, lists });
      // FAIL-SOFT IS NOT SILENT HERE. scoreTheme returns [] on any failure, so an outage and a
      // template nothing matches look identical from this side. Every theme empty is the one that
      // is almost certainly a failure rather than an answer, and it is worth saying so: the old
      // read showed a refusal in the sheet, and going quiet would be a regression from that.
      setLoadError(lists.every((l) => l.length === 0) ? 'No cards could be scored for this story. Check your connection and try again.' : null);
    });
    return () => { live = false; };
  }, [visible, template, source, rankKey, owned0, ranked?.key]);
  /** The scores for the CURRENT template and source, or null while a change is in flight. */
  const lists = ranked?.key === rankKey ? ranked.lists : null;
  const pool = useMemo(() => (source === 'collection' ? owned ?? new Set<string>() : null), [source, owned]);

  // How many cards each theme has to choose from, so the picker shows what a story will be made of.
  const counts = useMemo(
    () => template.spreads.map((_theme, i) => themeCandidates(lists?.[i] ?? [], { pool, rarity }).filter((s) => s.qualifies).length),
    [lists, template, pool, rarity],
  );

  const building = progress !== null;

  /** Dress every reserved panel from stock art, one at a time, with the progress line. */
  const placeArt = async (binder: DemoBinder, jobs: ArtJob[], usedHits: Set<string>): Promise<{ placed: number; failed: number }> => {
    let placed = 0;
    let failed = 0;
    for (const [i, job] of jobs.entries()) {
      if (cancelled.current) break;
      setProgress({ done: i, total: jobs.length, label: job.label, failed });
      const page = binder.pages[job.pageIndex];
      const art = page ? await fetchStockArtForPanel(job.queries, job.rowSpan, job.colSpan, job.kind, usedHits) : null;
      if (cancelled.current) break;
      if (art && page) {
        storeRef.current.placeArtPanels(binder.id, page.id, job.row, job.col, [
          { r: 0, c: 0, rs: job.rowSpan, cs: job.colSpan, imageUrl: art.imageUrl, crop: art.crop, attribution: art.attribution },
        ]);
        placed += 1;
      } else {
        failed += 1;
        console.warn('[story] no art for panel', job.label, job.queries);
      }
    }
    return { placed, failed };
  };

  /**
   * CURATED PAGES. Per theme: the scored pool as the arranger's cards, then data/storyPages finds
   * the identities, seeds, fills while coherent and arranges. Likeness comes from the data server
   * (Find Similar to many for the fill, Find Similar per card for the page), palettes from the
   * on-device colour index, depth words from the depth RPC. No cover page: the binder opens on its
   * first identity.
   */
  const buildPages = async () => {
    if (!lists || building || !catalog) return;
    setError(null);
    cancelled.current = false;
    const themes = template.spreads;
    setProgress({ done: 0, total: themes.length, label: `Planning ${themes[0]?.title ?? ''}`, failed: 0 });
    const index = await loadColorIndex();
    const providers: PagesProviders = {
      likenessToCentre: async (seedIds, poolIds) => {
        const want = new Set(poolIds);
        const hits = await findSimilarToMany([...seedIds], 400);
        const out = new Map<string, number>();
        for (const h of hits) if (want.has(h.id)) out.set(h.id, Math.max(0, Math.min(1, h.similarity)));
        return out;
      },
      pairwise: (ids) => similarityAmong(ids),
      depthWords: (ids) => depthOfCards(ids),
    };
    const pages: DemoPage[] = [];
    const artJobs: ArtJob[] = [];
    const used = new Set<string>();
    let identities = 0;
    for (const [i, theme] of themes.entries()) {
      if (cancelled.current) return;
      setProgress({ done: i, total: themes.length, label: `Planning ${theme.title}`, failed: 0 });
      const scored = themeCandidates(lists[i] ?? [], { pool, rarity }).filter((s) => s.qualifies && !used.has(s.card.id));
      const poolCards: PoolCard[] = [];
      for (const sc of scored.slice(0, 300)) {
        const c = catalog.getCard(sc.card.id);
        if (!c || c.kind !== 'standard') continue;
        poolCards.push({
          id: c.id,
          name: c.name,
          evolutionLine: c.evolutionLine,
          evolutionStage: c.evolutionStage,
          illustrator: c.illustrator || undefined,
          setId: c.setId,
          number: c.number,
          fullArtKind: c.fullArtKind || undefined,
          fullArt: c.fullArt,
          rarity: c.rarity,
          types: c.types,
          palette: index?.has(c.id) ? index.colors(c.id, 'art') : undefined,
          strength: sc.score,
          trainer: c.types.length === 0,
        });
      }
      try {
        const plan = await planPages(poolCards, providers, {
          shape,
          maxPages: perTheme,
          fillFloor: FILL_FLOORS[strictness],
          mkId: uuidv4,
          art: { queries: theme.art, kind: theme.artKind ?? 'any', label: theme.title },
          fromCollection: !!pool,
        });
        const offset = pages.length;
        for (const p of plan.pages) {
          p.cards.forEach((c) => used.add(c.id));
          pages.push(p.page);
        }
        for (const j of plan.artJobs) artJobs.push({ ...j, pageIndex: j.pageIndex + offset });
        identities += plan.pages.length;
      } catch (e) {
        console.warn('[story] curated pages failed for', theme.title, e);
      }
    }
    if (cancelled.current) return;
    if (!pages.length) {
      setProgress(null);
      setError('No page held together at this strictness. Try "Fuller pages", or another story.');
      return;
    }
    const themeList = themes.map((t) => t.title.toLowerCase()).join(', ');
    const binder = store.createBinder({ title: template.title, description: `${identities} pages, each one idea: ${themeList}.`, pages });
    if (!binder) {
      setProgress(null);
      onCap();
      return;
    }
    track('story.build', { template: template.id, pages: pages.length, art: withArt ? artJobs.length : 0, source, rarity, mode: 'pages', strictness });
    const { placed, failed } = await placeArt(binder, withArt ? artJobs : [], new Set<string>());
    if (cancelled.current) return;
    setProgress(null);
    onBuilt(binder.id, pages.length, placed, failed);
    onClose();
  };

  const build = async () => {
    if (mode === 'pages') return buildPages();
    if (!lists || building) return;
    setError(null);
    cancelled.current = false;
    let plan: StoryPlan;
    let seed = '';
    try {
      // One seed for the plan and its cover, minted per build: every story binder gets its own
      // page rhythm and cover arrangement, and nothing about it depends on the clock or the user.
      seed = uuidv4();
      plan = planStoryBinder({ ranked: lists, template, shape, pool, rarity, mkId: uuidv4, seed });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not plan this story.');
      return;
    }
    const binder = store.createBinder({ title: plan.title, description: plan.description, pages: plan.pages });
    if (!binder) {
      onCap();
      return;
    }
    track('story.build', { template: template.id, pages: plan.pages.length, art: withArt ? plan.artJobs.length : 0, source, rarity });

    const jobs = withArt ? plan.artJobs : [];
    setProgress({ done: 0, total: jobs.length, label: jobs[0]?.label ?? '', failed: 0 });
    const usedHits = new Set<string>();
    const dressed = await placeArt(binder, jobs, usedHits);
    let placed = dressed.placed;
    let failed = dressed.failed;
    if (cancelled.current) return;

    // ── The cover: a preview of the story on the four surfaces, its pictures fetched like the
    // panels' (and never one already used on a page). Written whole, once, at the end.
    if (withCover && coversAllowed) {
      const author = profile?.username ? `@${profile.username}` : profile?.display_name ?? '';
      const coverPlan = planStoryCover({ template, plan, author, date: new Date(), rarity, source, artPlaced: placed, mkId: uuidv4, seed });
      let cover = coverPlan.cover;
      const coverJobs = withArt ? coverPlan.artJobs : [];
      for (const [i, job] of coverJobs.entries()) {
        if (cancelled.current) break;
        setProgress({ done: jobs.length + i, total: jobs.length + coverJobs.length, label: job.label, failed });
        const art = await fetchStockArtForAspect(job.queries, job.aspect, job.kind, usedHits);
        if (cancelled.current) break;
        if (art) {
          cover = applyCoverArt(cover, job.id, { imageUrl: art.imageUrl, crop: art.crop, attribution: art.attribution, aspect: art.hit.width / art.hit.height });
          placed += 1;
        } else {
          cover = dropCoverArt(cover, job.id);
          failed += 1;
          console.warn('[story] no art for cover', job.label, job.queries);
        }
      }
      if (cancelled.current) return;
      // Anything still empty (art turned off, or a job skipped) must not reach the database.
      for (const id of coverPlan.artJobs.map((j) => j.id)) {
        if (!coverJobs.some((j) => j.id === id)) cover = dropCoverArt(cover, id);
      }
      storeRef.current.updateBinder(binder.id, { cover });
    }

    setProgress(null);
    onBuilt(binder.id, plan.pages.length, placed, failed);
    onClose();
  };

  // Closing mid-build stops the remaining fetches; the panels already placed stay.
  const close = () => {
    cancelled.current = true;
    setProgress(null);
    setError(null);
    onClose();
  };

  const ready = !!lists && (mode === 'spreads' || !!catalog);
  const thin = counts.filter((c) => c < 6).length;
  const curated = mode === 'pages';

  if (shell) {
    const buildLabel = curated
      ? `Build ${template.title.toLowerCase()} · up to ${template.spreads.length * perTheme} pages`
      : `Build ${template.title.toLowerCase()} · ${1 + template.spreads.length * 2} pages${withCover && coversAllowed ? ' + cover' : ''}`;
    const shapeKey = `${shape.rows}x${shape.cols}`;
    const noCollection = !owned || owned.size === 0;
    const moreSummary = [
      WIZARD_SHAPES.find((s) => s.shape.rows === shape.rows && s.shape.cols === shape.cols)?.label.split(' ')[0],
      source === 'catalog' ? 'whole catalog' : 'my collection',
      rarity === 'illustration' ? 'illustration rares' : 'every printing',
      withArt ? 'art filled' : 'art left empty',
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <ModalShell
        visible={visible}
        title="Story binder · early access"
        subtitle={curated ? 'A whole binder, one idea per page, art panels dressed for you.' : 'A cover, then one two-page spread per theme, art panels dressed for you.'}
        onClose={close}
        testID="story-v2"
        footer={
          progress ? (
            <View style={styles.progress}>
              <ActivityIndicator />
              <View style={styles.progressText}>
                <ThemedText type="smallBold">
                  {progress.label.startsWith('Planning ') ? 'Planning the pages' : 'Dressing the pages'} · {Math.min(progress.done + 1, progress.total)} of {progress.total}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                  {progress.label}
                  {progress.failed ? ` · ${progress.failed} skipped` : ''}
                </ThemedText>
              </View>
            </View>
          ) : undefined
        }
        primary={progress ? undefined : { label: buildLabel, onPress: () => void build(), disabled: !ready, testID: 'story-build' }}>
        {!ready ? (
          <View style={styles.center}>
            {loadError ? null : <ActivityIndicator />}
            <ThemedText type="small" themeColor="textSecondary">
              {loadError ?? 'Loading the tagged cards…'}
            </ThemedText>
          </View>
        ) : (
          <View style={[styles.shellBody, building && styles.chipOff]} pointerEvents={building ? 'none' : 'auto'}>
            <Field label="Build">
              <Segmented<BuildMode>
                value={mode}
                options={[
                  { value: 'spreads', label: 'Themed spreads' },
                  { value: 'pages', label: 'Curated pages' },
                ]}
                onChange={setMode}
                testID="story-mode"
              />
            </Field>
            {curated ? (
              <>
                <Field label="Pages per theme, up to">
                  <Segmented
                    value={String(perTheme)}
                    options={[2, 3, 4, 6].map((k) => ({ value: String(k), label: String(k) }))}
                    onChange={(v) => setPerTheme(Number(v))}
                    testID="story-per-theme"
                  />
                </Field>
                <Field label="Fill" hint={strictness === 'strict' ? 'Stops when the next card would weaken the idea; an art panel takes the gap.' : 'Lets a near match in.'}>
                  <Segmented<FillStrictness>
                    value={strictness}
                    options={[
                      { value: 'strict', label: 'One idea, strictly' },
                      { value: 'fuller', label: 'Fuller pages' },
                    ]}
                    onChange={setStrictness}
                    testID="story-fill"
                  />
                </Field>
              </>
            ) : null}
            <Field label="Story" hint={template.blurb}>
              <DropdownSelect
                label="Story"
                caption={false}
                plain
                value={templateId}
                options={STORY_TEMPLATES.map((t) => ({ id: t.id, label: t.title }))}
                onChange={setTemplateId}
                testID="story-template"
              />
            </Field>
            <View>
              {template.spreads.map((theme, i) => (
                <PriceLine key={theme.id} text={theme.title} amount={`${counts[i]} cards`} />
              ))}
            </View>
            {thin > 0 && !curated ? (
              <Checklist
                items={[{ tone: 'warn', text: `${thin === 1 ? 'One theme has' : `${thin} themes have`} fewer than six cards; those spreads will have empty pockets.` }]}
              />
            ) : null}
            <MoreOptions summary={moreSummary} testID="story-more">
              <Field label="Page shape">
                <Segmented
                  value={shapeKey}
                  options={WIZARD_SHAPES.map((s) => ({ value: `${s.shape.rows}x${s.shape.cols}`, label: s.label }))}
                  onChange={(v) => {
                    const s = WIZARD_SHAPES.find((w) => `${w.shape.rows}x${w.shape.cols}` === v);
                    if (s) setShape(s.shape);
                  }}
                  testID="story-shape"
                />
              </Field>
              <Field label="Cards from">
                <Segmented<Source>
                  value={source}
                  options={[
                    { value: 'catalog', label: 'The whole catalog' },
                    { value: 'collection', label: 'My collection', disabled: noCollection },
                  ]}
                  onChange={setSource}
                  testID="story-source"
                />
              </Field>
              <Field label="Printings">
                <Segmented<RarityMode>
                  value={rarity}
                  options={[
                    { value: 'illustration', label: 'Illustration rares' },
                    { value: 'all', label: 'Every printing' },
                  ]}
                  onChange={setRarity}
                  testID="story-rarity"
                />
              </Field>
              <ToggleRow label="Fill the art panels automatically" detail={withArt ? undefined : 'The panels are left for you'} value={withArt} onChange={setWithArt} testID="story-art" />
              {coversAllowed && !curated ? (
                <ToggleRow
                  label="Dress the cover too"
                  detail="Title, contents, credits and the hero cards on the four cover surfaces"
                  value={withCover}
                  onChange={setWithCover}
                  testID="story-cover"
                />
              ) : null}
            </MoreOptions>
          </View>
        )}
        {error ? <Checklist items={[{ tone: 'warn', text: error }]} /> : null}
      </ModalShell>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable onPress={(e) => e.stopPropagation()} style={styles.cardWrap}>
          <ThemedView type="backgroundElement" style={styles.card}>
            <View style={styles.header}>
              <View style={styles.headText}>
                <ThemedText type="subtitle" style={styles.title}>
                  Story binder
                </ThemedText>
                <Text style={styles.early}>early access</Text>
              </View>
              <Pressable onPress={close} accessibilityRole="button" hitSlop={10}>
                <ThemedText type="small" themeColor="textSecondary">
                  Close
                </ThemedText>
              </Pressable>
            </View>
            <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
              {curated
                ? 'A whole binder, one idea per page: a family, a hand, a palette, or pictures that read alike, each page filled only with cards that keep the idea, then arranged. Every art panel is dressed automatically.'
                : 'A whole binder that tells a story: a cover, then one two-page spread per theme. Every art panel is dressed automatically from Pexels and Pixabay.'}
            </ThemedText>

            {!ready ? (
              <View style={styles.center}>
                {loadError ? null : <ActivityIndicator />}
                <ThemedText type="small" themeColor="textSecondary">
                  {loadError ?? 'Loading the tagged cards…'}
                </ThemedText>
              </View>
            ) : (
              <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
                <Label>Build</Label>
                <View style={styles.chips}>
                  <Chip on={mode === 'spreads'} onPress={() => setMode('spreads')} disabled={building}>
                    Themed spreads
                  </Chip>
                  <Chip on={mode === 'pages'} onPress={() => setMode('pages')} disabled={building}>
                    Curated pages
                  </Chip>
                </View>
                {curated ? (
                  <>
                    <Label>Pages per theme</Label>
                    <View style={styles.chips}>
                      {[2, 3, 4, 6].map((k) => (
                        <Chip key={k} on={perTheme === k} onPress={() => setPerTheme(k)} disabled={building}>
                          {`Up to ${k}`}
                        </Chip>
                      ))}
                    </View>
                    <Label>Fill</Label>
                    <View style={styles.chips}>
                      <Chip on={strictness === 'strict'} onPress={() => setStrictness('strict')} disabled={building}>
                        One idea, strictly
                      </Chip>
                      <Chip on={strictness === 'fuller'} onPress={() => setStrictness('fuller')} disabled={building}>
                        Fuller pages
                      </Chip>
                    </View>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.blurb}>
                      Strict pages stop when the next card would weaken the idea, and take an art panel instead. Fuller pages let a near match in.
                    </ThemedText>
                  </>
                ) : null}
                <Label>Story</Label>
                <View style={styles.chips}>
                  {STORY_TEMPLATES.map((t) => (
                    <Chip key={t.id} on={t.id === templateId} onPress={() => setTemplateId(t.id)} disabled={building}>
                      {t.title}
                    </Chip>
                  ))}
                </View>
                <ThemedText type="small" themeColor="textSecondary" style={styles.blurb}>
                  {template.blurb}
                </ThemedText>
                <View style={styles.themes}>
                  {template.spreads.map((theme, i) => (
                    <View key={theme.id} style={styles.themeRow}>
                      <ThemedText type="smallBold">{theme.title}</ThemedText>
                      <ThemedText type="small" themeColor="textSecondary" style={styles.themeCount}>
                        {counts[i]} cards
                      </ThemedText>
                    </View>
                  ))}
                </View>
                {thin > 0 && !curated ? (
                  <ThemedText type="small" themeColor="textSecondary" style={styles.note}>
                    {thin === 1 ? 'One theme' : `${thin} themes`} {thin === 1 ? 'has' : 'have'} fewer than six cards here; those spreads
                    will have empty pockets.
                  </ThemedText>
                ) : null}

                <Label>Page shape</Label>
                <View style={styles.chips}>
                  {WIZARD_SHAPES.map((s) => (
                    <Chip
                      key={s.label}
                      on={s.shape.rows === shape.rows && s.shape.cols === shape.cols}
                      onPress={() => setShape(s.shape)}
                      disabled={building}>
                      {s.label}
                    </Chip>
                  ))}
                </View>

                <Label>Cards from</Label>
                <View style={styles.chips}>
                  <Chip on={source === 'catalog'} onPress={() => setSource('catalog')} disabled={building}>
                    The whole catalog
                  </Chip>
                  <Chip on={source === 'collection'} onPress={() => setSource('collection')} disabled={building || !owned || owned.size === 0}>
                    My collection
                  </Chip>
                </View>

                <Label>Printings</Label>
                <View style={styles.chips}>
                  <Chip on={rarity === 'illustration'} onPress={() => setRarity('illustration')} disabled={building}>
                    Illustration rares and full arts
                  </Chip>
                  <Chip on={rarity === 'all'} onPress={() => setRarity('all')} disabled={building}>
                    Every printing
                  </Chip>
                </View>

                <Label>Art</Label>
                <View style={styles.chips}>
                  <Chip on={withArt} onPress={() => setWithArt(true)} disabled={building}>
                    Fill the panels automatically
                  </Chip>
                  <Chip on={!withArt} onPress={() => setWithArt(false)} disabled={building}>
                    Leave the panels for me
                  </Chip>
                </View>

                {coversAllowed && !curated ? (
                  <>
                    <Label>Binder cover</Label>
                    <View style={styles.chips}>
                      <Chip on={withCover} onPress={() => setWithCover(true)} disabled={building}>
                        Dress the cover too
                      </Chip>
                      <Chip on={!withCover} onPress={() => setWithCover(false)} disabled={building}>
                        No cover
                      </Chip>
                    </View>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.blurb}>
                      Title, blurb and a picture on the front; the contents and a picture per theme inside the front;
                      the numbers, the tags and credits inside the back; the hero cards fanned on the back.
                    </ThemedText>
                  </>
                ) : null}
              </ScrollView>
            )}

            {error ? (
              <ThemedText type="small" style={styles.error}>
                {error}
              </ThemedText>
            ) : null}

            {progress ? (
              <View style={styles.progress}>
                <ActivityIndicator />
                <View style={styles.progressText}>
                  <ThemedText type="smallBold">
                    {progress.label.startsWith('Planning ') ? 'Planning the pages' : 'Dressing the pages'} · {Math.min(progress.done + 1, progress.total)} of {progress.total}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                    {progress.label}
                    {progress.failed ? ` · ${progress.failed} skipped` : ''}
                  </ThemedText>
                </View>
              </View>
            ) : (
              <Pressable
                onPress={build}
                disabled={!ready}
                accessibilityRole="button"
                style={({ pressed }) => [styles.primary, !ready && styles.primaryOff, pressed && styles.pressed]}>
                <Text style={styles.primaryText}>
                  {curated
                    ? `Build ${template.title.toLowerCase()} · up to ${template.spreads.length * perTheme} pages`
                    : `Build ${template.title.toLowerCase()} · ${1 + template.spreads.length * 2} pages${withCover && coversAllowed ? ' + cover' : ''}`}
                </Text>
              </Pressable>
            )}
          </ThemedView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function Label({ children }: { children: string }) {
  return (
    <ThemedText type="smallBold" style={styles.label}>
      {children}
    </ThemedText>
  );
}

function Chip({ on, onPress, disabled, children }: { on: boolean; onPress: () => void; disabled?: boolean; children: string }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: on, disabled }}
      style={({ pressed }) => [styles.chip, on && styles.chipOn, disabled && styles.chipOff, pressed && styles.pressed]}>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{children}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: Palette.scrim45, alignItems: 'center', justifyContent: 'center', padding: Spacing.four },
  cardWrap: { width: '100%', maxWidth: 480 },
  card: { borderRadius: Radii.page, padding: Spacing.four, gap: Spacing.three, maxHeight: '100%' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headText: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  title: { fontSize: FontSize.h2, lineHeight: 26 },
  early: {
    color: Palette.accent,
    fontSize: FontSize.xs,
    fontWeight: Weight.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    borderWidth: 1,
    borderColor: Palette.accent,
    borderRadius: Radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  sub: { lineHeight: 20 },
  center: { paddingVertical: Spacing.four, alignItems: 'center', gap: Spacing.two },
  list: { maxHeight: 420 },
  listContent: { gap: Spacing.two },
  label: { marginTop: Spacing.two, textTransform: 'uppercase', letterSpacing: 0.5, fontSize: FontSize.xs, color: Palette.ink2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { paddingVertical: 5, paddingHorizontal: Spacing.three, borderRadius: Radius.pill, borderWidth: 1, borderColor: Palette.hairlineStrong },
  chipOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  chipOff: { opacity: 0.45 },
  chipText: { color: Palette.ink2, fontWeight: Weight.semibold, fontSize: FontSize.label },
  chipTextOn: { color: Palette.accentText },
  blurb: { lineHeight: 18 },
  themes: { gap: 2, marginTop: 2 },
  themeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  themeCount: { fontVariant: ['tabular-nums'] },
  note: { lineHeight: 18, fontStyle: 'italic' },
  error: { color: Palette.danger },
  progress: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.two },
  progressText: { flex: 1, gap: 2 },
  shellBody: { gap: Spacing.three },
  primary: { backgroundColor: Palette.accent, borderRadius: Radius.pill, paddingVertical: 10, alignItems: 'center' },
  primaryOff: { opacity: 0.5 },
  primaryText: { color: Palette.accentText, fontSize: FontSize.control, fontWeight: Weight.semibold },
  pressed: { opacity: 0.75 },
});
