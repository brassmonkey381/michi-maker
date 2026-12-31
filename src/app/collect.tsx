/**
 * COLLECTOR BINDERS (owner, 2026-10-26): ask for a set or a binder type and get it built. A
 * complete set, a master set, every card of one Pokémon, an evolution line, or the living Pokédex,
 * 1 to 1025. EVERY OTHER PUBLISHED GAME too (owner, 2026-10-27): One Piece, Lorcana and the rest
 * build a complete set from their own catalogue (lib/otherGame), the Pokémon-only shapes aside. Two ways out: print the placeholders free (no art, no customising), or make it a
 * digital binder in the account, laid into the michi layouts at random (one per page) if wanted,
 * which then prints like any other binder. Controls (owner, 2026-10-26): EN / JP / both, secret
 * rares, where the reverse holos sit, cameo cards from the data server's cameo tags, a sort and
 * filters for every shape. PAGES is one choice of three (owner, 2026-10-27, "do we need 2
 * toggles?"): Plain (nine a page, in the sort), Michi layouts (art panels on every page, the cards
 * in the sort around them) or Curated (the Story Binder page planner over the result, pass after
 * pass, one idea a page, then the rest in michi layouts). The sort always decides the sequence;
 * curating only decides which cards share a page. Every in-order page is titled by the span it
 * covers (data/collectorCurate.ts). Art panels can be filled from stock art on the way out, and
 * an ART WINDOW choice shows every page in the art view, whose mats print from the binder's Print
 * sheet (the free print here stays placeholders only).
 *
 * The rules are in data/collectorBinders.ts (pure, tested); this page is the asking and the
 * handing over. Research behind the shapes: the 2026-10-26 binder-types sweep (master sets, the
 * living dex and species binders lead every list).
 */
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { type CatalogCard, type CatalogSet, findSimilarToMany, getBrowseLanguages, loadColorIndex, parseQuery, searchCards } from 'tcgscan-browse';

import { Seg } from '@/components/binder/inspector/controls';
import { DialogCard } from '@/components/ui/DialogCard';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { ChipToggles, Field, InlineButton, Segmented, ToggleRow } from '@/components/ui/modal/ModalParts';
import { DropdownSelect } from '@/components/ui/DropdownSelect';
import { PageShell } from '@/components/layout/PageShell';
import { ExternalLink } from '@/components/external-link';
import { ThemedText } from '@/components/themed-text';
import { BottomTabInset, Breakpoints, FontSize, MaxContentWidthDoc, MaxContentWidthWide, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { type DemoBinder, type DemoPage, type DemoSlot, uuidv4 } from '@/data/binderTypes';
import {
  atLevel, COLLECT_LEVELS, COLLECT_WHAT, type CollectLevel, isPatternPrint, kindOf, levelApplies, levelCounts, seriesSet, whatOf,
  COLLECTOR_KINDS, type CollectorFilters, type CollectorKind, type CollectorLanguage, type CollectorPocket, type CollectorResult,
  type CollectorSort, type CollectorSortKey, completeSet, DEFAULT_DIR, evolutionFamilies, evolutionLineSet, type FacetKey, groupPageSlices, joinGroups, subjectGroups, subjectsTitle, FACETS, facetOptions, filterPockets, matchSets,
  characterIndex, characterSet, facetsFor, hasMichiLayouts, heroOnlyLabel, inLanguage, isPokemonCard, kindsFor, livingCatalogue, livingDex, masterSet, michiPages, naturalSortKey, NO_FILTERS, pagesNeeded, searchCharacters, searchSpecies, sortChangesOrder, sortKeysFor, sortPockets, speciesCounts, speciesSet, withCameos,
} from '@/data/collectorBinders';
import { cameoQuery, MAX_SUBJECTS, parseCollectPrefill, pokemonSlug } from '@/data/collectPrefill';
import { appOrigin } from '@/lib/appUrl';
import { canEditArtView } from '@/data/betaFeatures';
import { REAL_PAGE_SIZES } from '@/data/binderPhysics';
import { collectorPool, curateMaxPages, leftoverPockets, type TailOrder, titleTailPages } from '@/data/collectorCurate';
import { saveFillSheetFiles, fileStem } from '@/data/fillSheetSave';
import { pageSubject } from '@/data/pageArtSubject';
import { moodQuery, pageMood } from '@/data/pageMood';
import { buildFillSheetPdfs } from '@/data/placeholderPdf';
import { planPages, type PagesProviders } from '@/data/storyPages';
import { LIMITS_ENFORCED } from '@/data/tiers';
import { useCatalog } from '@/hooks/use-catalog';
import { PICKER_GAMES, gameLabel, type GameId } from '@/lib/games';
import { loadOtherGameCatalog, otherGameCatalog, otherGameVersion, subscribeOtherGame } from '@/lib/otherGame';
import { useOwnedCards } from '@/hooks/use-owned-cards';
import { useTier } from '@/hooks/use-tier';
import { track } from '@/lib/analytics';
import { cardThumbUrl, useImageManifest } from '@/lib/catalogConfig';
import { depthOfCards } from '@/lib/depth';
import { getPriceSummary, type PriceSummary } from '@/lib/prices';
import { similarityAmong } from '@/lib/similarity';
import { FAN_ART_SOURCES, fetchFanArtForPanel, type FanArtSource } from '@/lib/fanArt';
import { fetchStockArtForPanel } from '@/lib/stockArt';
import { useAuth } from '@/store/auth';
import { useBinders } from '@/store/binders';
import { SetBuildView } from '@/components/collect/SetBuildView';
import { artWindowMat, KindTiles, SetPreviewPanel, StepHead } from '@/components/collect/SetBindersPreview';
import { flag } from '@/lib/flags';

/** MIC-017 piece 12 ('dev'): the checklist build view for a set. */
const SET_BUILD = flag('setbinders-build');
/** MIC-086 ('dev'): the Filters sheet on the one modal shell; Clear all and Show N cards pinned in its footer. */
const MODAL_SHELL = flag('modal-shell');
/** MIC-086: facet chips shown before "Show all (N)" (the picked ones always show). */
const FACET_PEEK = 12;
/** MIC-045 M4 ('dev'): the builder as numbered steps beside a live checklist preview. */
const SET_PREVIEW = flag('setbinders-preview');

const kindOptionsFor = (game: string) => kindsFor(game).map((k) => ({ id: k.id, label: k.label, blurb: k.blurb }));
/**
 * EVERY GAME THE PICKER OFFERS (owner, 2026-10-27: "add a drop down select for the other games
 * for collect"). Another game's catalogue is the same Catalog shape as Pokémon's (lib/otherGame),
 * so a complete set builds the same way; the Pokémon-only shapes (master set's reverse holos,
 * species, lines, the dex), the Japanese print runs and the curated pass stay with Pokémon.
 */
const GAME_OPTIONS = PICKER_GAMES.map((g) => ({ id: g, label: gameLabel(g) }));
const DEX_PICKS = [
  { id: 'newest', label: 'Newest print', blurb: 'The most recent card of each name.' },
  { id: 'oldest', label: 'Oldest print', blurb: 'The first card of each name.' },
] as const;
/**
 * ONE CHOICE FOR THE PAGES (owner, 2026-10-27): the old In order / Curated switch plus a Michi
 * layouts box read as two toggles nobody could tell apart. The sort above decides the sequence in
 * every case; this decides only how the cards are laid on a page.
 */
const PAGE_OPTIONS = [
  { id: 'plain', label: 'Plain pages', blurb: 'Cards in your sort order, on the page size you pick.' },
  { id: 'michi', label: 'Michi layouts', blurb: 'Art panels on every page for your pictures, cards in your sort order around them.' },
  { id: 'curate', label: 'Curated', blurb: 'One idea a page, then the rest in michi layouts. Reads likeness from the server, allow a minute.' },
] as const;
type PageChoice = (typeof PAGE_OPTIONS)[number]['id'];
/**
 * The real side-load page sizes the editor already draws (owner, 2026-10-29, "add shapes to
 * collect"). Plain pages take all four; the michi layouts and the curated templates are drawn for
 * a 3×3 and a 3×4, so under those the other two dim and say so when tapped.
 */
const SHAPE_OPTIONS = REAL_PAGE_SIZES.map((s) => ({ id: s.label, label: `${s.label} · ${s.rows * s.cols} pockets`, rows: s.rows, cols: s.cols }));
type ShapeId = (typeof SHAPE_OPTIONS)[number]['id'];
const shapeOf = (id: ShapeId) => SHAPE_OPTIONS.find((s) => s.id === id) ?? SHAPE_OPTIONS[1];
const ART_WINDOWS = [
  { id: 'off', label: 'Card view', blurb: 'Pages show the whole card.' },
  { id: 'black', label: 'Art window, black', blurb: 'Pages show the art window on black.' },
  { id: 'white', label: 'Art window, white', blurb: 'Pages show the art window on white.' },
] as const;
/**
 * Where the art panels are filled from. Stock photos for everyone; the two Pokémon art sites are
 * an ADMIN TEST (owner, 2026-10-27): the control is shown to an admin profile only and the edge
 * function refuses everyone else (supabase/functions/fan-art). docs/roadmap/ART-RIGHTS.md.
 */
const ART_FILL_SOURCES = [{ id: 'stock', label: 'Stock photos', blurb: 'Photos in the mood of each page.' }, ...FAN_ART_SOURCES] as const;
/** Stock-art panels filled on the way out, at most: each is a search and a re-host. */
const ART_FILL_CAP = 60;
/** MIC-058: the Owned filter as a segmented control in the Filters sheet (it was a three-way chip). */
const OWNED_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'owned', label: 'Owned' },
  { id: 'missing', label: 'Missing' },
] as const;
const LANGS = [
  { id: 'en', label: 'EN', blurb: 'English cards only.' },
  { id: 'ja', label: 'JP', blurb: 'Japanese cards only.' },
  { id: 'both', label: 'EN + JP', blurb: 'Both languages.' },
] as const;
const REVERSE = [
  { id: 'after', label: 'Extra prints after', blurb: 'The run first, then every extra print.' },
  { id: 'beside', label: 'Extra prints beside', blurb: 'Each print next to its card.' },
] as const;

/** Thumbnails shown before "Show all". Two rows of nine on a wide screen. */
const PREVIEW = 18;

/** The language the browser is set to, as this page's starting bound. */
function startLanguage(): CollectorLanguage {
  const langs = getBrowseLanguages();
  return langs.length === 1 ? langs[0] : 'both';
}

/** A counter id for a dry build: pages are only being counted, not kept. */
function countingId() {
  let n = 0;
  return () => `n${(n += 1)}`;
}

/**
 * Pages for the pockets, nine to a page, plain. The finish rides the slot so a reverse-holo pocket
 * prints and shows as one. The michi layouts are data/collectorBinders.ts → michiPages.
 */
