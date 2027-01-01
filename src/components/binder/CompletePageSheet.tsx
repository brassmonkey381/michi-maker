/**
 * COMPLETE PAGE SHEET (owner, 2026-10-22): the page's empty pockets filled from what the page
 * already holds, one preview per fill (data/pageCompleter), the placed cards never moving. Tapping
 * a preview places exactly the new cards, one Undo. Arrange is a separate tap, by the owner's
 * decision ("arrange comes later").
 *
 * The similarity fill is Find Similar under another name, so it carries the same PRO wall the
 * browser shows; every other fill is free and runs on the device.
 *
 * A GUEST COMPLETES ONCE WITHOUT THE CATALOG (docs/GUEST-FILL-PLAN.md, owner 2026-10-30: "Fill is
 * the same as complete"). The page's cards come by id, each fill's candidates from the server
 * (data/guestFill), into a stub catalogue the unchanged completer reads. The tap that places a fill
 * takes the one `fillPage` taste the Fill sheet shares; after it, the free-account wall.
 */
import { TRIAL_CTA_TEXT } from '@/data/holiday';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { cardThumbUrl, findSimilarToMany, loadColorIndex } from 'tcgscan-browse';

import { SignInPerk } from '@/components/auth/SignInPerk';
import { CapGateOffer } from '@/components/monetization/CapGateOffer';
import { LogoLoader } from '@/components/brand/LogoLoader';
import { ThemedText } from '@/components/themed-text';
import { DialogCard } from '@/components/ui/DialogCard';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { flag } from '@/lib/flags';
import { Breakpoints, FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { occupiedCells, type DemoPage } from '@/data/binderTypes';
import { fetchCompleteCandidates, fetchPageCards, guestProviders } from '@/data/guestFill';
import { GUEST_COMPLETE_METHODS } from '@/data/guestFillQuery';
import type { ComposePlacement } from '@/data/pageComposer';
import { cardsOnPage, COMPLETE_METHODS, completeMethodsFor, completePage, emptyPockets, type CompleteMethod } from '@/data/pageCompleter';
import { catalogFromCards, type CardStore } from '@/data/stubCatalog';
import { guestTasteWall, type TasteFeature } from '@/data/tastes';
import type { CatalogCard } from '@/lib/catalog';
import { useCatalog } from '@/hooks/use-catalog';
import { useTier } from '@/hooks/use-tier';
import { useBinders } from '@/store/binders';
import { track } from '@/lib/analytics';
import { themeFill } from '@/lib/themeFill';
import { useLanguagePref } from '@/store/languagePref';

/** MIC-086 ('dev'): the previews on the one modal shell; tapping a preview still places it. */
const MODAL_SHELL = flag('modal-shell');

type FillPreview = { method: CompleteMethod; placements: ComposePlacement[] | null; failed?: boolean };

export function CompletePageSheet({
  visible,
  page: realPage,
  onClose,
  onPlaced,
  onSimilarLocked,
  onTasted,
  hand,
  handHas,
  shell = MODAL_SHELL,
}: {
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
  /** MIC-017 hand: deal this many cards to the hand instead of filling the empty pockets. */
  hand?: number;
  /** Cards already in the hand: left out, so each fill's count is what actually lands. */
  handHas?: ReadonlySet<string>;
  visible: boolean;
  page: DemoPage;
  onClose: () => void;
  /** The new cards for the empty pockets; the screen owns the store write and the toast. */
  onPlaced: (placements: ComposePlacement[], methodLabel: string) => void;
  /** A free or guest user tapped the similarity fill: the same wall Find Similar shows. */
  onSimilarLocked?: () => void;
  /** A free taste was just taken by a tap in here; the editor shows its toast. */
  onTasted?: (feature: TasteFeature) => void;
}) {
  // Round 6 (shell only): two previews a row on a phone instead of one tall column.
  const narrow = useWindowDimensions().width < Breakpoints.phone;
  // THE HAND'S FILL: the same fills, gates and samples, asked for `hand` cards. The page gets
  // extra empty rows so the completer has that many pockets to fill; nothing is placed on it.
  const page = useMemo(
    () => (hand ? { ...realPage, rows: realPage.rows + Math.ceil(hand / Math.max(1, realPage.cols)) } : realPage),
    [realPage, hand],
  );
  const { catalog, guestGated } = useCatalog(visible);
  // The auth-based gate, not the tier, which reads 'guest' for a beat while a member's entitlements load.
  const guest = guestGated;
  const { hasFindSimilar: tierFindSimilar } = useTier();
  const { taste } = useBinders();
  // THE SERVER FILLS, Same theme and Like the whole page, are PRO for a member; a free account
  // spends a fillPage sample on each pick (owner, 2026-10-30: "3 free uses max too for theme
  // complete and similar complete"). Previews run while a sample is left; none left locks both.
  // THE HAND'S SUGGEST (owner, 2026-11-11): only the three fills the one-tap Deal buttons cannot
  // do (theme, similarity, palette), each a sample for a free account like the server fills.
  const SERVER: readonly CompleteMethod[] = hand ? HAND_SUGGEST : ['theme', 'similar'];
  const serverFills = tierFindSimilar || taste.offer('fillPage');
  const [languages] = useLanguagePref();
  const pageKey = `${page.id}:${hand ?? 0}:${page.slots.map((s) => `${s.id}@${s.row},${s.col}`).join('|')}`;
  // A guest's catalogue: the page's cards by id, then each fill's candidates as they are fetched.
  const [guestStore, setGuestStore] = useState<{ key: string; store: CardStore } | null>(null);
  useEffect(() => {
    if (!visible || !guest || guestStore?.key === pageKey) return;
    let live = true;
    fetchPageCards(page)
      .then((cards) => { if (live) setGuestStore({ key: pageKey, store: catalogFromCards(cards) }); })
      .catch(() => { if (live) setGuestStore({ key: pageKey, store: catalogFromCards([]) }); });
    return () => { live = false; };
  }, [visible, guest, pageKey, guestStore?.key, page]);
  const cat = guest ? (guestStore?.key === pageKey ? guestStore.store : null) : catalog;
  // One fill for a guest, ever on this device: open this visit, or still on offer.
  const guestFillOpen = guest && (taste.active('fillPage') || taste.offer('fillPage'));
  const methods = useMemo(
    () =>
      cat
        ? completeMethodsFor(page, cat).filter((m) => (!guest || GUEST_COMPLETE_METHODS.includes(m)) && (!hand || HAND_SUGGEST.includes(m)))
        : [],
    [cat, page, guest, hand],
  );
  const empties = useMemo(() => emptyPockets(page).length, [page]);
  // A fill with no entry yet is pending; entries land one by one as the fills answer.
  const [previews, setPreviews] = useState<{ key: string; byMethod: Map<CompleteMethod, FillPreview> } | null>(null);

  // Every fill runs as soon as the sheet opens, independently, and lands as it arrives.
  // ONCE PER OPEN (MIC-126 verify QA 2027-01-01): keyed on the values, not on `methods` and
  // `languages` as arrays, whose identity changed a beat after opening with nothing in them
  // changed, so every fill (theme_fill included) was asked twice and complete_open sent twice.
  const runKey = `${pageKey}|${methods.join(',')}|${serverFills}|${languages.join(',')}|${guest}|${guestFillOpen}`;
  useEffect(() => {
    if (!visible || !cat || !methods.length || (guest && !guestFillOpen)) return;
    let active = true;
    track('complete_open', { pockets: page.slots.length, empties, methods: methods.length, guest });
    const byMethod = new Map<CompleteMethod, FillPreview>();
    // A guest's store learns the ranked fills' cards from their answers (guestProviders) and the
    // scanned fills' candidates from one filter each, before the completer looks anything up.
    const learn = (cards: readonly CatalogCard[]) => (cat as CardStore).add?.(cards);
    const onPage = guest ? cardsOnPage(page, cat) : [];
    for (const m of methods) {
      // THE HAND SHOWS WHAT A LOCKED FILL WOULD DEAL (owner, 2026-11-11, option C): blurred, under
      // PRO. Finding them spends nothing (theme_fill and the similarity and palette fills are not
      // metered); only dealing them does.
      if (SERVER.includes(m) && !serverFills && !guest && !hand) continue;
      const base = {
        similar: (ids: string[], limit: number) => findSimilarToMany(ids, limit, { languages }),
        theme: (ids: string[], limit: number, fullArt: boolean | undefined) => themeFill(ids, limit, { fullArt }),
      };
      const providers = guest ? guestProviders(base, learn) : base;
      const run = m === 'palette'
        ? loadColorIndex().then((index) => completePage(m, page, cat, { ...providers, palette: index ?? undefined }))
        : guest
          ? fetchCompleteCandidates(m, onPage, languages).then((cards) => { learn(cards); return completePage(m, page, cat, providers); })
          : completePage(m, page, cat, providers);
      run
        .then((placements) => {
          if (!active) return;
          // The hand: never more than the room left, never a card it already holds (owner,
          // 2026-11-10: the sheet showed ~33 for some fills while 24 landed).
          const dealt = hand ? placements.filter((p) => !p.cardId || !handHas?.has(p.cardId)).slice(0, hand) : placements;
          byMethod.set(m, { method: m, placements: dealt });
          setPreviews({ key: pageKey, byMethod: new Map(byMethod) });
        })
        .catch(() => {
          if (!active) return;
          byMethod.set(m, { method: m, placements: [], failed: true });
          setPreviews({ key: pageKey, byMethod: new Map(byMethod) });
        });
    }
    return () => {
      active = false;
    };
    // The page key stands in for the page object: a page edited while the sheet was closed is read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, cat, runKey]);
  const shown = previews && previews.key === pageKey ? previews.byMethod : null;
  // A fill whose server did not answer (theme_fill failed three times: lib/themeFill) is left out rather
  // than shown empty or with an error (Triage QA 2027-01-01, MIC-126). Only theme: the other fills
  // keep their "Could not reach the server." line.
  const offered = COMPLETE_METHODS.filter((m) => methods.includes(m.key) && !(m.key === 'theme' && shown?.get('theme')?.failed));

  const pick = (m: CompleteMethod, placements: ComposePlacement[]) => {
    // The tap that places a fill spends the sample (a per-use taste): a guest's one fill, or a
    // free account's server fill. The editor shows the toast on the placement.
    const tasted = guest || (SERVER.includes(m) && !tierFindSimilar);
    if (tasted) {
      if (!taste.use('fillPage', 'complete_sheet')) return;
      onTasted?.('fillPage');
    }
    const label = COMPLETE_METHODS.find((x) => x.key === m)!.label;
    track('complete_pick', { method: m, placed: placements.length, empties, guest });
    // THE SAME ROW THE FILL SHEET SENDS (analytics-studio, 2026-10-30: the seeded flow's Complete
    // left the Reddit lane's "composed" read blind). source: a guest and the ranked fills run on
    // the server, the scanned fills on the catalogue. sheet tells the two apart.
    track('autofill.run', { method: m, placed: placements.length, guest, taste: tasted, source: guest || SERVER.includes(m) ? 'server' : 'catalog', sheet: 'complete' });
    onPlaced(placements, label);
    onClose();
  };

  if (shell) {
    // Same states in the same order: the guest's spent fill, loading, nothing to read, the previews.
    const softGate = !!hand && !guest && COMPLETE_METHODS.some((m) => methods.includes(m.key) && SERVER.includes(m.key) && !serverFills);
    return (
      <ModalShell
        visible={visible}
        title={hand ? 'Deal cards to your hand' : 'Complete this page'}
        subtitle={hand ? `Tap a fill to deal up to ${hand} cards.` : 'Tap a fill. Undo takes the new cards out.'}
        onClose={onClose}
        width={640}
        testID="complete-page-v2">
        {guest && !guestFillOpen ? (
          <SignInPerk surface="complete_wall" message={guestTasteWall('fillPage')} />
        ) : !cat ? (
          <View style={styles.loading}>
            <LogoLoader />
          </View>
        ) : !methods.length ? (
          <Text style={v2.empty}>{empties ? 'Place a card first; the page needs something to read.' : 'The page is full. Clear a pocket or two first.'}</Text>
        ) : (
          <View style={styles.grid}>
            {offered.map((m) => {
              const p = shown?.get(m.key);
              // A guest's one fill covers the server fills too: no lock, no pill, no PRO.
              const locked = SERVER.includes(m.key) && !serverFills && !guest;
              const ready = !!p?.placements;
              const count = p?.placements?.length ?? 0;
              const none = ready && count === 0 && !locked;
              const partial = !hand && ready && count > 0 && count < empties;
              // Round 6: no decorative "≈ " before a fill's name on the shell (the data keeps it for the old sheet).
              const title = m.label.replace(/^≈\s*/, '');
              const desc = locked
                ? m.key === 'palette' ? m.description : m.key === 'theme' ? 'The scene these cards share, for the whole page.' : 'Find Similar, for the whole page at once.'
                : none ? (p?.failed ? 'Could not reach the server.' : m.key === 'theme' ? 'No scene two of these cards share.' : 'Nothing found for this page.') : m.description;
              return (
                <Pressable
                  key={m.key}
                  disabled={(!ready && !locked) || (locked && !!hand)}
                  onPress={() => (locked ? onSimilarLocked?.() : none ? undefined : pick(m.key, p!.placements!))}
                  accessibilityRole="button"
                  accessibilityLabel={`${title}. ${desc}`}
                  testID={`complete-${m.key}`}
                  style={({ pressed }) => [styles.card, v2.card, narrow && v2.cardPhone, pressed && styles.pressed, none && styles.dimmed]}>
                  {hand ? <HandPreview placements={p?.placements ?? []} pending={!ready} veiled={locked} v2 /> : <Preview page={page} placements={p?.placements ?? []} pending={!ready && !locked} />}
                  <View style={styles.titleRow}>
                    <Text style={v2.title} numberOfLines={1}>
                      {title}
                    </Text>
                    {partial ? <Text style={v2.count}>{`${count} of ${empties}`}</Text> : null}
                    {locked && !hand ? (
                      <View style={styles.proPill}>
                        <Text style={v2.pro}>PRO</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={v2.desc} numberOfLines={2}>
                    {desc}
                  </Text>
                </Pressable>
              );
            })}
            {softGate ? (
              // Option C's soft card (owner, 2026-11-11): the trial CTA, reused.
              <View style={[styles.card, styles.softCard]} testID="suggest-gate">
                <Text style={v2.title}>Keep the ideas coming</Text>
                <CapGateOffer
                  message="Theme, look-alike and palette ideas are part of PRO. Deal by type, artist and lines stays free."
                  trialMessage={`${TRIAL_CTA_TEXT} and deal these ideas any time. Deal by type, artist and lines stays free.`}
                  surface="suggest_gate"
                  onBeforePress={onClose}
                />
              </View>
            ) : null}
          </View>
        )}
      </ModalShell>
    );
  }

  return (
    <DialogCard visible={visible} title={hand ? 'Deal cards to your hand' : 'Complete this page'} onClose={onClose} maxWidth={640} scroll={false}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.lede}>
        {hand
          ? `Pick a fill to deal up to ${hand} cards to your hand.`
          : 'Tap a fill; Undo takes the new cards out.'}
      </ThemedText>
      {guest && !guestFillOpen ? (
        // The guest's one fill is spent: the free account, and nothing about PRO.
        <SignInPerk surface="complete_wall" message={guestTasteWall('fillPage')} />
      ) : !cat ? (
        <View style={styles.loading}>
          <LogoLoader />
        </View>
      ) : !methods.length ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
          {empties ? 'Place at least one card first; the page needs something to read.' : 'The page is full. Clear a pocket or two first.'}
        </ThemedText>
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.grid}>
          {offered.map((m) => {
            const p = shown?.get(m.key);
            // A guest's one fill covers the server fills too: no lock, no pill, no PRO.
            const locked = SERVER.includes(m.key) && !serverFills && !guest;
            const ready = !!p?.placements;
            const none = ready && p!.placements!.length === 0 && !locked;
            return (
              <Pressable
                key={m.key}
                disabled={(!ready && !locked) || (locked && !!hand)}
                onPress={() => (locked ? onSimilarLocked?.() : none ? undefined : pick(m.key, p!.placements!))}
                accessibilityRole="button"
                accessibilityLabel={`${m.label}. ${m.description}`}
                style={({ pressed }) => [styles.card, pressed && styles.pressed, none && styles.dimmed]}>
                {hand ? (
                  <HandPreview placements={p?.placements ?? []} pending={!ready} veiled={locked} />
                ) : (
                  <Preview page={page} placements={p?.placements ?? []} pending={!ready && !locked} />
                )}
                <View style={styles.titleRow}>
                  <ThemedText type="smallBold" numberOfLines={1} style={styles.cardTitle}>
                    {m.label}
                  </ThemedText>
                  {locked && !hand ? (
                    <View style={styles.proPill}>
                      <Text style={styles.proPillText}>PRO</Text>
                    </View>
                  ) : null}
                </View>
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={2} style={styles.cardDesc}>
                  {locked ? (m.key === 'palette' ? m.description : m.key === 'theme' ? 'The scene these cards share, for the whole page.' : 'Find Similar, for the whole page at once.') : none ? (p?.failed ? 'Could not reach the server.' : m.key === 'theme' ? 'No scene two of these cards share, or the server does not have theme fill yet.' : 'Nothing found for this page.') : m.description}
                </ThemedText>
                {!hand && ready && p!.placements!.length > 0 && p!.placements!.length < empties ? (
                  <ThemedText type="small" themeColor="textSecondary" style={styles.cardDesc}>
                    Fills {p!.placements!.length} of {empties} pockets.
                  </ThemedText>
                ) : null}
              </Pressable>
            );
          })}
          {hand && !guest && COMPLETE_METHODS.some((m) => methods.includes(m.key) && SERVER.includes(m.key) && !serverFills) ? (
            // OPTION C'S SOFT CARD (owner, 2026-11-11): the existing trial CTA ("Try PRO for FREE"
            // for an account that can still have the free days, else the upgrade note), reused.
            <View style={[styles.card, styles.softCard]} testID="suggest-gate">
              <ThemedText type="smallBold">Keep the ideas coming</ThemedText>
              <CapGateOffer
                message="Theme, look-alike and palette ideas are part of PRO. Deal by type, artist and lines stays free."
                trialMessage={`${TRIAL_CTA_TEXT} and deal these ideas any time. Deal by type, artist and lines stays free.`}
                surface="suggest_gate"
                onBeforePress={onClose}
              />
            </View>
          ) : null}
        </ScrollView>
      )}
    </DialogCard>
  );
}

const v2 = StyleSheet.create({
  empty: { fontSize: FontSize.body, lineHeight: 20, color: Palette.muted, paddingVertical: Spacing.three },
  card: { minHeight: 44, flexBasis: 260 },
  /** Below Breakpoints.phone: two columns. */
  cardPhone: { flexBasis: '46%', maxWidth: '50%' },
  title: { flexShrink: 1, fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink },
  count: { fontSize: FontSize.label, color: Palette.muted },
  pro: { fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.accentText },
  desc: { fontSize: FontSize.label, lineHeight: 18, color: Palette.muted },
});

/** The hand's Suggest: theme, similarity and palette only (the Deal buttons do type, artist, lines). */
const HAND_SUGGEST: readonly CompleteMethod[] = ['theme', 'similar', 'palette'];

/**
 * THE HAND'S PREVIEW (owner, 2026-11-11: Suggest "should not show the original cards from the
 * card page"): only the cards this fill would deal, up to twelve.
 */
function HandPreview({ placements, pending, veiled, v2: big }: { placements: readonly ComposePlacement[]; pending: boolean; veiled?: boolean; v2?: boolean }) {
  const ids = placements.map((p) => p.cardId).filter((id): id is string => !!id).slice(0, 12);
  const cells = pending ? Array.from({ length: 6 }, () => '') : ids;
  return (
    <View style={styles.handLeaf} testID="hand-suggest-preview">
      {cells.map((id, i) => (
        <View key={id || `p${i}`} style={styles.handCell}>
          {id ? (
            // Locked (option C): the cards it found, faded and blurred under the PRO pill.
            <Image source={{ uri: cardThumbUrl(id, 245) }} style={[styles.cellImg, veiled && styles.cellVeiled]} contentFit="cover" transition={0} blurRadius={veiled ? 3 : 0} />
          ) : (
            <View style={[styles.cellOpen, styles.cellPending]} />
          )}
        </View>
      ))}
      {pending && !veiled ? <PendingVeil /> : null}
      {veiled ? (
        <View style={styles.veilPill} pointerEvents="none" testID="suggest-pro-pill">
          <Text style={big ? v2.pro : styles.proPillText}>PRO</Text>
        </View>
      ) : null}
    </View>
  );
}

/** The page as a tiny grid: what is there in place, the new cards ringed, pending pockets hatched.
 *  Exported for Fill page's previews (MIC-135), so both sheets draw a fill the same way. */
export function Preview({ page, placements, pending }: { page: DemoPage; placements: readonly ComposePlacement[]; pending: boolean }) {
  const have = new Map<string, string>();
  for (const s of page.slots) if (s.cardId) have.set(`${s.row},${s.col}`, s.cardId);
  const taken = occupiedCells(page);
  const fresh = new Map(placements.map((p) => [`${p.row},${p.col}`, p.cardId ?? '']));
  return (
    <View style={[styles.leaf, { aspectRatio: (page.cols * 2.5) / (page.rows * 3.5) }]}>
      {Array.from({ length: page.rows * page.cols }, (_, i) => {
        const k = `${Math.floor(i / page.cols)},${i % page.cols}`;
        const id = have.get(k) ?? fresh.get(k);
        return (
          <View key={k} style={[styles.cell, { width: `${100 / page.cols}%` }]}>
            {id ? (
              <Image source={{ uri: cardThumbUrl(id, 245) }} style={[styles.cellImg, fresh.has(k) && styles.cellFresh]} contentFit="cover" transition={0} />
            ) : taken.has(k) ? (
              <View style={styles.cellArt} />
            ) : (
              <View style={[styles.cellOpen, pending && styles.cellPending]} />
            )}
          </View>
        );
      })}
      {pending ? <PendingVeil /> : null}
    </View>
  );
}

/** A fill still being found: a spinner and a word over the hatched pockets, so a slow answer never reads as an empty fill. */
function PendingVeil() {
  return (
    <View style={styles.pendingVeil} pointerEvents="none" testID="complete-loading" accessibilityLabel="Finding cards">
      <ActivityIndicator size="small" color={Palette.muted} />
      <Text style={styles.pendingText}>Finding cards</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  lede: { marginBottom: Spacing.three, lineHeight: 18 },
  empty: { paddingVertical: Spacing.four },
  loading: { paddingVertical: Spacing.five, alignItems: 'center' },
  scroll: { maxHeight: 520 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three, paddingBottom: Spacing.two },
  card: {
    flexGrow: 1,
    flexBasis: 270,
    maxWidth: 300,
    padding: Spacing.two,
    borderRadius: Radius.panel,
    borderWidth: 1,
    borderColor: Palette.controlBorder,
    backgroundColor: Palette.panelAlt,
    gap: Spacing.one,
  },
  pressed: { opacity: 0.85 },
  dimmed: { opacity: 0.55 },
  leaf: { flexDirection: 'row', flexWrap: 'wrap', borderRadius: Radius.sm, overflow: 'hidden', backgroundColor: Palette.hairline },
  cell: { aspectRatio: 2.5 / 3.5, padding: 1 },
  handLeaf: { flexDirection: 'row', flexWrap: 'wrap', minHeight: 60, borderRadius: Radius.sm, overflow: 'hidden', backgroundColor: Palette.hairline, padding: 1 },
  handCell: { width: `${100 / 6}%`, aspectRatio: 2.5 / 3.5, padding: 1 },
  cellVeiled: { opacity: 0.55 },
  veilPill: { position: 'absolute', top: 6, right: 6, paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.tag, backgroundColor: Palette.accent },
  // The whole row, so the offer's sentence and button sit side by side instead of a narrow column.
  softCard: { flexBasis: '100%', maxWidth: '100%', justifyContent: 'center', gap: Spacing.two, borderStyle: 'dashed', backgroundColor: Palette.panel },
  cellImg: { width: '100%', height: '100%', borderRadius: 2 },
  cellFresh: { borderWidth: 2, borderColor: Palette.accent },
  cellArt: { width: '100%', height: '100%', borderRadius: 2, backgroundColor: Palette.accentSoft, opacity: 0.8 },
  cellOpen: { width: '100%', height: '100%', borderRadius: 2, borderWidth: 1, borderStyle: 'dashed', borderColor: Palette.controlBorder },
  cellPending: { backgroundColor: Palette.panel },
  pendingVeil: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: Spacing.one },
  pendingText: { fontSize: FontSize.label, color: Palette.muted },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginTop: Spacing.one },
  cardTitle: { flexShrink: 1 },
  cardDesc: { lineHeight: 15 },
  proPill: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: Radius.tag, backgroundColor: Palette.accent },
  proPillText: { fontSize: FontSize.tag, fontWeight: Weight.bold, color: Palette.accentText },
});
