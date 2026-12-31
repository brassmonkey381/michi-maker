/**
 * "Fill page" sheet — auto-curate the current page around the selected card (the seed),
 * michi-method style. Lists the compose methods that make sense for this seed (see
 * `availableMethods`); picking one runs the page composer and fills the page's EMPTY pockets,
 * leaving everything already placed untouched. One store commit → one Undo.
 *
 * Forces the catalog load on open (like the CardPicker) — composition scans real metadata.
 *
 * A GUEST FILLS ONCE WITHOUT THE CATALOG (docs/GUEST-FILL-PLAN.md, owner 2026-10-30). The seed, the
 * page's cards and one method's candidates come from the data server as a few hundred rows
 * (data/guestFill), a stub catalogue is built from them (data/stubCatalog), and the same composer
 * runs. One fill per guest, the `fillPage` taste, shared with Complete page; then the wall asks for
 * the free account and says nothing about PRO.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { fetchCardDetail, LanguageToggle, loadColorIndex } from 'tcgscan-browse';

import { SignInPerk } from '@/components/auth/SignInPerk';
import { SimilarityModelPicker } from '@/components/SimilarityModelPicker';
import { UpgradePerk } from '@/components/monetization/UpgradePerk';
import { TriColorUpsell } from '@/components/binder/TriColorUpsell';
import { Preview } from '@/components/binder/CompletePageSheet';
import { LogoLoader } from '@/components/brand/LogoLoader';
import { ThemedText } from '@/components/themed-text';
import { DialogCard } from '@/components/ui/DialogCard';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { ChipToggles, Field, FiltersButton, OptionCards, Segmented, ToggleRow } from '@/components/ui/modal/ModalParts';
import { flag } from '@/lib/flags';
import { Breakpoints, FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { pillChip } from '@/constants/ui';
import { occupiedCells, type DemoPage } from '@/data/binderTypes';
import { fetchUserCards } from '@/data/collectionRepo';
import {
  COMPOSE_FRAMES,
  COMPOSE_TYPES,
  type ComposeFilter,
  type ComposeFrame,
  describeComposeFilter,
  filterActive,
} from '@/data/composeFilter';
import {
  COMPOSE_METHODS,
  methodCopy,
  availableMethods,
  composePage,
  loadPartnerData,
  type ComposeMethod,
  type ComposePlacement,
} from '@/data/pageComposer';
import { fetchFillCandidates, fetchPageCards } from '@/data/guestFill';
import { GUEST_FILL_METHODS } from '@/data/guestFillQuery';
import { catalogFromCards } from '@/data/stubCatalog';
import { guestTasteWall, type TasteFeature } from '@/data/tastes';
import { resolveCatalogCardWith } from '@/data/cardResolver';
import type { CatalogCard } from '@/lib/catalog';
import { track } from '@/lib/analytics';
import { useCatalog } from '@/hooks/use-catalog';
import { loadOtherGameSimilar, otherGameCatalogFor, otherGameColorUrl, otherGameVersion, subscribeOtherGame } from '@/lib/otherGame';
import { useTier } from '@/hooks/use-tier';
import { useBinders } from '@/store/binders';
import { useBrowseTheme } from '@/lib/browseTheme';
import { isSupabaseConfigured } from '@/lib/env';
import { hasSceneTags } from '@/lib/themeScores';
import { useLanguagePref } from '@/store/languagePref';

// Session-remembered preference: once a collector fills from their collection, keep doing so.
let fromCollectionPref = false;
// The "Only" row (composeFilter.ts) sticks the same way: a person building a windowed Fire binder
// sets it once and fills page after page.
let filterPref: ComposeFilter = { frame: 'all', types: [] };
/** MIC-086 ('dev'): the sheet on the one modal shell: method cards first, one Fill button. */
const MODAL_SHELL = flag('modal-shell');
/**
 * MIC-135 ('dev', owner 2026-12-31: Fill page "looks nothing like the preview I was expecting"): the
 * card's Fill page shows each method as a picture of the page filled, the same look as Complete this
 * page, still seeded from the tapped card. Language, card style and type sit behind one Filters
 * control, and the similarity model line is gone from it.
 */
const PREVIEWS = flag('fill-previews');
/** The 4 frames as a segmented control: shorter words than the chips, so they fit a phone. */
const FRAME_SHORT: Record<ComposeFrame, string> = { all: 'Any', full: 'Full art', illustration: 'Illustration', window: 'Windowed' };