export function pagesForPockets(pockets: readonly CollectorPocket[], shape: { rows: number; cols: number } = { rows: 3, cols: 3 }): DemoPage[] {
  const cells: { row: number; col: number }[] = [];
  for (let r = 0; r < shape.rows; r += 1) for (let c = 0; c < shape.cols; c += 1) cells.push({ row: r, col: c });
  const pages: DemoPage[] = [];
  for (let i = 0; i < pockets.length; i += cells.length) {
    const chunk = pockets.slice(i, i + cells.length);
    const slots: DemoSlot[] = chunk.map((p, j) => ({
      id: uuidv4(),
      row: cells[j].row,
      col: cells[j].col,
      rowSpan: 1,
      colSpan: 1,
      type: 'card',
      cardId: p.cardId,
      ...(p.finish ? { finish: p.finish } : {}),
    }));
    pages.push({ id: uuidv4(), rows: shape.rows, cols: shape.cols, slots });
  }
  return pages;
}

export default function CollectScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { isSignedIn, profile, user } = useAuth();
  const isAdmin = !!profile?.is_admin;
  const store = useBinders();
  const { limits, tier } = useTier();
  const ownedIds = useOwnedCards();
  useImageManifest();
  const { catalog: pokemonCatalog, loading, guestGated } = useCatalog(true);
  const [game, setGame] = useState<GameId>('pokemon');
  const secondary = game !== 'pokemon';
  useSyncExternalStore(subscribeOtherGame, otherGameVersion, otherGameVersion);
  useEffect(() => {
    if (secondary) void loadOtherGameCatalog(game);
  }, [game, secondary]);
  const catalog = secondary ? otherGameCatalog(game) : pokemonCatalog;

  const [kind, setKind] = useState<CollectorKind>('complete');
  // MIC-095: how complete, apart from what to collect. Applies to every Pokémon subject but the dex.
  const [level, setLevel] = useState<CollectLevel>('complete');
  const [seriesId, setSeriesId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [set, setSet] = useState<CatalogSet | null>(null);
  // MIC-091: several Pokémon (or characters) in one binder, as removable chips. The first is
  // `species`, which every single-subject path still reads; one chip builds exactly as before.
  const [subjects, setSubjects] = useState<string[]>([]);
  const species = subjects[0] ?? null;
  const setSpecies = (s: string | null) => setSubjects(s ? [s] : []);
  const addSubject = (s: string) => setSubjects((cur) => (cur.includes(s) || cur.length >= MAX_SUBJECTS ? cur : [...cur, s]));
  const dropSubject = (s: string) => setSubjects((cur) => cur.filter((x) => x !== s));
  // MIC-091: with several, each starts a new page (on by default: a section per Pokémon).
  const [newPagePer, setNewPagePer] = useState(true);
  const [dexPick, setDexPick] = useState<'newest' | 'oldest'>('newest');
  const [pageChoice, setPageChoice] = useState<PageChoice>('plain');
  const [shapeId, setShapeId] = useState<ShapeId>('3×3');
  const shape = shapeOf(shapeId);
  const curate = pageChoice === 'curate';
  /** Michi layouts and curated pages both carry art panels; curated leftovers lie in michi layouts too. */
  const roomForArt = pageChoice !== 'plain';
  const [fillArt, setFillArt] = useState(false);
  const [fillSource, setFillSource] = useState<'stock' | FanArtSource>('stock');
  // A non-admin can never hold a fan-art source, whatever state says.
  const fanArt: FanArtSource | null = isAdmin && fillSource !== 'stock' ? fillSource : null;
  const [artWindowChoice, setArtWindow] = useState<'off' | 'black' | 'white'>('off');
  // In beta (betaFeatures.ts): the art window is offered to the testing accounts only; everyone else builds plain pages.
  const artViewBeta = canEditArtView(user?.id);
  const artWindow = artViewBeta ? artWindowChoice : 'off';
  // MIC-131 (behind ?dev=1, flag collect-preview-mats): the mat the built binder gets, which the
  // live preview draws too. Off, the preview stays plain and every art window builds as before.
  const previewMats = flag('collect-preview-mats');
  const artMat = previewMats ? artWindowMat(artWindow) : undefined;
  // The store as of the latest render, for the art fill that runs across awaits after the binder
  // is created (the render-time closure would not know the new binder).
  const storeRef = useRef(store);
  useEffect(() => {
    storeRef.current = store;
  }, [store]);
  const [lang, setLang] = useState<CollectorLanguage>(startLanguage);
  const [secrets, setSecrets] = useState(true);
  const [reverse, setReverse] = useState<'after' | 'beside'>('after');
  const [cameos, setCameos] = useState(false);
  const [sort, setSort] = useState<CollectorSort>({ key: naturalSortKey('complete'), dir: 'asc' });
  const [filters, setFilters] = useState<CollectorFilters>(NO_FILTERS);
  const [openFacet, setOpenFacet] = useState<FacetKey | null>(null);
  // MIC-058: every filter in one "Filters" sheet (MIC-017 rules), not a row of chips.
  const [filtersOpen, setFiltersOpen] = useState(false);
  // MIC-086 shell only: which facets are opened past their first FACET_PEEK chips.
  const [facetsAll, setFacetsAll] = useState<string[]>([]);
  const toggleFacet = (facet: FacetKey, id: string) =>
    setFilters((f) => ({ ...f, [facet]: f[facet].includes(id) ? f[facet].filter((x) => x !== id) : [...f[facet], id] }));
  const activeFilters = FACETS.filter((f) => filters[f.id].length).length + (filters.fullArt ? 1 : 0) + (filters.pokemonOnly ? 1 : 0) + (filters.owned !== 'all' ? 1 : 0);
  const pickSort = (key: CollectorSortKey) =>
    setSort((cur) => (cur.key === key ? { key, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: DEFAULT_DIR[key] }));
  // MIC-093: `/collect?kind=species&pokemon=<slug>&lang=both&cameos=1` (the button on each
  // /pokemon/<slug> page) opens already filled in. Applied once per link, whenever the params
  // turn up (they can be empty on the first render), so nothing tapped afterwards is undone. No link: no change.
  const params = useLocalSearchParams<{ kind?: string; pokemon?: string; lang?: string; cameos?: string; level?: string }>();
  const linkKey = params.pokemon || params.kind ? [params.kind, params.pokemon, params.lang, params.cameos, params.level].join('|') : '';
  const [linkApplied, setLinkApplied] = useState('');
  if (linkKey && linkKey !== linkApplied) {
    setLinkApplied(linkKey);
    const link = parseCollectPrefill(params);
    if (link) {
      setGame('pokemon');
      setKind(link.kind);
      setQuery('');
      setSet(null);
      setSubjects(link.subjects);
      if (link.lang) setLang(link.lang);
      setCameos(link.cameos);
      setLevel(link.level);
      setFilters(NO_FILTERS);
      setSort({ key: naturalSortKey(link.kind), dir: DEFAULT_DIR[naturalSortKey(link.kind)] });
    }
  }
  const [showAll, setShowAll] = useState(false);
  const [building, setBuilding] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // The M4 layout's measured column widths (the shell's rail makes the window width a poor guess).
  const [leftW, setLeftW] = useState(0);
  const [previewW, setPreviewW] = useState(0);
  const shapeOptions = useMemo(() => SHAPE_OPTIONS.map((s) => ({ ...s, disabled: roomForArt && !hasMichiLayouts(s) })), [roomForArt]);
  const pickShape = (id: ShapeId) => {
    if (roomForArt && !hasMichiLayouts(shapeOf(id))) { setNote(`Michi layouts come on 3×3 and 3×4 pages for now, not ${id}.`); return; }
    setNote(null);
    setShapeId(id);
  };
  const pickPages = (choice: PageChoice) => {
    setPageChoice(choice);
    if (choice !== 'plain' && !hasMichiLayouts(shape)) setShapeId('3×3');
  };

  const needs = COLLECTOR_KINDS.find((k) => k.id === kind)?.needs ?? 'none';
  const wide = width >= Breakpoints.phone;

  // Every card once, for the species and dex shapes. The catalogue is load-once, so this is too.
  const allCards = useMemo(() => (catalog ? inLanguage(catalog.allSets().flatMap((s) => catalog.listCards(s.id)), lang) : []), [catalog, lang]);

  // The sets this game offers in this language, newest first. The matcher, the newest-sets
  // suggestions and the placeholder all read it.
  const setsHere = useMemo(() => (catalog && (needs === 'set' || needs === 'series') ? inLanguage(catalog.allSets(), lang) : []), [catalog, needs, lang]);
  // MIC-095: the series this language has, newest first (the order the sets come in).
  const seriesHere = useMemo(() => {
    if (needs !== 'series' || !catalog) return [];
    const seen = new Map<string, { id: string; label: string }>();
    for (const s of setsHere) if (s.seriesId && !seen.has(s.seriesId)) seen.set(s.seriesId, { id: s.seriesId, label: catalog.getSeries(s.seriesId)?.name ?? s.seriesId });
    // The promo bucket is every promo ever printed (8,050 cards), not a series to start on: it goes last.
    const all = [...seen.values()];
    return [...all.filter((x) => !/promo/i.test(x.label)), ...all.filter((x) => /promo/i.test(x.label))];
  }, [needs, catalog, setsHere]);
  const seriesPick = seriesId && seriesHere.some((x) => x.id === seriesId) ? seriesId : seriesHere[0]?.id ?? null;
  const setHits = useMemo(() => matchSets(setsHere, query), [setsHere, query]);
  // With nothing typed yet, the newest sets are the help: a reader who does not know the codes
  // sees what is here and taps one.
  const suggested = useMemo(() => (needs === 'set' && query.trim().length < 2 ? setsHere.slice(0, 6) : []), [needs, setsHere, query]);
  const noSetMatch = needs === 'set' && !!catalog && query.trim().length >= 2 && setHits.length === 0;
  const exampleSet = setsHere[0];
  // Characters for the other games come from the loaded catalogue itself, most-printed first.
  // Magic is the one game where every printing of a card is the ask, items and lands included.
  const charactersOnly = game !== 'magic';
  const charIndex = useMemo(() => (needs === 'character' ? characterIndex(allCards, { charactersOnly }) : []), [needs, allCards, charactersOnly]);
  const exampleCharacter = charIndex[0]?.label;
  const speciesHits = useMemo(() => (query.trim().length < 2 ? [] : needs === 'pokemon' ? searchSpecies(query) : needs === 'character' ? searchCharacters(charIndex, query) : []), [needs, query, charIndex]);

  // THE MASTER SET reads the price summary for which cards were printed reverse holo. Loaded once
  // when first asked for, into state from the promise's callback; everything else is the
  // catalogue alone and is derived below.
  const [priced, setPriced] = useState<PriceSummary | null>(null);
  // MIC-095: a Pokémon binder's level reads the prints from the price summary.
  const levelOn = game === 'pokemon' && levelApplies(whatOf(kind));
  const wantPrices = kind === 'master' || (levelOn && level === 'master') || sort.key === 'value' || (SET_BUILD && kind === 'complete' && !!set)
    // The M4 preview prices every pocket it draws, once something is picked (Pokémon prices only).
    || (SET_PREVIEW && game === 'pokemon' && (kind === 'complete' ? !!set : kind === 'dex' || !!species));
  useEffect(() => {
    if (!wantPrices || priced) return;
    let live = true;
    getPriceSummary()
      .then((p) => {
        if (live) setPriced(p);
      })
      .catch(() => {
        if (live) setPriced({} as PriceSummary);
      });
    return () => {
      live = false;
    };
  }, [wantPrices, priced]);

  // CAMEOS come from the data server's cameo tags through the kit's own search (`cameo:<species>`),
  // the same metered path the browser takes: a free plan gets the top few, PRO and VIP get them
  // all, and the note under the result says which happened. Waits for the catalogue, so a guest (who has
  // none) does not search. Fetched when asked for, into state.
  // MIC-091: one fetch per chosen Pokémon, kept by name, so a cameo rides its own section.
  const subjectsKey = subjects.join('|');
  const [cameoHits, setCameoHits] = useState<{ key: string; bySubject: Record<string, CatalogCard[]>; clamped: boolean } | null>(null);
  const wantCameos = cameos && (kind === 'species' || kind === 'line') && subjects.length > 0 && !!catalog;
  // The account is in the key: signing in on this page asks again, as the member.
  const cameoKey = `${user?.id ?? ''}/${lang}/${subjectsKey}`;
  useEffect(() => {
    if (!wantCameos || !subjectsKey) return;
    if (cameoHits?.key === cameoKey) return;
    let live = true;
    const languages = lang === 'both' ? undefined : [lang];
    const names = subjectsKey.split('|');
    Promise.all(names.map((n) => searchCards(parseQuery(cameoQuery(n)), { limit: 200, languages }).catch(() => ({ cards: [] as CatalogCard[], clamped: false }))))
      .then((pages) => {
        if (live) setCameoHits({ key: cameoKey, bySubject: Object.fromEntries(names.map((n, i) => [n, pages[i].cards])), clamped: pages.some((pg) => pg.clamped) });
      });
    return () => {
      live = false;
    };
  }, [wantCameos, subjectsKey, cameoKey, lang, cameoHits]);
  const cameoReady = !wantCameos || cameoHits?.key === cameoKey;

  // MIC-091: the subject kinds build per name, in the order picked, a shared card kept once.
  const subjectKind = kind === 'species' || kind === 'line' || kind === 'character';
  const groups = useMemo(() => {
    if (!catalog || !subjectKind || !subjects.length) return null;
    const one = (s: string): CollectorResult => {
      const r = kind === 'species' ? speciesSet(allCards, s) : kind === 'line' ? evolutionLineSet(allCards, s) : characterSet(allCards, s, { charactersOnly });
      const extra = wantCameos && cameoReady ? cameoHits?.bySubject[s] : undefined;
      return extra ? withCameos(r, extra) : r;
    };
    return subjectGroups(subjects, one);
  }, [catalog, subjectKind, subjects, kind, allCards, charactersOnly, wantCameos, cameoReady, cameoHits]);
  /** Each name starts a new page: several names and the switch on (curated pages plan across them). */
  const split = !!groups && groups.length > 1 && newPagePer;

  // The result before filters, so the facet chips can name every value the binder has.
  const unfiltered = useMemo<CollectorResult | null>(() => {
    if (!catalog) return null;
    if (subjectKind) return groups ? joinGroups(groups) : null;
    const setOpts = { secrets, reverse };
    let r: CollectorResult | null = null;
    // A master set is the complete run here; atLevel adds every print once it is sorted (MIC-095).
    if (kind === 'complete' && set) r = completeSet(catalog.listCards(set.id), setOpts);
    else if (kind === 'master' && set) r = game === 'pokemon' ? completeSet(catalog.listCards(set.id), setOpts) : priced ? masterSet(catalog.listCards(set.id), (id) => !!priced[id]?.variants?.['Reverse Holofoil'], setOpts) : null;
    else if (kind === 'series' && seriesPick) r = seriesSet(setsHere.filter((x) => x.seriesId === seriesPick).map((x) => ({ releaseDate: x.releaseDate, cards: catalog.listCards(x.id) })), setOpts);
    else if (kind === 'dex') r = livingDex(allCards, dexPick);
    else if (kind === 'everything') r = livingCatalogue(allCards, dexPick);
    return r;
  }, [catalog, allCards, kind, set, dexPick, priced, secrets, reverse, subjectKind, groups, game, seriesPick, setsHere]);
  const filterCtx = useMemo(() => ({
    seriesOf: (setId: string) => catalog?.getSet(setId)?.seriesId ?? '',
    ownedIds,
    game,
    labelOf: (facet: FacetKey, id: string) =>
      facet === 'series' ? catalog?.getSeries(id)?.name ?? id : facet === 'sets' ? catalog?.getSet(id)?.name ?? id : id || 'Unknown',
  }), [catalog, ownedIds, game]);
  const facets = useMemo(() => (unfiltered && catalog ? facetOptions(unfiltered, (id) => catalog.getCard(id), filterCtx) : null), [unfiltered, catalog, filterCtx]);
  const { result, groupSizes, counts } = useMemo<{ result: CollectorResult | null; groupSizes: number[] | null; counts: Record<CollectLevel, number> | null }>(() => {
    if (!unfiltered || !catalog) return { result: null, groupSizes: null, counts: null };
    const cardOf = (id: string) => catalog.getCard(id);
    const valueOf = (id: string) => priced?.[id]?.cur ?? 0;
    // MIC-095: the depth goes on last, after filters and the sort, so each print stays by its card
    // (or the extra prints follow the run). Master waits for the price summary, which knows the prints.
    const lvOpts = { isPattern: (id: string) => isPatternPrint(cardOf(id)?.name ?? ''), variantsOf: (id: string) => Object.keys(priced?.[id]?.variants ?? {}), order: reverse };
    const masterWaits = levelOn && level === 'master' && !priced;
    const lv = (r: CollectorResult) => (levelOn ? atLevel(r, level, lvOpts) : r);
    const countOf = (rs: CollectorResult[]) => (levelOn && priced ? rs.map((r) => levelCounts(r, lvOpts)).reduce((a, b) => ({ complete: a.complete + b.complete, master: a.master + b.master })) : null);
    // MIC-091: a section per name, each filtered and sorted on its own.
    if (split && groups) {
      const sorted = groups.map((g) => sortPockets(filterPockets(g.result, cardOf, filters, filterCtx), cardOf, sort, valueOf));
      if (masterWaits) return { result: null, groupSizes: null, counts: null };
      const parts = sorted.map(lv);
      return { result: { pockets: parts.flatMap((p) => p.pockets), missing: [] }, groupSizes: parts.map((p) => p.pockets.length), counts: countOf(sorted) };
    }
    let r = filterPockets(unfiltered, cardOf, filters, filterCtx);
    // A Pokémon or line is always sorted (its result has no order of its own); a set or the dex
    // only when the sort leaves its natural order, so a master set's reverse run stays put.
    if (subjectKind || sortChangesOrder(kind, sort)) r = sortPockets(r, cardOf, sort, valueOf);
    if (masterWaits) return { result: null, groupSizes: null, counts: null };
    return { result: lv(r), groupSizes: null, counts: countOf([r]) };
  }, [unfiltered, catalog, filters, filterCtx, kind, sort, priced, split, groups, subjectKind, levelOn, level, reverse]);
  const perSpecies = useMemo(() => (result && catalog && (kind === 'line' || (kind === 'species' && subjects.length > 1)) ? speciesCounts(result, (id) => catalog.getCard(id)) : []), [result, catalog, kind, subjects.length]);

  const baseTitle = kind === 'dex'
    ? 'Living Pokédex'
    : kind === 'everything' ? `${gameLabel(game)}: one of everything`
    : kind === 'complete' && set ? `${set.name}: complete set`
      : kind === 'master' && set ? `${set.name}: master set`
      : kind === 'series' && seriesPick ? `${catalog?.getSeries(seriesPick)?.name ?? seriesPick} series${levelOn && level === 'master' ? ': master set' : ''}`
        : subjects.length > 1 ? (kind === 'line' ? `${subjectsTitle(subjects)} lines` : subjectsTitle(subjects))
        : (kind === 'species' || kind === 'character') && species ? `Every ${species}`
          : kind === 'line' && species ? `${species} evolution line`
            : '';
  // MIC-095: a Pokémon binder says when it holds every print.
  const title = subjectKind && baseTitle && levelOn && level === 'master' ? `${baseTitle}, every print` : baseTitle;
  // The michi layouts seat five to seven cards a page, so the count comes from a dry build with
  // the same seed the real build uses.
  const seed = `${title}:${result?.pockets.length ?? 0}`;
  const tailOrder: TailOrder = { kind, sort, subject: title };
  /**
   * The pages, in order: plain or michi layouts, each section its own run when split (MIC-091),
   * every in-order page titled by its span, a section's pages by its name.
   */
  const orderedPages = (r: CollectorResult, mkId: () => string, layout: 'room' | 'plain' = roomForArt ? 'room' : 'plain'): DemoPage[] => {
    const cardOf = (id: string) => catalog?.getCard(id);
    const lay = (pockets: readonly CollectorPocket[], key: string) => (layout === 'room' ? michiPages(pockets, mkId, key, shape) : pagesForPockets(pockets, shape));
    if (!split || !groupSizes || !groups) return titleTailPages(lay(r.pockets, seed), cardOf, tailOrder);
    const out: DemoPage[] = [];
    let at = 0;
    groupSizes.forEach((n, i) => {
      const chunk = r.pockets.slice(at, at + n);
      at += n;
      if (chunk.length) out.push(...titleTailPages(lay(chunk, `${seed}:${i}`), cardOf, { ...tailOrder, subject: groups[i].subject }));
    });
    return out;
  };
  const pages = !result ? 0 : roomForArt ? orderedPages(result, countingId()).length : split && groupSizes ? groupPageSlices(result.pockets.length, shape.rows * shape.cols, groupSizes).length : pagesNeeded(result.pockets.length, shape.rows * shape.cols);
  const cameoCount = result ? result.pockets.filter((p) => p.cameo).length : 0;
  const owned = result && ownedIds ? result.pockets.filter((p) => ownedIds.has(p.cardId)).length : null;
  const overPageCap = LIMITS_ENFORCED && pages > limits.pagesPerBinder;

  const printFree = async () => {
    if (!catalog || !result || printing) return;
    if (Platform.OS !== 'web') {
      setNote('Printing is on the web app for now. Open michi-maker.com to download the placeholders.');
      return;
    }
    setPrinting(true);
    setNote(null);
    try {
      const binder: DemoBinder = { id: `collector-${kind}`, title, layoutStyle: 'freeform', isExample: false, pages: split ? orderedPages(result, uuidv4, 'plain') : pagesForPockets(result.pockets, shape) };
      const files = await buildFillSheetPdfs(binder, catalog, { ownedIds });
      if (!files.length) throw new Error('Nothing to print.');
      await saveFillSheetFiles(files, fileStem(title));
      track('collector.print', { kind, pockets: result.pockets.length });
      setNote('Placeholders downloaded. Plain paper, true to size: the instructions file says how.');
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'That did not build.');
    } finally {
      setPrinting(false);
    }
  };

  /**
   * CURATED PAGES: the result as the Story Binder planner's pool. Likeness from the data server
   * (Find Similar to many for the fill, Find Similar per card for the page), palettes from the
   * on-device colour index, depth words from the depth RPC. The pockets no page took follow on the
   * plain or michi pages, so nothing is dropped.
   */
  const curatedPages = async (r: CollectorResult): Promise<{ pages: DemoPage[]; curated: number }> => {
    if (!catalog) return { pages: [], curated: 0 };
    const cardOf = (id: string) => catalog.getCard(id);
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
    const familyOf = evolutionFamilies(allCards);
    const sources = { familyOf, paletteOf: (id: string) => (index?.has(id) ? index.colors(id, 'art') : undefined) };
    // PASS AFTER PASS (owner, 2026-10-26: "curate pages just gave up after page 6"). The planner
    // finds its cliques among a pool's forty strongest cards and stops when its identities run
    // dry, so one pass over a big result leaves most of it. Each pass plans the cards no page has
    // taken yet, as a pool of its own, until a pass yields nothing or the page budget is spent.
    const budget = curateMaxPages(r.pockets.length);
    const curated: DemoPage[] = [];
    let rest = r;
    for (let pass = 0; pass < 4 && curated.length < budget; pass += 1) {
      const pool = collectorPool(rest, cardOf, sources);
      if (pool.length < 5) break;
      const plan = await planPages(pool, providers, { shape: { rows: shape.rows, cols: shape.cols }, maxPages: budget - curated.length, minPage: 5, mkId: uuidv4 });
      if (!plan.pages.length) break;
      curated.push(...plan.pages.map((p) => p.page));
      rest = { ...rest, pockets: leftoverPockets(rest, new Set(plan.pages.flatMap((p) => p.cards.map((c) => c.id)))) };
    }
    const tail = titleTailPages(roomForArt ? michiPages(rest.pockets, uuidv4, seed, shape) : pagesForPockets(rest.pockets, shape), cardOf, tailOrder);
    return { pages: [...curated, ...tail], curated: curated.length };
  };

  /**
   * ART ON THE WAY OUT: every reserved panel of the new binder dressed from stock art, searched by
   * the page's subject (its species, else the binder's title), one panel at a time with the note
   * as the progress line. Capped, because a living dex in the michi layouts is a few hundred
   * panels; the rest stay as panels to fill by hand.
   */
  const fillArtPanels = async (binderId: string, pages: readonly DemoPage[]) => {
    if (!catalog) return 0;
    const jobs = pages.flatMap((p) => p.slots.filter((s) => s.type === 'artwork' && !s.cardId && !s.imageUrl).map((s) => ({ page: p, slot: s }))).slice(0, ART_FILL_CAP);
    const used = new Set<string>();
    const panelOnPage = new Map<string, number>();
    let placed = 0;
    for (const [i, { page, slot }] of jobs.entries()) {
      setNote(`${fanArt ? 'Finding art' : 'Finding photos'}, panel ${i + 1} of ${jobs.length}…`);
      const cardTypes: string[][] = [];
      const subjectCards: { name: string; isPokemon: boolean }[] = [];
      for (const s of page.slots) {
        const x = s.type === 'card' && s.cardId ? catalog.getCard(s.cardId) : undefined;
        if (!x) continue;
        cardTypes.push(x.types ?? []);
        subjectCards.push({ name: x.name, isPokemon: isPokemonCard(x) });
      }
      const nth = panelOnPage.get(page.id) ?? 0;
      panelOnPage.set(page.id, nth + 1);
      let art: Awaited<ReturnType<typeof fetchStockArtForPanel>>;
      if (fanArt) {
        // ADMIN TEST: fan art of the page's species, the way the persona binders were made.
        const subject = pageSubject(subjectCards, page.title ?? title);
        const queries = [...new Set([subject.query, species ?? ''].filter(Boolean))];
        art = queries.length ? await fetchFanArtForPanel(queries, slot.rowSpan, slot.colSpan, fanArt, used) : null;
      } else {
        // Stock sites do not know Pokémon, so the search is the page's mood: the sea for a Water
        // page, embers for Fire, read off the cards' energy types. Two scenes a type, alternating.
        const mood = pageMood(cardTypes);
        const queries = [moodQuery(mood, nth), moodQuery(mood, nth + 1)];
        art = await fetchStockArtForPanel(queries, slot.rowSpan, slot.colSpan, 'photo', used);
      }
      if (!art) continue;
      storeRef.current.placeArtPanels(binderId, page.id, slot.row, slot.col, [
        { r: 0, c: 0, rs: slot.rowSpan, cs: slot.colSpan, imageUrl: art.imageUrl, crop: art.crop, attribution: art.attribution },
      ]);
      placed += 1;
    }
    return placed;
  };

  const makeBinder = async () => {
    if (!result || building) return;
    if (!isSignedIn) {
      setNote('Create a free account to keep a binder.');
      return;
    }
    if (overPageCap) {
      setNote(`${pages} pages; your plan allows ${limits.pagesPerBinder}. PRO has no page limit.`);
      return;
    }
    setBuilding(true);
    setNote(null);
    let built: DemoPage[];
    let curated = 0;
    try {
      if (curate) {
        const planned = await curatedPages(result);
        built = planned.pages;
        curated = planned.curated;
      } else {
        built = orderedPages(result, uuidv4);
      }
    } catch (e) {
      setBuilding(false);
      setNote(e instanceof Error ? e.message : 'The pages did not plan. Try again.');
      return;
    }
    if (LIMITS_ENFORCED && built.length > limits.pagesPerBinder) {
      setBuilding(false);
      setNote(`${built.length} pages; your plan allows ${limits.pagesPerBinder}. PRO has no page limit.`);
      return;
    }
    // The art window is set ONCE FOR THE BINDER (pageStyle.artView, 2026-10-27), so every page
    // shows the art view and the owner can flip the whole binder back from the gear; its mats
    // print from the binder's Print sheet, where mats are on by default for such a binder.
    const created = store.createBinder({
      title,
      pages: built,
      ...(artWindow !== 'off' ? { pageStyle: { artView: 'window' as const, ...(artMat ? { mat: artMat } : {}) } } : {}),
      ...(curated ? { description: `${curated} pages each one idea, then the rest in order in michi layouts.` } : {}),
    });
    if (!created) {
      setBuilding(false);
      setNote(tier === 'guest' || tier === 'free' ? `Your plan's ${limits.binders} binders are used. PRO has no limit.` : 'That did not save. Try again.');
      return;
    }
    let artPlaced = 0;
    if (fillArt && roomForArt) {
      try {
        artPlaced = await fillArtPanels(created.id, built);
      } catch {
        // The binder exists; the panels it did not reach stay as panels.
      }
    }
    setBuilding(false);
    setNote(null);
    track('collector.binder', { game, kind, pockets: result.pockets.length, pages: pageChoice, shape: shapeId, curated, fillArt, fanArt: fanArt ?? 'off', artPlaced, artWindow, sort: sort.key, lang, cameos: cameoCount });
    router.push(`/binder/${created.id}?edit=1` as Href);
  };

  const pickGame = (g: GameId) => {
    setGame(g);
    setKind('complete');
    setQuery('');
    setSet(null);
    setSpecies(null);
    setNote(null);
    setFilters(NO_FILTERS);
    setOpenFacet(null);
    setSort({ key: naturalSortKey('complete'), dir: DEFAULT_DIR[naturalSortKey('complete')] });
    if (g !== 'pokemon') {
      setLang('en');
      setPageChoice((p) => (p === 'curate' ? 'michi' : p));
    }
  };
  // MIC-091: One Pokémon and Evolution line take the same names, so switching between them keeps
  // the chips (that switch is the "include evolution lines" choice).
  const pickLevel = (l: CollectLevel) => {
    setLevel(l);
    // A set keeps its pick: only its depth changes.
    if (kind === 'complete' || kind === 'master') setKind(kindOf('set', l));
  };
  const pickKind = (k: CollectorKind) => { const keep = needs === 'pokemon' && COLLECTOR_KINDS.find((x) => x.id === k)?.needs === 'pokemon'; setKind(k); setQuery(''); setSet(null); if (!keep) setSpecies(null); setNote(null); setFilters(NO_FILTERS); setOpenFacet(null); setSort({ key: naturalSortKey(k), dir: DEFAULT_DIR[naturalSortKey(k)] }); };
  // Blocks both layouts share (the M4 steps layout and today's).
  const askInputEl = (
    <TextInput
      value={query}
      onChangeText={(t) => { setQuery(t); if (needs === 'set') setSet(null); }}
      placeholder={
        subjects.length && needs !== 'set'
          ? (subjects.length >= MAX_SUBJECTS ? `${MAX_SUBJECTS} is the most one binder takes` : needs === 'pokemon' ? 'Add another Pokémon' : 'Add another name')
          : needs === 'pokemon'
          ? 'A Pokémon, like Pikachu'
          : needs === 'character'
            ? (exampleCharacter ? `A name, like ${exampleCharacter}` : 'A name')
            : !secondary || !exampleSet
            ? 'Set name or code, like 151 or sv3pt5'
            : `Set name or code, like ${exampleSet.name} or ${exampleSet.code}`
      }
      placeholderTextColor={Palette.muted}
      style={styles.input}
      autoCapitalize="none"
      autoCorrect={false}
      testID="collect-query"
    />
  );
  const sortRowEl = (
    <View style={styles.sortRow} testID="collect-sort">
      <ThemedText type="small" themeColor="textSecondary">Sort</ThemedText>
      {sortKeysFor(kind, game).map((k) => {
        const on = sort.key === k.id;
        return (
          <Pressable key={k.id} onPress={() => pickSort(k.id)} style={[styles.sortChip, on && styles.sortChipOn]} accessibilityRole="button" accessibilityLabel={`${k.label}: ${k.blurb} Tap again to flip.`} testID={`collect-sort-${k.id}`}>
            <ThemedText type="small" style={[styles.sortText, on && styles.sortTextOn]}>{on ? `${k.label} ${sort.dir === 'asc' ? '\u25B2' : '\u25BC'}` : k.label}</ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
  const filtersEl = (
    <>
      {unfiltered && facets ? (
        <>
          <View style={styles.sortRow} testID="collect-filters">
            <ThemedText type="small" themeColor="textSecondary">Filter</ThemedText>
            {facetsFor(game).filter((f) => (needs === 'set' ? f.id !== 'series' && f.id !== 'sets' : true)).map((f) => {
              const n = filters[f.id].length;
              const open = openFacet === f.id;
              return (
                <Pressable key={f.id} onPress={() => setOpenFacet(open ? null : f.id)} style={[styles.sortChip, (n > 0 || open) && styles.sortChipOn]} accessibilityRole="button" accessibilityState={{ expanded: open }} testID={`collect-facet-${f.id}`}>
                  <ThemedText type="small" style={[styles.sortText, (n > 0 || open) && styles.sortTextOn]}>{n ? `${f.label} · ${n}` : f.label}</ThemedText>
                </Pressable>
              );
            })}
            {/* The other games' catalogues carry no full-art flag; the chip would empty the result. */}
            {secondary ? null : (
              <Pressable onPress={() => setFilters((v) => ({ ...v, fullArt: !v.fullArt }))} style={[styles.sortChip, filters.fullArt && styles.sortChipOn]} accessibilityRole="switch" accessibilityState={{ checked: filters.fullArt }} testID="collect-full-art">
                <ThemedText type="small" style={[styles.sortText, filters.fullArt && styles.sortTextOn]}>Full art</ThemedText>
              </Pressable>
            )}
            <Pressable onPress={() => setFilters((v) => ({ ...v, pokemonOnly: !v.pokemonOnly }))} style={[styles.sortChip, filters.pokemonOnly && styles.sortChipOn]} accessibilityRole="switch" accessibilityState={{ checked: filters.pokemonOnly }} testID="collect-pokemon-only">
              <ThemedText type="small" style={[styles.sortText, filters.pokemonOnly && styles.sortTextOn]}>{heroOnlyLabel(game)}</ThemedText>
            </Pressable>
            {ownedIds ? (
              <Pressable onPress={() => setFilters((v) => ({ ...v, owned: v.owned === 'all' ? 'owned' : v.owned === 'owned' ? 'missing' : 'all' }))} style={[styles.sortChip, filters.owned !== 'all' && styles.sortChipOn]} accessibilityRole="button" testID="collect-owned-filter">
                <ThemedText type="small" style={[styles.sortText, filters.owned !== 'all' && styles.sortTextOn]}>{filters.owned === 'all' ? 'Owned: all' : filters.owned === 'owned' ? 'Owned only' : 'Missing only'}</ThemedText>
              </Pressable>
            ) : null}
            {activeFilters ? (
              <Pressable onPress={() => { setFilters(NO_FILTERS); setOpenFacet(null); }} style={styles.sortChip} accessibilityRole="button" testID="collect-clear-filters">
                <ThemedText type="small" style={styles.sortText}>Clear</ThemedText>
              </Pressable>
            ) : null}
          </View>
          {openFacet ? (
            <View style={styles.facetBox} testID={`collect-facet-options-${openFacet}`}>
              {facets[openFacet].length === 0 ? <ThemedText type="small" themeColor="textSecondary">Nothing to pick here.</ThemedText> : null}
              {facets[openFacet].slice(0, 60).map((o) => {
                const on = filters[openFacet].includes(o.id);
                return (
                  <Pressable key={o.id} onPress={() => toggleFacet(openFacet, o.id)} style={[styles.sortChip, on && styles.sortChipOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                    <ThemedText type="small" style={[styles.sortText, on && styles.sortTextOn]}>{`${o.label} ${o.count}`}</ThemedText>
                  </Pressable>
                );
              })}
              {facets[openFacet].length > 60 ? <ThemedText type="small" themeColor="textSecondary">{`${facets[openFacet].length - 60} more not shown.`}</ThemedText> : null}
            </View>
          ) : null}
        </>
      ) : null}
    </>
  );
  // MIC-091: the names picked, each a removable chip (44 px taps), above the box that adds more.
  const subjectChipsEl = needs !== 'set' && needs !== 'none' && subjects.length ? (
    <View style={styles.subjectChips} testID="collect-subjects">
      {subjects.map((name) => (
        <Pressable key={name} onPress={() => { dropSubject(name); setNote(null); }} style={styles.subjectChip} accessibilityRole="button" accessibilityLabel={`${name}. Tap to remove.`} testID={`collect-subject-${name}`}>
          <ThemedText type="smallBold" style={styles.subjectChipText} numberOfLines={1}>{name}</ThemedText>
          <ThemedText type="smallBold" style={styles.subjectChipX}>×</ThemedText>
        </Pressable>
      ))}
    </View>
  ) : null;
  // MIC-093 (owner, 2026-12-21): the public Pokémon pages, from the place a Pokémon is picked. In a
  // new tab, so a half-made binder here is not lost.
  const pokemonPagesEl = needs === 'pokemon' ? (
    <View style={styles.pokemonLinks} testID="collect-pokemon-links">
      {subjects.map((name) => (
        <ExternalLink key={name} href={`${appOrigin()}/pokemon/${pokemonSlug(name)}` as Href & string} style={styles.pokemonLink} testID={`collect-see-${pokemonSlug(name)}`}>
          {`See every ${name} card`}
        </ExternalLink>
      ))}
      <ExternalLink href={`${appOrigin()}/pokemon` as Href & string} style={styles.pokemonLink} testID="collect-browse-pokemon">Browse all Pokémon</ExternalLink>
    </View>
  ) : null;
  const newPageEl = subjects.length > 1 && needs !== 'set' ? (
    <Check on={newPagePer} onPress={() => setNewPagePer((v) => !v)} testID="collect-new-page">
      {needs === 'pokemon' ? 'Each Pokémon starts a new page' : 'Each name starts a new page'}
    </Check>
  ) : null;
  const hitsEl = (
    <>
      {!set && !setHits.length && suggested.length ? (
        <ThemedText type="small" themeColor="textSecondary">{`Newest ${gameLabel(game)} sets`}</ThemedText>
      ) : null}
      {(setHits.length || suggested.length) && !set ? (
        <View style={styles.hits}>
          {(setHits.length ? setHits : suggested).map((s) => (
            <Pressable key={s.id} onPress={() => { setSet(s); setQuery(s.name); setNote(null); }} style={styles.hit} accessibilityRole="button" testID={`collect-set-${s.id}`}>
              <ThemedText type="smallBold">{s.name}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">{`${s.code} · ${s.cardCount} cards · ${s.releaseDate.slice(0, 4)}`}</ThemedText>
            </Pressable>
          ))}
        </View>
      ) : null}
      {speciesHits.filter((n) => !subjects.includes(n)).length && subjects.length < MAX_SUBJECTS ? (
        <View style={styles.hits}>
          {speciesHits.filter((n) => !subjects.includes(n)).map((name) => (
            <Pressable key={name} onPress={() => { addSubject(name); setQuery(''); setNote(null); }} style={styles.hit} accessibilityRole="button" testID={`collect-species-${name}`}>
              <ThemedText type="smallBold">{name}</ThemedText>
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
  const pageOptsEl = (
    <>
      <Seg tall options={secondary ? PAGE_OPTIONS.filter((o) => o.id !== 'curate') : PAGE_OPTIONS} value={pageChoice} onChange={pickPages} />
      <ThemedText type="small" themeColor="textSecondary" testID="collect-pages-blurb">{PAGE_OPTIONS.find((o) => o.id === pageChoice)?.blurb}</ThemedText>
      <Seg tall options={shapeOptions} value={shapeId} wrap onChange={pickShape} />
      {roomForArt ? (
        <Check on={fillArt} onPress={() => setFillArt((v) => !v)} testID="collect-fill-art">{fanArt ? 'Fill the art panels with fan art.' : 'Fill the art panels with stock photos.'}</Check>
      ) : null}
      {isAdmin && fillArt && roomForArt ? (
        // ADMIN TEST ONLY: the two Pokémon art sites, searched by each page's species.
        <View style={styles.adminBox} testID="collect-admin-fill-source">
          <ThemedText type="small" themeColor="textSecondary">Admin test: where the art comes from.</ThemedText>
          <Seg tall options={ART_FILL_SOURCES} value={fillSource} onChange={setFillSource} />
        </View>
      ) : null}
      {/* The art window opens only on a card the catalogue flags full art, which the other games' do not. */}
      {secondary || !artViewBeta ? null : <Seg tall options={ART_WINDOWS} value={artWindow} onChange={setArtWindow} />}
    </>
  );
  /* MIC-058 (owner 2026-11-18, the MIC-017 rules): one of many is a dropdown, two to four is a
     segmented control, many filters are one "Filters" sheet; 44 px taps, 13 px floor. */
  const sortKeys = sortKeysFor(kind, game);
  const sortControlEl = (
    <View style={styles.m5Row} testID="collect-sort">
      <DropdownSelect
        label="Sort"
        value={sort.key}
        options={sortKeys.map((k) => ({ id: k.id, label: k.label, hint: k.blurb }))}
        onChange={(id: CollectorSortKey) => setSort({ key: id, dir: DEFAULT_DIR[id] })}
        testID="collect-sort-select"
        minWidth={150}
      />
      <View style={styles.m5FilterWrap}>
        <Text style={styles.m5Caption}>Order</Text>
        <Pressable
          onPress={() => setSort((cur) => ({ ...cur, dir: cur.dir === 'asc' ? 'desc' : 'asc' }))}
          accessibilityRole="button"
          accessibilityLabel={sort.dir === 'asc' ? 'Ascending. Tap for descending.' : 'Descending. Tap for ascending.'}
          testID="collect-sort-dir"
          style={styles.m5DirBtn}>
          <Text style={styles.m5DirText}>{sort.dir === 'asc' ? '\u25B2 Up' : '\u25BC Down'}</Text>
        </Pressable>
      </View>
      {unfiltered && facets ? (
        <View style={styles.m5FilterWrap}>
          <Text style={styles.m5Caption}>Filter</Text>
          <Pressable
            onPress={() => setFiltersOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={activeFilters ? `Filters, ${activeFilters} on` : 'Filters'}
            testID="collect-filters-btn"
            style={[styles.m5FilterBtn, activeFilters ? styles.m5FilterBtnOn : null]}>
            <Text style={[styles.m5FilterText, activeFilters ? styles.m5FilterTextOn : null]}>{activeFilters ? `Filters · ${activeFilters}` : 'Filters'}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
  const filtersSheetEl = unfiltered && facets && MODAL_SHELL ? (
    <ModalShell
      visible={filtersOpen}
      title="Filters"
      subtitle={activeFilters ? `${activeFilters} on` : undefined}
      onClose={() => setFiltersOpen(false)}
      width={560}
      testID="collect-filters-v2"
      secondary={{ label: 'Clear all', onPress: () => { setFilters(NO_FILTERS); setOpenFacet(null); }, disabled: !activeFilters, testID: 'collect-clear-filters' }}
      primary={{ label: result ? `Show ${result.pockets.length} cards` : 'Done', onPress: () => setFiltersOpen(false), testID: 'collect-filters-done' }}>
      {facetsFor(game).filter((f) => (needs === 'set' ? f.id !== 'series' && f.id !== 'sets' : true)).map((f) => {
        const all = facets[f.id];
        const open = facetsAll.includes(f.id);
        const shown = open ? all.slice(0, 60) : all.filter((o, i) => i < FACET_PEEK || filters[f.id].includes(o.id));
        return (
          <Field key={f.id} label={filters[f.id].length ? `${f.label} · ${filters[f.id].length}` : f.label}>
            {/* Round 6 (67): the shared ChipToggles (left-aligned, 44 pt, a leading ✓ on a picked value). */}
            {all.length === 0 ? <ThemedText type="small" themeColor="textSecondary">Nothing to pick here.</ThemedText> : null}
            <ChipToggles
              options={shown.map((o) => ({ value: o.id, label: `${o.label} ${o.count}` }))}
              value={filters[f.id]}
              onChange={(next) => setFilters((v) => ({ ...v, [f.id]: next }))}
              testID={`collect-facet-${f.id}`}
            />
            {!open && all.length > shown.length ? <InlineButton label={`Show all (${all.length})`} onPress={() => setFacetsAll((v) => [...v, f.id])} /> : null}
            {open && all.length > 60 ? <ThemedText type="small" themeColor="textSecondary">{`${all.length - 60} more not shown.`}</ThemedText> : null}
          </Field>
        );
      })}
      <Field label="Show">
        {/* The other games' catalogues carry no full-art flag; the switch would empty the result. */}
        {secondary ? null : <ToggleRow label="Full art only" value={filters.fullArt} onChange={() => setFilters((v) => ({ ...v, fullArt: !v.fullArt }))} testID="collect-full-art" />}
        <ToggleRow label={heroOnlyLabel(game)} value={filters.pokemonOnly} onChange={() => setFilters((v) => ({ ...v, pokemonOnly: !v.pokemonOnly }))} testID="collect-pokemon-only" />
      </Field>
      {ownedIds ? (
        <Field label="Owned">
          <Segmented<(typeof OWNED_FILTERS)[number]['id']> value={filters.owned} options={OWNED_FILTERS.map((o) => ({ value: o.id, label: o.label }))} onChange={(o) => setFilters((v) => ({ ...v, owned: o }))} testID="collect-owned-filter" />
        </Field>
      ) : null}
    </ModalShell>
  ) : unfiltered && facets ? (
    <DialogCard visible={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filters" maxWidth={560}>
      <View style={styles.m5Sheet} testID="collect-filters">
        {facetsFor(game).filter((f) => (needs === 'set' ? f.id !== 'series' && f.id !== 'sets' : true)).map((f) => (
          <View key={f.id} style={styles.m5Facet} testID={`collect-facet-${f.id}`}>
            <Text style={styles.m5FacetHead}>{filters[f.id].length ? `${f.label} · ${filters[f.id].length}` : f.label}</Text>
            <View style={styles.facetBox}>
              {facets[f.id].length === 0 ? <ThemedText type="small" themeColor="textSecondary">Nothing to pick here.</ThemedText> : null}
              {facets[f.id].slice(0, 60).map((o) => {
                const on = filters[f.id].includes(o.id);
                return (
                  <Pressable key={o.id} onPress={() => toggleFacet(f.id, o.id)} style={[styles.sortChip, styles.m5Chip, on && styles.sortChipOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                    <ThemedText type="small" style={[styles.sortText, styles.m5ChipText, on && styles.sortTextOn]}>{`${o.label} ${o.count}`}</ThemedText>
                  </Pressable>
                );
              })}
              {facets[f.id].length > 60 ? <ThemedText type="small" themeColor="textSecondary">{`${facets[f.id].length - 60} more not shown.`}</ThemedText> : null}
            </View>
          </View>
        ))}
        <View style={styles.m5Facet}>
          <Text style={styles.m5FacetHead}>Show</Text>
          {/* The other games' catalogues carry no full-art flag; the switch would empty the result. */}
          {secondary ? null : <Check on={filters.fullArt} onPress={() => setFilters((v) => ({ ...v, fullArt: !v.fullArt }))} testID="collect-full-art">Full art only</Check>}
          <Check on={filters.pokemonOnly} onPress={() => setFilters((v) => ({ ...v, pokemonOnly: !v.pokemonOnly }))} testID="collect-pokemon-only">{heroOnlyLabel(game)}</Check>
        </View>
        {ownedIds ? (
          <View style={styles.m5Facet} testID="collect-owned-filter">
            <Text style={styles.m5FacetHead}>Owned</Text>
            <Seg tall options={OWNED_FILTERS} value={filters.owned} onChange={(o) => setFilters((v) => ({ ...v, owned: o }))} />
          </View>
        ) : null}
        <View style={styles.m5SheetActions}>
          <Pressable onPress={() => { setFilters(NO_FILTERS); setOpenFacet(null); }} disabled={!activeFilters} accessibilityRole="button" testID="collect-clear-filters" style={[styles.m5DirBtn, !activeFilters && styles.dim]}>
            <Text style={styles.m5DirText}>Clear all</Text>
          </Pressable>
          <Pressable onPress={() => setFiltersOpen(false)} accessibilityRole="button" testID="collect-filters-done" style={styles.m5DoneBtn}>
            <Text style={styles.m5DoneText}>{result ? `Show ${result.pockets.length} cards` : 'Done'}</Text>
          </Pressable>
        </View>
      </View>
    </DialogCard>
  ) : null;
  const pagesControlEl = (
    <>
      <View style={styles.m5Row}>
        {/* Pages and pocket size side by side: each a dropdown whose rows carry their blurb. */}
        <DropdownSelect
          label="Layout"
          value={pageChoice}
          options={(secondary ? PAGE_OPTIONS.filter((o) => o.id !== 'curate') : PAGE_OPTIONS).map((o) => ({ id: o.id, label: o.label, hint: o.blurb }))}
          onChange={pickPages}
          testID="collect-pages-select"
          minWidth={190}
        />
        <DropdownSelect
          label="Pocket size"
          value={shapeId}
          options={shapeOptions.map((o) => ({ id: o.id, label: o.label, hint: o.disabled ? 'Plain pages only' : undefined }))}
          onChange={pickShape}
          testID="collect-shape-select"
          minWidth={190}
        />
        {secondary || !artViewBeta ? null : (
          <DropdownSelect label="Cards show" value={artWindow} options={ART_WINDOWS.map((o) => ({ id: o.id, label: o.label, hint: o.blurb }))} onChange={setArtWindow} testID="collect-art-window" minWidth={170} />
        )}
      </View>
      <ThemedText type="small" themeColor="textSecondary" style={styles.m5Blurb} testID="collect-pages-blurb">{PAGE_OPTIONS.find((o) => o.id === pageChoice)?.blurb}</ThemedText>
      {roomForArt ? (
        <Check on={fillArt} onPress={() => setFillArt((v) => !v)} testID="collect-fill-art">{fanArt ? 'Fill the art panels with fan art.' : 'Fill the art panels with stock photos.'}</Check>
      ) : null}
      {isAdmin && fillArt && roomForArt ? (
        <View style={styles.adminBox} testID="collect-admin-fill-source">
          <ThemedText type="small" themeColor="textSecondary">Admin test: where the art comes from.</ThemedText>
          <Seg tall options={ART_FILL_SOURCES} value={fillSource} onChange={setFillSource} />
        </View>
      ) : null}
    </>
  );
  const printBtnEl = artWindow === 'off' ? (
      <Pressable onPress={() => void printFree()} disabled={printing} style={[styles.btn, styles.btnOutline, printing && styles.dim]} accessibilityRole="button" testID="collect-print">
        {printing ? <ActivityIndicator size="small" color={Palette.accent} /> : null}
        <ThemedText type="smallBold" style={styles.btnOutlineText}>{printing ? 'Building the PDF…' : 'Print placeholders, free'}</ThemedText>
      </Pressable>
    ) : null;

  const cell = wide ? 96 : Math.floor((Math.min(width, MaxContentWidthDoc) - Spacing.four * 2 - Spacing.one * 2) / 3) - 2;

  if (SET_PREVIEW) {
    // MIC-045 M4: the same choices as numbered steps, the pockets drawn live on the right
    // (under the steps on a narrow screen). Every handler, gate and build is today's.
    const twoCol = width >= 1000;
    const kindOpts = kindOptionsFor(game);
    // MIC-095: on Pokémon the first choice is the subject alone; the set's depth moved to its own step.
    const whatOpts = game === 'pokemon' ? COLLECT_WHAT.map((w) => ({ id: kindOf(w.id, level), label: w.label, blurb: w.blurb })) : kindOpts;
    const levelOpts = COLLECT_LEVELS.map((l) => ({ id: l.id, label: counts ? `${l.label} · ${counts[l.id].toLocaleString('en-US')}` : l.label }));
    const kindLabel = kindOpts.find((k) => k.id === kind)?.label ?? '';
    const perRow = leftW >= 440 ? 5 : 3;
    const tileWidth = leftW ? Math.max(80, Math.floor((leftW - Spacing.two * (perRow - 1)) / perRow)) : 88;
    const catalogGated = guestGated && !catalog;
    const busy = (loading && !catalog) || (secondary && !catalog) || (wantPrices && !priced) || (wantCameos && !cameoReady);
    const langLabel = LANGS.find((l) => l.id === lang)?.label ?? '';
    const previewTitle = (kind === 'complete' || kind === 'master') && set ? `${set.name} · ${kindLabel}` : title || kindLabel;
    const previewMeta = result
      ? `${result.pockets.length} pockets · ${pages} ${pages === 1 ? 'page' : 'pages'} of ${shape.rows}×${shape.cols}${secondary ? '' : ` · ${langLabel}`}`
      : '';
    const previewEmpty = catalogGated
      ? 'Create a free account and the binder builds here as you pick.'
      : result
        ? 'Nothing matched. Try another name.'
        : needs === 'set' ? 'Pick a set and its pockets fill in here.' : 'Pick a name and its pockets fill in here.';
    const stepThree = needs === 'set' ? 'Set' : needs === 'series' ? 'Series' : needs === 'pokemon' ? 'Pokémon' : needs === 'character' ? kindLabel.replace(/^One /, '') : 'Which print';
    // THE GATE, ON THE BUTTON: a guest whose catalogue never loads gets today's note when they
    // press it; everyone else goes through makeBinder's own gates unchanged.
    const pressBuild = () => {
      if (catalogGated && !result) {
        setNote('Create a free account to build.');
        return;
      }
      void makeBinder();
    };
    const buildDisabled = building || (!catalogGated && (!result || !result.pockets.length));
    const step = (n: number) => (GAME_OPTIONS.length > 1 ? n : n - 1);

    return (
      <PageShell maxWidth={MaxContentWidthWide} back={false} footer={false} keyboardShouldPersistTaps="handled">
        <View style={[styles.m4Wrap, twoCol && styles.m4WrapWide]}>
          <View style={[styles.m4Left, twoCol && styles.m4LeftWide]} onLayout={(e) => setLeftW(Math.round(e.nativeEvent.layout.width))}>
            <View style={styles.m4Hero}>
              <ThemedText type="small" style={styles.eyebrow}>COLLECTOR BINDERS · BETA</ThemedText>
              <ThemedText type="subtitle">Ask for a set, get the binder</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {twoCol ? 'Pick a set. The binder builds on the right as you go.' : 'Pick a set. The binder builds below as you go.'}
              </ThemedText>
            </View>

            {GAME_OPTIONS.length > 1 ? (
              <View>
                <StepHead n={1}>Game</StepHead>
                {/* MIC-058: one of eight games, so a dropdown, not two rows of chips. */}
                <DropdownSelect label="Game" caption={false} value={game} options={GAME_OPTIONS} onChange={pickGame} testID="collect-game" minWidth={220} />
                {secondary && !catalog ? <ThemedText type="small" themeColor="textSecondary" style={styles.m4Hint}>Loading {gameLabel(game)}…</ThemedText> : null}
              </View>
            ) : null}

            <View>
              <StepHead n={step(2)}>{game === 'pokemon' ? 'What to collect' : 'What kind of binder'}</StepHead>
              <KindTiles options={whatOpts} value={kind} onChange={pickKind} tileWidth={tileWidth} />
              <ThemedText type="small" themeColor="textSecondary" style={styles.m4Hint} testID="collect-what-blurb">{whatOpts.find((k) => k.id === kind)?.blurb}</ThemedText>
            </View>

            <View style={styles.m4Step}>
              <StepHead n={step(3)}>{stepThree}</StepHead>
              {needs === 'none' ? (
                <Seg tall options={DEX_PICKS} value={dexPick} onChange={setDexPick} />
              ) : needs === 'series' ? (
                seriesHere.length && seriesPick ? (
                  <DropdownSelect label="Series" caption={false} value={seriesPick} options={seriesHere} onChange={setSeriesId} testID="collect-series" minWidth={240} />
                ) : null
              ) : needs === 'set' && set ? (
                <Pressable onPress={() => { setSet(null); setQuery(''); setNote(null); }} style={styles.m4Field} accessibilityRole="button" accessibilityLabel={`${set.name}, ${set.cardCount} cards. Tap to pick another set.`} testID="collect-set-picked">
                  <View style={styles.m4Pill}><ThemedText type="smallBold" style={styles.m4PillText} numberOfLines={1}>{`${set.name} · ${set.code}`}</ThemedText></View>
                  <ThemedText type="small" themeColor="textSecondary">{`${set.cardCount} cards`}</ThemedText>
                </Pressable>
              ) : (
                <>
                  {subjectChipsEl}
                  <View style={styles.askRow}>{askInputEl}</View>
                </>
              )}
              {noSetMatch && !set ? (
                <ThemedText type="small" style={styles.note} testID="collect-set-none">
                  {`No set matches. Try its code${exampleSet ? `, like ${exampleSet.code}` : ''}.`}
                </ThemedText>
              ) : null}
              {hitsEl}
              {pokemonPagesEl}
              <View style={styles.m4Options}>
                {!secondary ? <Seg tall options={LANGS} value={lang} onChange={(l) => { setLang(l); setSet(null); if (needs === 'set') setQuery(''); }} /> : null}
                {(needs === 'set' || needs === 'series') && !secondary ? (
                  <View style={styles.m4Check}>
                    <Check on={secrets} onPress={() => setSecrets((v) => !v)} testID="collect-secrets">Secret rares</Check>
                  </View>
                ) : null}
              </View>
              {kind === 'master' && game !== 'pokemon' ? <Seg tall options={REVERSE} value={reverse} onChange={setReverse} /> : null}
              {needs === 'pokemon' ? (
                <Check on={cameos} onPress={() => setCameos((v) => !v)} testID="collect-cameos">Add cameo cards: this Pokémon inside other cards.</Check>
              ) : null}
              {newPageEl}
              {sortControlEl}
              {filtersSheetEl}
              {perSpecies.length > 1 ? (
                <ThemedText type="small" themeColor="textSecondary">{perSpecies.map((s) => `${s.count} ${s.species}`).join(' · ')}</ThemedText>
              ) : null}
              {/* No plan wording to a guest. */}
              {isSignedIn && wantCameos && cameoHits?.clamped ? (
                <ThemedText type="small" themeColor="textSecondary">Free plans get the top cameos only. PRO gets all.</ThemedText>
              ) : null}
              {busy ? <ActivityIndicator style={styles.loading} /> : null}
            </View>

            {levelOn ? (
              <View style={styles.m4Step} testID="collect-level">
                <StepHead n={step(4)}>How complete</StepHead>
                <Seg tall options={levelOpts} value={level} onChange={pickLevel} />
                <ThemedText type="small" themeColor="textSecondary" testID="collect-level-blurb">{COLLECT_LEVELS.find((l) => l.id === level)?.blurb}</ThemedText>
                {level === 'master' ? <Seg tall options={REVERSE} value={reverse} onChange={setReverse} /> : null}
              </View>
            ) : null}

            {result && result.pockets.length ? (
              <View style={styles.m4Step}>
                <StepHead n={step(levelOn ? 5 : 4)}>Pages</StepHead>
                {pagesControlEl}
              </View>
            ) : null}

            <View style={styles.m4Build}>
              <Pressable onPress={pressBuild} disabled={buildDisabled} style={[styles.m4BuildBtn, buildDisabled && styles.dim]} accessibilityRole="button" accessibilityState={{ disabled: buildDisabled, busy: building }} testID="collect-make">
                {building ? <ActivityIndicator size="small" color={Palette.accentText} /> : null}
                <ThemedText type="smallBold" style={styles.m4BuildText}>{building ? (curate ? 'Curating the pages…' : 'Building…') : 'Build this binder'}</ThemedText>
              </Pressable>
              {/* MIC-058: Print sits beside Build, one row instead of two. */}
              {result && result.pockets.length ? printBtnEl : null}
              {!isSignedIn ? (
                <ThemedText type="small" themeColor="textSecondary" style={styles.m4BuildSide}>Free account needed to keep it.</ThemedText>
              ) : null}
            </View>
            {result && result.pockets.length ? (
              <View style={styles.m4After}>
                <ThemedText type="small" themeColor="textSecondary">
                  {artWindow === 'off'
                    ? 'Free print: placeholders only. Your binder prints like any other.'
                    : `Mats print from the binder: Print, then ${artWindow} mats are on. One unlock covers the binder.`}
                </ThemedText>
              </View>
            ) : null}
            {note ? <ThemedText type="small" style={styles.note} testID="collect-note">{note}</ThemedText> : null}
          </View>

          <View style={[styles.m4Right, twoCol && styles.m4RightWide]} onLayout={(e) => setPreviewW(Math.round(e.nativeEvent.layout.width))}>
            <SetPreviewPanel
              title={previewTitle}
              meta={previewMeta}
              pockets={result && result.pockets.length ? result.pockets : null}
              shape={shape}
              cardOf={(id) => catalog?.getCard(id)}
              owned={isSignedIn ? ownedIds ?? null : null}
              priceOf={(id, finish) => (finish ? priced?.[id]?.variants?.[finish] : undefined) ?? priced?.[id]?.cur}
              width={previewW || Math.min(width, 640)}
              empty={previewEmpty}
              busy={busy}
              scope={(kind === 'complete' || kind === 'master') && set ? 'set' : 'binder'}
              fill={twoCol}
              groups={split ? groupSizes : null}
              artWindow={previewMats && artWindow !== 'off'}
              mat={artMat}
            />
          </View>
        </View>
      </PageShell>
    );
  }

  return (
    // THE SHARED FRAME (MIC-017, layout only). It had no way back before, and still has none.
    <PageShell maxWidth={MaxContentWidthDoc} back={false} footer={false} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>
          <View style={styles.hero}>
            <ThemedText type="small" style={styles.eyebrow}>COLLECTOR BINDERS (BETA)</ThemedText>
            <ThemedText type="subtitle" style={styles.h1}>Ask for a set, get the binder</ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.lead}>
              Print the placeholders free, or make it your binder. Sign in first.
            </ThemedText>
          </View>

          <View style={styles.panel}>
            {GAME_OPTIONS.length > 1 ? (
              <Seg tall
                wrap
                options={GAME_OPTIONS}
                value={game}
                onChange={pickGame}
              />
            ) : null}
            {secondary && !catalog ? <ThemedText type="small" themeColor="textSecondary">Loading {gameLabel(game)}…</ThemedText> : null}
            <Seg tall options={kindOptionsFor(game)} value={kind} wrap onChange={pickKind} />
            <ThemedText type="small" themeColor="textSecondary">{kindOptionsFor(game).find((k) => k.id === kind)?.blurb}</ThemedText>
            {!secondary ? <Seg tall options={LANGS} value={lang} onChange={(l) => { setLang(l); setSet(null); if (needs === 'set') setQuery(''); }} /> : null}

            {subjectChipsEl}
            {needs !== 'none' ? (
              <View style={styles.askRow}>
                {askInputEl}
              </View>
            ) : (
              <Seg tall options={DEX_PICKS} value={dexPick} onChange={setDexPick} />
            )}
            {needs === 'set' && !secondary ? (
              <Check on={secrets} onPress={() => setSecrets((v) => !v)} testID="collect-secrets">Include secret rares, numbered past the set total.</Check>
            ) : null}
            {kind === 'master' ? <Seg tall options={REVERSE} value={reverse} onChange={setReverse} /> : null}
            {sortRowEl}
            {needs === 'pokemon' ? (
              <Check on={cameos} onPress={() => setCameos((v) => !v)} testID="collect-cameos">Add cameo cards: this Pokémon inside other cards.</Check>
            ) : null}
            {newPageEl}
            {filtersEl}
            {guestGated ? (
              <ThemedText type="small" style={styles.note}>Create a free account to build. Guests see nothing here.</ThemedText>
            ) : null}
            {(loading && !catalog) || (wantPrices && !priced) || (wantCameos && !cameoReady) ? <ActivityIndicator style={styles.loading} /> : null}
            {noSetMatch && !set ? (
              <ThemedText type="small" style={styles.note} testID="collect-set-none">
                {`No set matches. Try its code${exampleSet ? `, like ${exampleSet.code}` : ''}.`}
              </ThemedText>
            ) : null}
            {hitsEl}
            {pokemonPagesEl}
          </View>

          {result ? (
            <View style={styles.panel} testID="collect-result">
              <ThemedText type="subtitle">{title}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {`${result.pockets.length} pockets · ${pages} ${pages === 1 ? 'page' : 'pages'}`}
                {activeFilters && unfiltered ? ` · of ${unfiltered.pockets.length}` : ''}
                {owned != null ? ` · you own ${owned}` : ''}
                {cameoCount ? ` · ${cameoCount} cameos` : ''}
                {result.missing.length ? ` · ${result.missing.length} Pokémon have no card` : ''}
              </ThemedText>
              {SET_BUILD && (kind === 'complete' || kind === 'master') && set && catalog && result.pockets.length ? (
                <SetBuildView
                  pockets={result.pockets}
                  cardOf={(id) => catalog.getCard(id)}
                  owned={ownedIds ?? null}
                  priceOf={(id, finish) => (finish ? priced?.[id]?.variants?.[finish] : undefined) ?? priced?.[id]?.cur}
                  width={Math.max(260, Math.min(width, 900) - 64)}
                />
              ) : null}
              {perSpecies.length > 1 ? (
                <ThemedText type="small" themeColor="textSecondary">{perSpecies.map((s) => `${s.count} ${s.species}`).join(' · ')}</ThemedText>
              ) : null}
              {wantCameos && cameoHits?.clamped ? (
                <ThemedText type="small" themeColor="textSecondary">Free plans get the top cameos only. PRO gets all.</ThemedText>
              ) : null}
              {result.pockets.length === 0 ? (
                <ThemedText type="small" themeColor="textSecondary">Nothing matched. Try another name.</ThemedText>
              ) : (
                <View style={styles.preview}>
                  {(showAll ? result.pockets : result.pockets.slice(0, PREVIEW)).map((p, i) => (
                    <View key={`${p.cardId}-${i}`} style={[styles.previewCell, { width: cell, height: Math.round(cell * 1.396) }]}>
                      <Image source={{ uri: cardThumbUrl(p.cardId, 245) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} />
                      {p.finish || p.cameo ? (
                        <View style={styles.reverse}><ThemedText type="small" style={styles.reverseText}>{p.finish ? 'R' : 'C'}</ThemedText></View>
                      ) : null}
                      {ownedIds?.has(p.cardId) ? <View style={styles.ownedDot} /> : null}
                    </View>
                  ))}
                  {result.pockets.length > PREVIEW ? (
                    <Pressable onPress={() => setShowAll((v) => !v)} accessibilityRole="button" style={styles.more} testID="collect-show-all">
                      <ThemedText type="smallBold" style={styles.moreText}>{showAll ? 'Show fewer' : `Show all ${result.pockets.length}`}</ThemedText>
                    </Pressable>
                  ) : null}
                </View>
              )}

              {result.pockets.length > 0 ? (
                <>
                  {pageOptsEl}
                  <View style={styles.actions}>
                    {printBtnEl}
                    <Pressable onPress={() => void makeBinder()} disabled={building} style={[styles.btn, styles.btnPrimary, building && styles.dim]} accessibilityRole="button" testID="collect-make">
                      {building ? <ActivityIndicator size="small" color={Palette.accentText} /> : null}
                      <ThemedText type="smallBold" style={styles.btnPrimaryText}>{building ? (curate ? 'Curating the pages…' : 'Building…') : 'Make it a binder'}</ThemedText>
                    </Pressable>
                  </View>
                  <ThemedText type="small" themeColor="textSecondary">
                    {artWindow === 'off'
                      ? 'Free print: placeholders only. Your binder prints like any other.'
                      : `Mats print from the binder: Print, then ${artWindow} mats are on. One unlock covers the binder.`}
                  </ThemedText>
                </>
              ) : null}
              {note ? <ThemedText type="small" style={styles.note}>{note}</ThemedText> : null}
            </View>
          ) : null}
        </View>
    </PageShell>
  );
}

/** A labelled tick box. The label is the whole target. */
function Check({ on, onPress, testID, children }: { on: boolean; onPress: () => void; testID: string; children: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="switch" accessibilityState={{ checked: on }} style={styles.toggleRow} hitSlop={4} testID={testID}>
      <View style={[styles.box, on && styles.boxOn]}>{on ? <ThemedText type="small" style={styles.tick}>✓</ThemedText> : null}</View>
      <ThemedText type="small" themeColor="textSecondary" style={styles.toggleText}>{children}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The shell sets the column's width and padding; the page keeps its spacing and the phone menu's room.
  column: { gap: Spacing.three, paddingBottom: BottomTabInset },
  hero: { gap: Spacing.one, alignItems: 'center' },
  eyebrow: { letterSpacing: 2, color: Palette.accent, fontWeight: Weight.bold },
  h1: { textAlign: 'center' },
  lead: { textAlign: 'center', maxWidth: 460 },
  panel: { borderWidth: 1, borderColor: Palette.hairline, borderRadius: Radius.control, padding: Spacing.three, gap: Spacing.two, width: '100%', maxWidth: 640, alignSelf: 'center' },
  askRow: { flexDirection: 'row', gap: Spacing.two },
  input: { flex: 1, borderWidth: 1, borderColor: Palette.hairline, borderRadius: Radius.control, paddingVertical: Spacing.two, paddingHorizontal: Spacing.two, color: Palette.ink, fontSize: FontSize.body },
  loading: { alignSelf: 'flex-start' },
  hits: { gap: Spacing.one },
  subjectChips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginBottom: Spacing.two },
  subjectChip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingLeft: 14, paddingRight: 12, borderRadius: Radius.pill, backgroundColor: Palette.accentSoft, borderWidth: 1, borderColor: Palette.accent },
  subjectChipText: { color: Palette.ink, maxWidth: 180 },
  pokemonLinks: { flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.three },
  // One line, 44 px tall: the line height is the tap height.
  pokemonLink: { color: Palette.accent, fontSize: 14, lineHeight: 44, fontWeight: Weight.semibold },
  subjectChipX: { color: Palette.accent, fontSize: 18, lineHeight: 20 },
  hit: { paddingVertical: Spacing.one, paddingHorizontal: Spacing.two, borderRadius: Radius.control, backgroundColor: Palette.panel },
  preview: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one, alignItems: 'center' },
  previewCell: { borderRadius: 6, overflow: 'hidden', backgroundColor: Palette.panel },
  reverse: { position: 'absolute', right: 3, top: 3, backgroundColor: '#1f1f24', borderRadius: 999, paddingHorizontal: 5, paddingVertical: 1 },
  reverseText: { color: '#fff', fontWeight: Weight.bold, fontSize: 10, lineHeight: 12 },
  ownedDot: { position: 'absolute', left: 3, top: 3, width: 10, height: 10, borderRadius: 5, backgroundColor: '#2e9e5b', borderWidth: 1, borderColor: '#fff' },
  sortRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.one },
  facetBox: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one, padding: Spacing.two, borderRadius: Radius.control, backgroundColor: Palette.panel },
  // 44 pt touch height (MIC-020, 2026-11-08): the sort, filter and facet chips were 30 tall.
  sortChip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: Radius.pill, backgroundColor: Palette.panel },
  sortChipOn: { backgroundColor: Palette.accent },
  sortText: { color: Palette.muted },
  sortTextOn: { color: Palette.accentText, fontWeight: Weight.semibold },
  more: { marginLeft: Spacing.one, paddingVertical: Spacing.one, paddingHorizontal: Spacing.two, borderRadius: Radius.control, borderWidth: 1, borderColor: Palette.hairlineStrong },
  moreText: { color: Palette.accent },
  adminBox: { gap: Spacing.two, padding: Spacing.two, borderRadius: Radius.control, borderWidth: 1, borderStyle: 'dashed', borderColor: Palette.accent },
  toggleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  box: { width: 18, height: 18, borderRadius: 4, borderWidth: 1, borderColor: Palette.hairlineStrong, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  boxOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  tick: { color: Palette.accentText, fontSize: 12, lineHeight: 14 },
  toggleText: { flex: 1, lineHeight: 18 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  btn: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.two, paddingHorizontal: Spacing.four, borderRadius: Radius.control },
  btnPrimary: { backgroundColor: Palette.accent },
  btnPrimaryText: { color: Palette.accentText },
  btnOutline: { borderWidth: 1, borderColor: Palette.accent },
  btnOutlineText: { color: Palette.accent },
  dim: { opacity: 0.6 },
  note: { color: Palette.accent },
  // MIC-045 M4 (setbinders-preview): steps on the left, the live preview on the right.
  m4Wrap: { gap: Spacing.four, paddingBottom: BottomTabInset },
  m4WrapWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 28 },
  m4Left: { gap: Spacing.three, width: '100%' },
  m4LeftWide: { width: 500, flexShrink: 0 },
  m4Right: { width: '100%' },
  // MIC-058: the preview stands as tall as the steps beside it, so the two sides start and end together.
  m4RightWide: { flex: 1, width: 'auto', minWidth: 0, alignSelf: 'stretch' },
  // MIC-058 controls.
  m5Row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: Spacing.three },
  m5FilterWrap: { gap: 4 },
  m5Caption: { fontSize: 13, fontWeight: '600', color: Palette.muted },
  m5DirBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: Palette.hairlineStrong, backgroundColor: Palette.surface },
  m5DirText: { fontSize: 15, fontWeight: '600', color: Palette.ink },
  m5FilterBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: Palette.hairlineStrong, backgroundColor: Palette.surface },
  m5FilterBtnOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  m5FilterText: { fontSize: 15, fontWeight: '600', color: Palette.ink },
  m5FilterTextOn: { color: Palette.accentText },
  m5Sheet: { gap: Spacing.three },
  m5Facet: { gap: Spacing.one },
  m5FacetHead: { fontSize: 13, fontWeight: '700', letterSpacing: 0.5, color: Palette.ink, textTransform: 'uppercase' },
  m5Chip: { minHeight: 44, borderWidth: 1, borderColor: Palette.hairlineStrong, backgroundColor: Palette.surface },
  m5ChipText: { fontSize: 13 },
  m5SheetActions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.two, marginTop: Spacing.two },
  m5DoneBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 18, borderRadius: Radius.pill, backgroundColor: Palette.accent },
  m5DoneText: { fontSize: 15, fontWeight: '700', color: Palette.accentText },
  m5Blurb: { fontSize: 13 },
  m4Hero: { gap: Spacing.one },
  m4Hint: { marginTop: Spacing.one },
  m4Step: { gap: Spacing.two },
  m4Field: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderWidth: 1, borderColor: Palette.accent, borderRadius: Radius.control, paddingHorizontal: Spacing.two },
  m4Pill: { flexShrink: 1, backgroundColor: Palette.accentSoft, borderRadius: Radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  m4PillText: { color: Palette.accent },
  m4Options: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.three },
  m4Check: { justifyContent: 'center' },
  m4Build: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14, marginTop: Spacing.two },
  m4BuildBtn: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: 28, borderRadius: Radius.pill, backgroundColor: Palette.accent },
  m4BuildText: { color: Palette.accentText, fontSize: FontSize.md },
  m4BuildSide: { flexShrink: 1, lineHeight: 17 },
  m4After: { gap: Spacing.two },
});