export function AutoFillSheet({
  visible,
  seedCardId,
  page,
  onClose,
  onPlaced,
  onSimilarLocked,
  onTasted,
  returnTo,
  shell = MODAL_SHELL,
}: {
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
  visible: boolean;
  seedCardId: string | null;
  page: DemoPage;
  onClose: () => void;
  /** A free taste was just taken by a tap in here; the editor shows its toast. */
  onTasted?: (feature: TasteFeature) => void;
  /** For the guest gate's Sign in: where a web OAuth round trip comes back to (this binder, this sheet). */
  returnTo?: string;
  /** Deliver the composed placements (the parent owns the store write + toast). */
  onPlaced: (placements: ComposePlacement[], methodLabel: string) => void;
  /** VIP "Pages around this card": hand the seed up so the parent can open ComposeAllSheet. */
  onComposeAll?: (seed: CatalogCard, pool: ReadonlySet<string> | null) => void;
  /** Raised when a free/guest user taps the locked "≈ More like this" method. The editor owns a
   *  cap gate, so this is the same wall the browser and the card sheet show for Find similar —
   *  the method IS that search, and being refused two different ways would read as two rules. */
  onSimilarLocked?: () => void;
}) {
  const { catalog, guestGated } = useCatalog(visible);
  // THE GUEST PATH is the auth-based gate, not the tier: the tier reads 'guest' for a beat while a
  // signed-in account's entitlements load, and that beat must not run a member's fill on a slice.
  const guest = guestGated;
  const { isPaid, hasFindSimilar: tierFindSimilar, limits } = useTier();
  // Open by tier or by this visit's free taste (store.taste); a locked similarity method's first
  // press takes the taste and runs.
  const { taste } = useBinders();
  // THE SERVER METHODS, Same scene (theme) and More like this (similarity), are PRO for a member;
  // a free account spends a fillPage sample on each run, the same key and cap Complete page uses
  // (owner, 2026-10-30: "Complete and Fill page should be treated like the same thing"). Same scene
  // used to slip through: its `paid: 'theme'` matched no lock, so a free account ran it without
  // limit. A member with the tier runs both freely.
  const serverMethod = (paid: string | undefined) => paid === 'theme' || paid === 'similarity';
  const serverFills = tierFindSimilar || taste.offer('fillPage');
  // VIP's upgraded composer (tiers.ts multiPageCompose). Free/PRO see the sell instead.
  // EN/JP bound, shared with the browse surfaces (persisted, account-synced). Passed INTO the
  // composer's ranking RPCs (p_lang) + local scans, so a fill honours the chosen printing language.
  const [languages, setLanguages] = useLanguagePref();
  const browseTheme = useBrowseTheme();
  const [busy, setBusy] = useState<ComposeMethod | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The tri-color upsell (opened when a free user taps the locked paid method).
  const [upsell, setUpsell] = useState(false);
  // Trainer/partner tables come from the tcgscan-data server — load them alongside the catalog
  // so availableMethods sees them (load-once; instant after the first open).
  const [partnersReady, setPartnersReady] = useState(false);
  // "Fill from my collection": the user's inventory ids (tcgscan-fed user_cards). The toggle
  // only appears when the inventory has cards; the choice sticks for the session.
  const [ownedIds, setOwnedIds] = useState<Set<string> | null>(null);
  const [fromCollection, setFromCollection] = useState(fromCollectionPref);
  const toggleFromCollection = () =>
    setFromCollection((v) => {
      fromCollectionPref = !v;
      return !v;
    });
  const [filter, setFilterState] = useState<ComposeFilter>(filterPref);
  const setFilter = (next: ComposeFilter) =>
    setFilterState(() => {
      filterPref = next;
      return next;
    });
  const pickFrame = (frame: ComposeFrame) => setFilter({ ...filter, frame });
  const toggleType = (t: string) => {
    const types = filter.types ?? [];
    setFilter({ ...filter, types: types.includes(t) ? types.filter((x) => x !== t) : [...types, t] });
  };
  const narrowed = filterActive(filter);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    loadPartnerData().then(() => {
      if (active) setPartnersReady(true);
    });
    if (isSupabaseConfigured) {
      fetchUserCards()
        .then((rows) => {
          if (active) setOwnedIds(new Set(rows.map((r) => r.cardId)));
        })
        .catch(() => {
          if (active) setOwnedIds(new Set());
        });
    }
    return () => {
      active = false;
    };
  }, [visible]);

  // A guest's catalogue: the seed and the page's cards, by id, the moment the sheet opens. Keyed by
  // what was asked so a seed switched mid-flight never shows another card's methods.
  const guestKey = `${seedCardId ?? ''}|${page.slots.map((s) => s.cardId ?? '').join(',')}`;
  const [guestCards, setGuestCards] = useState<{ key: string; cards: CatalogCard[] } | null>(null);
  useEffect(() => {
    if (!visible || !guest || !seedCardId || guestCards?.key === guestKey) return;
    let live = true;
    fetchPageCards(page, [seedCardId])
      .then((cards) => { if (live) setGuestCards({ key: guestKey, cards }); })
      .catch(() => { if (live) setGuestCards({ key: guestKey, cards: [] }); });
    return () => { live = false; };
  }, [visible, guest, seedCardId, guestKey, guestCards?.key, page]);
  const guestCatalog = useMemo(
    () => (guest && guestCards?.key === guestKey ? catalogFromCards(guestCards.cards) : null),
    [guest, guestCards, guestKey],
  );
  // One fill for a guest, ever on this device: open this visit, or still on offer.
  const guestFillOpen = guest && (taste.active('fillPage') || taste.offer('fillPage'));

  const ready = guest ? !!guestCatalog && partnersReady : !!catalog && partnersReady;
  const seed = guest
    ? (guestCatalog && seedCardId ? guestCatalog.getCard(seedCardId) : undefined)
    : catalog && seedCardId ? resolveCatalogCardWith(catalog, seedCardId) : undefined;
  /**
   * COMPOSE AGAINST THE SEED'S OWN GAME. `useCatalog` is Pokémon's, and a One Piece seed composed
   * against it scanned 20,000 cards that share nothing with it — every method came back empty,
   * which read as "fill methods don't work for One Piece". The seed already resolves across games
   * (resolveCatalogCardWith), so the catalog under it follows the same rule.
   */
  useSyncExternalStore(subscribeOtherGame, otherGameVersion, otherGameVersion);
  const other = catalog && seedCardId && !catalog.getCard(seedCardId) ? otherGameCatalogFor(seedCardId) : null;
  const seedCatalog = guest ? guestCatalog : (other?.catalog ?? catalog);
  const seedGame = other?.game ?? 'pokemon';
  // Secondary games publish no art kinds and no energy types, so the Only row would filter to
  // nothing; it is withheld for them and the fill runs unfiltered.
  const filterApplies = seedGame === 'pokemon';
  // "More like this" for a secondary game reads a published neighbour graph, not an RPC — load it
  // when a seed from that game opens the sheet, so the method can be offered rather than withheld.
  useEffect(() => {
    if (visible && seedGame !== 'pokemon') {
      void loadOtherGameSimilar(seedGame);
      // The palette blob too: availableMethods offers the colour method only once THIS game's
      // index is in memory, and nothing else on this screen would ever load it.
      const colorUrl = otherGameColorUrl(seedGame);
      if (colorUrl) void loadColorIndex(colorUrl);
    }
  }, [visible, seedGame]);

  // Evolution family for the seed. The slim catalog ships evolutionLine: [] in bulk (it's lazy-loaded
  // via rpc/card_detail), which hid the "Evolution line" fill option and broke its composer. Fetch it
  // per seed (cached forever) and merge onto the seed so availableMethods offers the option and
  // composePage can find the family. Keyed by id so switching seeds never shows stale data.
  const [seedEvoById, setSeedEvoById] = useState<ReadonlyMap<string, string[]>>(new Map());
  useEffect(() => {
    if (!visible || !seedCardId || !seed || seed.evolutionLine.length > 0 || seedEvoById.has(seedCardId))
      return;
    let active = true;
    fetchCardDetail([seedCardId])
      .then((d) => {
        if (active) setSeedEvoById((m) => new Map(m).set(seedCardId, d[seedCardId]?.evolutionLine ?? []));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [visible, seedCardId, seed, seedEvoById]);
  const enrichedSeed = useMemo(() => {
    const evo = seedCardId ? seedEvoById.get(seedCardId) : undefined;
    return seed && evo && evo.length > 0 && seed.evolutionLine.length === 0
      ? { ...seed, evolutionLine: evo }
      : seed;
  }, [seed, seedCardId, seedEvoById]);

  // Is the SEED tagged, for "Same scene" (lib/themeScores). One question per seed instead of the
  // to be a tagged card; until the read settles, or when it is refused, the list simply lacks it.
  // whole corpus: the tags themselves stay on the server and only the yes/no comes back.
  // Keyed by the seed rather than reset on change: a synchronous setState in an effect body is
  // what the compiler rules refuse, and an answer that names the card it is about cannot be shown
  // against a different one.
  const [tagged, setTagged] = useState<{ id: string; yes: boolean } | null>(null);
  const seedId = enrichedSeed?.id;
  useEffect(() => {
    if (!visible || !seedId || tagged?.id === seedId) return;
    let live = true;
    hasSceneTags(seedId).then((yes) => { if (live) setTagged({ id: seedId, yes }); });
    return () => { live = false; };
  }, [visible, seedId, tagged?.id]);
  const taggedSeed = !!tagged && tagged.id === seedId && tagged.yes;
  const methods = (
    enrichedSeed && seedCatalog && ready ? availableMethods(enrichedSeed, seedCatalog, taggedSeed, seedGame) : []
  ).filter((m) => !guest || GUEST_FILL_METHODS.includes(m));
  const emptyCount = page.rows * page.cols - occupiedCells(page).size;

  const poolActive = fromCollection && !!ownedIds && ownedIds.size > 0;
  const run = async (method: ComposeMethod) => {
    if (!enrichedSeed || !seedCatalog || busy) return;
    // A guest's first fill takes the taste here, on the method tap, and the editor says so. If the
    // record refuses (another tab took it), the list is already the wall on the next render.
    // Spent by the run itself (a per-use taste, TASTE_KIND): a guest's one fill of any method, or a
    // free account's server method. None left means the list already shows the wall or the lock.
    const paid = COMPOSE_METHODS.find((m) => m.key === method)?.paid;
    if (guest || (serverMethod(paid) && !tierFindSimilar)) {
      if (!taste.use('fillPage', 'fill_sheet')) return;
      onTasted?.('fillPage');
    }
    setBusy(method);
    setError(null);
    try {
      // A guest's catalogue for THIS method: the page's cards plus what the server found for it.
      const runCatalog = guest
        ? catalogFromCards([...seedCatalog.listAll(), ...(await fetchFillCandidates(method, enrichedSeed, page, languages))])
        : seedCatalog;
      let placements = await composePage(
        method,
        enrichedSeed,
        // The seed's own game (see seedCatalog above) — a One Piece page is filled from One Piece.
        runCatalog,
        page,
        poolActive ? ownedIds : null,
        languages,
        seedGame,
        filterApplies && !guest ? filter : null,
      );
      track('autofill.run', { method, placed: placements.length, guest, taste: guest, source: guest ? 'server' : 'catalog' });
      // Pool fills consume owned copies — tag card pockets with collection provenance so the
      // (free/owned) inventory accounting and Reclaim see them.
      if (poolActive) {
        placements = placements.map((p) => (p.cardId ? { ...p, fromCollection: true } : p));
      }
      if (placements.length === 0) {
        setError(
          filterApplies && narrowed
            ? `Nothing ${describeComposeFilter(filter)} fits this method. Widen the Only row or try another.`
            : poolActive
              ? 'None of your collection fits this method. Try another, or fill from the whole catalog.'
              : 'Nothing suitable found for this method. Try another.',
        );
        return;
      }
      onPlaced(placements, methodCopy(method, seedGame).label);
      onClose();
    } finally {
      setBusy(null);
    }
  };

  // MIC-086 ('dev'): pick a method, then one "Fill N pockets". Same run(), same locks and sells.
  const [picked, setPicked] = useState<ComposeMethod | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const narrow = useWindowDimensions().width < Breakpoints.phone;

  // MIC-135: every open method's fill, run as soon as the sheet opens and drawn as it lands. A locked
  // method is not run (a tap on it opens its sell); a free account's server method runs while a
  // sample is left and spends it only on the tap that places it, as Complete this page does.
  const lockOf = (paid: string | undefined) => (guest ? false : serverMethod(paid) ? !serverFills : paid === 'triColor' ? !isPaid : false);
  const previewKey = [
    seedId ?? '', page.id, page.slots.map((s) => `${s.cardId ?? ''}@${s.row},${s.col}`).join('|'), languages.join(','),
    poolActive, JSON.stringify(filter), methods.join(','), serverFills, isPaid, guest, guestFillOpen,
  ].join('#');
  const [previews, setPreviews] = useState<{ key: string; byMethod: Map<ComposeMethod, { placements: ComposePlacement[]; failed?: boolean }> } | null>(null);
  useEffect(() => {
    if (!PREVIEWS || !visible || !enrichedSeed || !seedCatalog || !methods.length || emptyCount === 0 || (guest && !guestFillOpen)) return;
    let active = true;
    const byMethod = new Map<ComposeMethod, { placements: ComposePlacement[]; failed?: boolean }>();
    const land = (m: ComposeMethod, v: { placements: ComposePlacement[]; failed?: boolean }) => {
      if (!active) return;
      byMethod.set(m, v);
      setPreviews({ key: previewKey, byMethod: new Map(byMethod) });
    };
    for (const m of methods) {
      if (lockOf(COMPOSE_METHODS.find((x) => x.key === m)?.paid)) continue;
      (async () => {
        const runCatalog = guest
          ? catalogFromCards([...seedCatalog.listAll(), ...(await fetchFillCandidates(m, enrichedSeed, page, languages))])
          : seedCatalog;
        const placements = await composePage(m, enrichedSeed, runCatalog, page, poolActive ? ownedIds : null, languages, seedGame, filterApplies && !guest ? filter : null);
        return poolActive ? placements.map((p) => (p.cardId ? { ...p, fromCollection: true } : p)) : placements;
      })()
        .then((placements) => land(m, { placements }))
        .catch(() => land(m, { placements: [], failed: true }));
    }
    return () => {
      active = false;
    };
    // The key stands in for everything the fills read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, previewKey]);
  const shownPreviews = previews && previews.key === previewKey ? previews.byMethod : null;
  const placePreview = (method: ComposeMethod, placements: ComposePlacement[]) => {
    const paid = COMPOSE_METHODS.find((m) => m.key === method)?.paid;
    const tasted = guest || (serverMethod(paid) && !tierFindSimilar);
    if (tasted) {
      if (!taste.use('fillPage', 'fill_sheet')) return;
      onTasted?.('fillPage');
    }
    track('autofill.run', { method, placed: placements.length, guest, taste: tasted, source: guest || serverMethod(paid) ? 'server' : 'catalog', sheet: 'fill-previews' });
    onPlaced(placements, methodCopy(method, seedGame).label);
    onClose();
  };

  if (PREVIEWS) {
    const offered = COMPOSE_METHODS.filter((m) => methods.includes(m.key)).map((raw) => ({ ...raw, ...methodCopy(raw.key, seedGame), locked: lockOf(raw.paid) }));
    const refuse = (paid: string | undefined) => {
      if (serverMethod(paid) && onSimilarLocked) onSimilarLocked();
      else setUpsell(true);
    };
    const frameName = FRAME_SHORT[filter.frame ?? 'all'];
    const summary = [
      poolActive ? 'My collection' : null,
      languages.length === 2 ? 'EN + JP' : languages.join(' ').toUpperCase(),
      filterApplies && filter.frame && filter.frame !== 'all' ? frameName : null,
      filterApplies && filter.types?.length ? filter.types.join(', ') : null,
    ].filter(Boolean).join(' · ');
    const showGrid = !(guest && !guestFillOpen) && ready && !!seed && emptyCount > 0;
    return (
      <>
        <ModalShell
          visible={visible}
          onClose={onClose}
          title="Fill this page"
          subtitle={seed ? `Around ${seed.name}. Tap a fill; Undo takes the new cards out.` : 'Tap a fill; Undo takes the new cards out.'}
          width={640}
          testID="fill-previews"
          top={showGrid && !guest ? <FiltersButton summary={summary} onPress={() => setFiltersOpen(true)} /> : undefined}>
          {guest && !guestFillOpen ? (
            <SignInPerk surface="fill_wall" message={guestTasteWall('fillPage')} returnTo={returnTo} />
          ) : !ready ? (
            <View style={styles.center}>
              <LogoLoader label="Loading the card catalog…" />
            </View>
          ) : !seed ? (
            <Text style={pv.empty}>This pocket’s card isn’t in the catalog, so it can’t seed a page.</Text>
          ) : emptyCount === 0 ? (
            <Text style={pv.empty}>The page is full. Clear a pocket or two first.</Text>
          ) : (
            <View style={pv.grid}>
              {offered.map((m) => {
                const p = shownPreviews?.get(m.key);
                const pending = !p && !m.locked;
                const count = p?.placements.length ?? 0;
                const none = !!p && count === 0;
                const partial = !!p && count > 0 && count < emptyCount;
                const title = m.label.replace(/^≈\s*/, '');
                const desc = none
                  ? p?.failed ? 'Could not reach the server.' : filterApplies && narrowed ? `Nothing ${describeComposeFilter(filter)} fits. Widen the filters.` : 'Nothing found for this card.'
                  : m.description;
                return (
                  <Pressable
                    key={m.key}
                    disabled={pending || none}
                    onPress={() => (m.locked ? refuse(m.paid) : p ? placePreview(m.key, p.placements) : undefined)}
                    accessibilityRole="button"
                    accessibilityLabel={`${title}. ${desc}`}
                    testID={`fill-preview-${m.key}`}
                    style={({ pressed }) => [pv.card, narrow && pv.cardPhone, pressed && pv.pressed, none && pv.dimmed]}>
                    <Preview page={page} placements={p?.placements ?? []} pending={pending} />
                    <View style={pv.titleRow}>
                      <Text style={pv.title} numberOfLines={1}>{title}</Text>
                      {partial ? <Text style={pv.count}>{`${count} of ${emptyCount}`}</Text> : null}
                      {m.locked ? (
                        <View style={pv.proPill}>
                          <Text style={pv.pro}>PRO</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={pv.desc} numberOfLines={2}>{desc}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </ModalShell>
        <ModalShell
          visible={filtersOpen}
          title="Filters"
          subtitle="Every fill honours these."
          onClose={() => setFiltersOpen(false)}
          testID="fill-previews-filters"
          secondary={{ label: 'Reset', onPress: () => { setFilter({ frame: 'all', types: [] }); if (fromCollection) toggleFromCollection(); } }}
          primary={{ label: 'Done', onPress: () => setFiltersOpen(false) }}>
          {ownedIds && ownedIds.size > 0 ? (
            <ToggleRow label={`Only cards in my collection (${ownedIds.size})`} value={poolActive} onChange={toggleFromCollection} />
          ) : null}
          <Field label="Language">
            <LanguageToggle value={languages} onChange={setLanguages} theme={browseTheme} />
          </Field>
          {filterApplies ? (
            <Field label="Card style">
              <Segmented<ComposeFrame>
                value={filter.frame ?? 'all'}
                options={COMPOSE_FRAMES.map((f) => ({ value: f.key, label: FRAME_SHORT[f.key] }))}
                onChange={pickFrame}
                testID="fill-previews-frame"
              />
            </Field>
          ) : null}
          {filterApplies ? (
            <Field label="Energy type" hint={filter.types?.length ? undefined : 'None picked: any type.'}>
              <ChipToggles options={COMPOSE_TYPES} value={filter.types ?? []} onChange={(types) => setFilter({ ...filter, types })} testID="fill-previews-types" />
            </Field>
          ) : null}
        </ModalShell>
        <TriColorUpsell visible={upsell} onClose={() => setUpsell(false)} catalog={catalog} onBeforeUpgrade={onClose} />
      </>
    );
  }
  if (shell) {
    const offered = COMPOSE_METHODS.filter((m) => methods.includes(m.key)).map((raw) => {
      const m = { ...raw, ...methodCopy(raw.key, seedGame) };
      const locked = guest ? false : serverMethod(m.paid) ? !serverFills : m.paid === 'triColor' ? !isPaid : false;
      return { ...m, locked };
    });
    const chosen = offered.find((m) => m.key === picked) ?? offered.find((m) => !m.locked) ?? offered[0] ?? null;
    const refuse = (paid: string | undefined) => {
      if (serverMethod(paid) && onSimilarLocked) onSimilarLocked();
      else setUpsell(true);
    };
    const canRun = ready && !!seed && emptyCount > 0 && !!chosen && !(guest && !guestFillOpen);
    const summary = [poolActive ? 'My collection' : 'All cards', languages.length === 2 ? 'EN + JP' : languages.join(' ').toUpperCase(), filter.types?.length ? filter.types.join(', ') : 'any type'].join(' · ');
    return (
      <>
        <ModalShell
          visible={visible}
          onClose={onClose}
          title="Fill this page"
          subtitle={
            // A full page has nothing to count and nothing to undo (round 6, 07).
            seed
              ? emptyCount > 0
                ? `${emptyCount} empty ${emptyCount === 1 ? 'pocket' : 'pockets'} around ${seed.name}. Undo reverses it.`
                : `Around ${seed.name}.`
              : 'Curate the empty pockets around a card.'
          }
          testID="fill-v2"
          secondary={{ label: 'Cancel', onPress: onClose }}
          primary={
            canRun && chosen
              ? chosen.locked
                ? { label: 'Unlock this method', onPress: () => refuse(chosen.paid), testID: 'fill-v2-go' }
                : { label: `Fill ${emptyCount} ${emptyCount === 1 ? 'pocket' : 'pockets'}`, onPress: () => void run(chosen.key), busy: busy !== null, testID: 'fill-v2-go' }
              : undefined
          }>
          {guest && !guestFillOpen ? (
            <SignInPerk surface="fill_wall" message={guestTasteWall('fillPage')} returnTo={returnTo} />
          ) : !ready ? (
            <View style={styles.center}>
              <LogoLoader label="Loading the card catalog…" />
            </View>
          ) : !seed ? (
            <ThemedText type="small" themeColor="textSecondary">
              This pocket’s card isn’t in the catalog, so it can’t seed a page.
            </ThemedText>
          ) : emptyCount === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              The page is full. Clear a pocket or two first.
            </ThemedText>
          ) : (
            <>
              <Field label="How should Michi pick?">
                <OptionCards
                  value={chosen?.key ?? null}
                  options={offered.map((m) => ({ value: m.key, title: m.label, detail: m.description, badge: m.locked ? 'PRO' : undefined }))}
                  onChange={setPicked}
                  testID="fill-v2-method"
                />
              </Field>
              {filterApplies && !guest ? (
                <Field label="Card style">
                  <Segmented<ComposeFrame>
                    value={filter.frame ?? 'all'}
                    options={COMPOSE_FRAMES.map((f) => ({ value: f.key, label: FRAME_SHORT[f.key] }))}
                    onChange={pickFrame}
                    testID="fill-v2-frame"
                  />
                </Field>
              ) : null}
              {guest ? null : <FiltersButton summary={summary} onPress={() => setFiltersOpen(true)} />}
              {error ? <ThemedText type="small" style={styles.error}>{error}</ThemedText> : null}
            </>
          )}
        </ModalShell>
        <ModalShell
          visible={filtersOpen}
          title="Filters"
          subtitle="Every method honours these."
          onClose={() => setFiltersOpen(false)}
          testID="fill-v2-filters"
          secondary={{ label: 'Reset', onPress: () => { setFilter({ ...filter, types: [] }); if (fromCollection) toggleFromCollection(); } }}
          primary={{ label: 'Done', onPress: () => setFiltersOpen(false) }}>
          {ownedIds && ownedIds.size > 0 ? (
            <ToggleRow label={`Only cards in my collection (${ownedIds.size})`} value={poolActive} onChange={toggleFromCollection} />
          ) : null}
          <Field label="Language">
            <LanguageToggle value={languages} onChange={setLanguages} theme={browseTheme} />
          </Field>
          {filterApplies ? (
            <Field label="Energy type" hint={filter.types?.length ? undefined : 'None picked: any type.'}>
              <ChipToggles options={COMPOSE_TYPES} value={filter.types ?? []} onChange={(types) => setFilter({ ...filter, types })} testID="fill-v2-types" />
            </Field>
          ) : null}
          {/* Its own Field, drawn only when there is something to draw (the version line for
              everyone, the chips for an admin). */}
          <SimilarityModelPicker field />
        </ModalShell>
        <TriColorUpsell visible={upsell} onClose={() => setUpsell(false)} catalog={catalog} onBeforeUpgrade={onClose} />
      </>
    );
  }

  return (
    <>
    <DialogCard visible={visible} onClose={onClose} maxWidth={420} title="Fill page">
            {guest && !guestFillOpen ? (
              // The guest's one fill is spent: the free account, and nothing about PRO.
              <SignInPerk surface="fill_wall" message={guestTasteWall('fillPage')} returnTo={returnTo} />
            ) : !ready ? (
              <View style={styles.center}>
                <LogoLoader label="Loading the card catalog…" />
              </View>
            ) : !seed ? (
              <ThemedText type="small" themeColor="textSecondary">
                This pocket’s card isn’t in the catalog, so it can’t seed a page.
              </ThemedText>
            ) : (
              <>
                <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                  Curate this page around <ThemedText type="smallBold">{seed.name}</ThemedText>: fills the {emptyCount} empty pocket{emptyCount === 1 ? '' : 's'}, keeps what’s
                  already placed. Undo reverses the whole fill.
                </ThemedText>

                {/* A guest's fill has no pool, no language bound and no Only row: one tap, one page. */}
                {guest ? null : (
                <View style={styles.controls}>
                  {/* Restrict every method to cards the user owns (the tcgscan-fed inventory). */}
                  {ownedIds && ownedIds.size > 0 ? (
                    <Pressable
                      onPress={toggleFromCollection}
                      style={[pillChip.base, poolActive && pillChip.active]}>
                      <Text style={[pillChip.text, poolActive && pillChip.textActive]}>
                        {poolActive ? '✓ ' : ''}From my collection ({ownedIds.size})
                      </Text>
                    </Pressable>
                  ) : null}
                  {/* EN/JP printing language — multi-select, shared with browse. Fills honour it. */}
                  <View style={styles.langRow}>
                    <ThemedText type="small" themeColor="textSecondary">
                      Language
                    </ThemedText>
                    <LanguageToggle value={languages} onChange={setLanguages} theme={browseTheme} />
                  </View>
                </View>
                )}

                {/* THE ONLY ROW (owner, 2026-10-16): a frame and types that every method below
                    honours, so "evolution line, windowed only" or "same scene, Fire illustration
                    rares" is one tap on the method, not a second dialog. Sticks for the session. */}
                {filterApplies && !guest ? (
                  <View style={styles.only} testID="fill-only">
                    <View style={styles.onlyRow}>
                      <ThemedText type="small" themeColor="textSecondary" style={styles.onlyLabel}>
                        Only
                      </ThemedText>
                      {COMPOSE_FRAMES.map((f) => {
                        const on = (filter.frame ?? 'all') === f.key;
                        return (
                          <Pressable
                            key={f.key}
                            onPress={() => pickFrame(f.key)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: on }}
                            testID={`fill-frame-${f.key}`}
                            style={[pillChip.base, on && pillChip.active]}>
                            <Text style={[pillChip.text, on && pillChip.textActive]}>{f.label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <View style={styles.onlyRow}>
                      <ThemedText type="small" themeColor="textSecondary" style={styles.onlyLabel}>
                        Type
                      </ThemedText>
                      {COMPOSE_TYPES.map((t) => {
                        const on = (filter.types ?? []).includes(t);
                        return (
                          <Pressable
                            key={t}
                            onPress={() => toggleType(t)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: on }}
                            testID={`fill-type-${t.toLowerCase()}`}
                            style={[pillChip.base, styles.typeChip, on && pillChip.active]}>
                            <Text style={[pillChip.text, on && pillChip.textActive]}>{t}</Text>
                          </Pressable>
                        );
                      })}
                      {(filter.types?.length ?? 0) > 0 ? (
                        <Pressable onPress={() => setFilter({ ...filter, types: [] })} hitSlop={6} testID="fill-type-any">
                          <ThemedText type="small" style={styles.anyLink}>Any type</ThemedText>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                ) : null}

                {/* "Pages around this card" and its PRO note were here. Deprecated (owner,
                    2026-10-29: "no one will use that for now"); ComposeAllSheet stays in the
                    tree, unreached, until the day it is wanted back. */}
                {guest ? null : <SimilarityModelPicker compact />}

                {emptyCount === 0 ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    The page is full. Clear a pocket or two first.
                  </ThemedText>
                ) : (
                  COMPOSE_METHODS.filter((m) => methods.includes(m.key)).map((rawMethod) => {
                    // Pokémon nouns do not travel: a One Piece seed reads "Same character".
                    const m = { ...rawMethod, ...methodCopy(rawMethod.key, seedGame) };
                    // Each paid method against ITS OWN capability, not a shared isPaid: they
                    // line up today, and writing it this way is what stops a future split from
                    // silently locking the wrong one.
                    // A guest's one fill covers every method on their list, the ranked ones too,
                    // so no lock and no pill: a guest is never told what PRO is.
                    const locked = guest
                      ? false
                      : serverMethod(m.paid) ? !serverFills : m.paid === 'triColor' ? !isPaid : false;
                    // And each to its own sell. Tri-colour gets a live demo, which converts better
                    // than a price table; similarity gets the same wall it shows everywhere else,
                    // so a user refused in the browser meets one rule here rather than a second.
                    const refuse = () => {
                      if (serverMethod(m.paid) && onSimilarLocked) onSimilarLocked();
                      else setUpsell(true);
                    };
                    return (
                      <Pressable
                        key={m.key}
                        onPress={() => (locked ? refuse() : run(m.key))}
                        disabled={busy !== null}
                        style={({ pressed }) => [
                          styles.method,
                          locked && styles.methodLocked,
                          (pressed || busy === m.key) && styles.pressed,
                          busy !== null && busy !== m.key && styles.dimmed,
                        ]}>
                        <View style={styles.methodText}>
                          <View style={styles.methodTitleRow}>
                            <ThemedText type="smallBold">{m.label}</ThemedText>
                            {locked ? (
                              <View style={styles.proPill}>
                                <Text style={styles.proPillText}>PRO</Text>
                              </View>
                            ) : null}
                          </View>
                          <ThemedText type="small" themeColor="textSecondary">
                            {m.description}
                          </ThemedText>
                        </View>
                        {busy === m.key ? <ActivityIndicator /> : null}
                      </Pressable>
                    );
                  })
                )}

                {error ? (
                  <ThemedText type="small" style={styles.error}>
                    {error}
                  </ThemedText>
                ) : null}
              </>
            )}
    </DialogCard>
    <TriColorUpsell
      visible={upsell}
      onClose={() => setUpsell(false)}
      catalog={catalog}
      onBeforeUpgrade={onClose}
    />
    </>
  );
}

const styles = StyleSheet.create({
  sub: { lineHeight: 20 },
  allBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.panel,
    borderWidth: 1,
    borderColor: Palette.accent,
    backgroundColor: Palette.accentSoft,
  },
  allTitle: { color: Palette.link },
  allSub: { color: Palette.link },
  vipPill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: Radius.tag,
    backgroundColor: Palette.accent,
  },
  center: { paddingVertical: Spacing.four, alignItems: 'center', gap: Spacing.two },
  controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.three, rowGap: Spacing.two },
  only: { gap: Spacing.two },
  onlyRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.one },
  onlyLabel: { width: 36 },
  typeChip: { paddingHorizontal: 9, paddingVertical: 4 },
  anyLink: { color: Palette.link, marginLeft: Spacing.one },
  langRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  method: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.panel,
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
  },
  methodText: { flex: 1, gap: 2 },
  methodTitleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  methodLocked: { borderStyle: 'dashed' },
  proPill: {
    paddingVertical: 1,
    paddingHorizontal: Spacing.two,
    borderRadius: Radius.pill,
    backgroundColor: Palette.panel,
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
  },
  proPillText: { fontSize: FontSize.tag, color: Palette.ink2, fontWeight: '700', letterSpacing: 0.5 },
  pressed: { opacity: 0.7 },
  dimmed: { opacity: 0.4 },
  error: { color: Palette.danger, lineHeight: 20 },
});

/** MIC-135: the preview cards, matching Complete this page's shell. */
const pv = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three, paddingBottom: Spacing.two },
  card: {
    flexGrow: 1,
    flexBasis: 260,
    maxWidth: 300,
    minHeight: 44,
    padding: Spacing.two,
    borderRadius: Radius.panel,
    borderWidth: 1,
    borderColor: Palette.controlBorder,
    backgroundColor: Palette.panelAlt,
    gap: Spacing.one,
  },
  /** Below Breakpoints.phone: two columns. */
  cardPhone: { flexBasis: '46%', maxWidth: '50%' },
  pressed: { opacity: 0.85 },
  dimmed: { opacity: 0.55 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginTop: Spacing.one },
  title: { flexShrink: 1, fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink },
  count: { fontSize: FontSize.label, color: Palette.muted },
  proPill: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: Radius.tag, backgroundColor: Palette.accent },
  pro: { fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.accentText },
  desc: { fontSize: FontSize.label, lineHeight: 18, color: Palette.muted },
  empty: { fontSize: FontSize.body, lineHeight: 20, color: Palette.muted, paddingVertical: Spacing.three },
});
