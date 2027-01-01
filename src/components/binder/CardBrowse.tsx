/**
 * The shared in-app card browse. Both entry points — the home "Browse all cards" section and the
 * "Edit pocket" card picker — render this so they stay visually and behaviourally identical; the
 * common `CatalogBrowser` configuration (footer, card + art tile sizing) lives here only.
 *
 * Tune the size of every browse in one place via the two constants below.
 *
 * Context-specific bits are props: `catalog` (required), `onPickCard` (omit on home, where there's
 * no pocket to place into — defaults to a no-op), and `selectedCardId` (the pocket's current card,
 * for the selected highlight). To reset browse state (e.g. per pocket) pass a React `key` on the
 * element — it remounts this wrapper and the browser inside it.
 */
import { useRouter, type Href } from 'expo-router';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Image, Modal, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type View as ViewType } from 'react-native';

import { browseState, CatalogBrowser, parseQuery, searchCards, sendBrowseCommand, setColorUrl, type BrowseFeature, type CardAction, type CardActionsFactory, type CardLanguage, type CardSize } from 'tcgscan-browse';

import { Breakpoints } from '@/constants/theme';
import { browseLayout } from '@/lib/browseLayout';
import { rollUntilFound } from '@/data/themeDice';
import { trackSimilarWordsSearched, track } from '@/lib/analytics';
import { ColorSearchSheet } from '@/components/ColorSearchSheet';
import { promoteArtCards } from '@/data/artRank';
import { nextDemoTheme } from '@/data/demoThemes';
import { runThemeDemo } from '@/data/themeDemo';
import { EnergyColorSheet } from '@/components/EnergyColorSheet';
import { searchesArtworkUnmetered } from '@/data/tiers';
import { useTier } from '@/hooks/use-tier';
import { useBinders } from '@/store/binders';
import type { Catalog, CatalogCard } from '@/lib/catalog';
import { useBrowseTheme } from '@/lib/browseTheme';
import { gameLabel, PICKER_GAMES, type GameId } from '@/lib/games';
import { browseUrl } from '@/lib/catalogConfig';
import { armEyedropper, cancelEyedropper, eyedropperArmed, pickWithEyedropper, subscribeEyedropper } from '@/lib/eyedropper';
import { loadOtherGameCatalog, loadOtherGameSimilar, otherGameAbsent, otherGameCatalog, otherGameCatalogFor, otherGameSimilar, otherGameVersion, subscribeOtherGame } from '@/lib/otherGame';
import { PUBLISHED_SECONDARY_GAMES } from '@/lib/otherGameKeys';
import { subscribeThemeGames, themeGame, themeGamesState } from '@/lib/themeGames';
import { flag } from '@/lib/flags';

import { addAllButtonLabel } from '@/data/addAll';
/**
 * Dev/QA override: append `?coldsearch` to the URL (web) to force the COLD path — the kit
 * searches via the server's search_cards RPC as if the catalog weren't loaded yet, so you can
 * test server search without racing the (fast, cached) catalog load. Off unless the param is set.
 */
const FORCE_COLD =
  Platform.OS === 'web' &&
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).has('coldsearch');

/** How many presses of the theme button before it also puts the offer up (see below). */
const DEMO_PRESSES_BEFORE_OFFER = 5;

/** Target card-thumbnail width (px) — larger ⇒ fewer, bigger cards (≈ binder size). */
export const CARD_BROWSE_TILE_WIDTH = 140;
/** MIC-017: with the hand on, "Add all" asks hand or page (HandOrPageSheet). */
const ADD_ALL_LABEL = flag('editor-hand') ? 'Add to hand or page' : undefined;
/** The selection panel's cards fill it (owner, 2026-11-11: "images scale up based on the number of cards"). */
const BIG_SELECTION = flag('editor-hand');
/** MIC-017 piece 5: the new browse header and layout ('dev' flag). */
const BROWSE_DOCK = flag('browse-dock');
/** MIC-086 ('dev'): the game menu is a popover and stays one; its rows and words come up to the house rules (44 / 15 / 13). */
const MODAL_SHELL = flag('modal-shell');
/**
 * MIC-137 ('art-match', dev only): Match a picture, on the web. Its sheet and lib/artMatch load with
 * import() on press, so a visitor without the flag downloads nothing new; without the flag every
 * prop and branch below is exactly as before.
 */
const ART_MATCH = flag('art-match') && Platform.OS === 'web';
type MatchPictureSheetType = typeof import('@/components/binder/MatchPictureSheet').MatchPictureSheet;
/** The hand's search (MIC-017 part 2): about two more cards per row in the side panel. */
export const CARD_BROWSE_TILE_WIDTH_DENSE = 96;
/** Series/set art tile height (px) — tall so the cover art (which fills the tile) reads big. */
export const CARD_BROWSE_TAX_TILE_HEIGHT = 250;

export function CardBrowse({
  catalog,
  onPickCard,
  onPickVUnion,
  onPickCards,
  onAddAllResults,
  pickCardsActions,
  selectedCardId,
  cardActions,
  moreCardActions,
  quickAction,
  initialSimilar,
  paletteSeed,
  languages,
  ownedIds,
  onSimilarLocked,
  onThemeLocked,
  touchControls = false,
  dense = false,
  cardSize,
  compactHeader: compactAsked = false,
  dock = false,
  dockExtra,
  resultsAsPages = false,
  onCardTap,
  openPicture = false,
}: {
  /** MIC-137 ('art-match'): open Match a picture as this browser mounts (the wizard's "A picture I love"). */
  openPicture?: boolean;
  /** A plain tile tap, before the card sheet; return true to take it (the card lab, MIC-080). The eyedropper wins while armed. */
  onCardTap?: (card: CatalogCard) => boolean;
  /** Smaller card tiles, more per row (MIC-017: the editor hand's search, desktop). */
  dense?: boolean;
  /** The S/M/L the browser opens at (the View toggle still changes it). Omit for the session size. */
  cardSize?: CardSize;
  /** Null while the catalog is still loading — CatalogBrowser then runs cold (server search). */
  catalog: Catalog | null;
  onPickCard?: (cardId: string, card?: CatalogCard) => void;
  /** Place an assembled V-UNION (Size=V-UNION group tiles). */
  onPickVUnion?: (pieces: readonly string[]) => void;
  /** Batch-place the multi-selected ids ("Add all to a binder"). */
  onPickCards?: (cardIds: string[], cards?: CatalogCard[], action?: number) => void;
  /** Several add buttons in the selection panel (the editor: "Add to hand" | "Add to page"); onPickCards gets the index. */
  pickCardsActions?: readonly string[];
  /** MIC-091: "Add all N cards to a binder" over a result; every match, in the order shown. */
  onAddAllResults?: (cardIds: string[], cards: CatalogCard[], total: number) => void;
  selectedCardId?: string;
  /** Per-card tap actions. When set, replaces the default "Place in pocket" sheet — home uses
   *  this to offer "Add to a binder…" instead of a functionless place. */
  cardActions?: CardActionsFactory;
  /** Verbs added to the kit's default card sheet (kit >= 0.9.84), e.g. Share picture (MIC-032). */
  moreCardActions?: CardActionsFactory;
  /** A one-tap pill in each tile's top-right corner that fires WITHOUT opening the action sheet.
   *  The picker uses it for quick-place: the sheet is a fine place to *learn* about a card, but
   *  paying its open/read/dismiss toll on every card turns filling a nine-pocket page into
   *  eighteen taps. Return undefined per card to omit the pill. */
  quickAction?: (card: CatalogCard) => CardAction | undefined;
  /** One-shot "find similar to all" seed run on mount (binder multi-select). Passed straight to
   *  CatalogBrowser as an explicit prop so it survives the per-pocket remount and isn't stolen by
   *  another mounted browser via the command bus. */
  initialSimilar?: string[];
  /**
   * One-shot "cards in this card's colours" seed (a pocket's Colors button). A fresh OBJECT each
   * press, so pressing it twice for the same card opens the sheet twice. Paid tiers get the
   * Tri-Color sheet with the card's palette on the bar; everyone else gets what the Tri-Color
   * button gives them, the energy colour sheet.
   */
  paletteSeed?: { cardId: string } | null;
  /** Constrain the browser (cards + series/set drill-down) to these printing languages; undefined
   *  = all. Passed straight to CatalogBrowser, which also auto-hides its language facet when one. */
  languages?: CardLanguage[];
  /** The user's owned-card ids (own ≥ 1) — lights up the collection overlays: tile checks, set
   *  completion %, and the Collection (have:) filter chip. Undefined for guests. */
  ownedIds?: ReadonlySet<string>;
  /** What to do when a free/guest user asks for a similarity search. Given by the surfaces that
   *  own a cap gate, so the refusal is the same dialog every other wall shows (named, once a day,
   *  with the trial); without it the fallback is the plans page, which is honest but colder. */
  onSimilarLocked?: () => void;
  /** A free or guest account typed a theme: / art: query the lock stripped. Show the offer. */
  /** The meter row's tap ("+N more matches") on a metered themed search. Default: the plans page. */
  onThemeLocked?: () => void;
  /** 44 pt controls in the kit's bars (the /browse page, MIC-020). */
  touchControls?: boolean;
  /** The compact header (MIC-017): game | Filters | View, Color | Theme 🎲, a fold handle. The wizard keeps the old one. */
  compactHeader?: boolean;
  /** MIC-017 piece 5: the phone's controls in a bar at the foot (kit 0.9.85; 'browse-dock' only). */
  dock?: boolean;
  /** A host control at the end of the dock's row (the menu on /browse). */
  dockExtra?: ReactNode;
  /** MIC-017 piece 5: results as 3x3 binder pages with divider tabs (kit 0.9.85; 'browse-dock' only). */
  resultsAsPages?: boolean;
}) {
  const { width } = useWindowDimensions();
  // App tokens → the kit's color contract, so the browser follows light/dark + variant
  // instead of falling back to the kit's built-in light look.
  const baseTheme = useBrowseTheme();
  // THE /browse PAGE'S CONTROLS AT 44 PT (MIC-020, 2026-11-08): the kit's language and size groups,
  // its feature row and Sort & filter were 24 to 30 pt on a phone. Only where the page asks: the
  // editor's picker keeps its snug controls (the editor is not part of this pass).
  const browseTheme = touchControls ? { ...baseTheme, controlHeight: 44 } : baseTheme;
  // Color search lives IN the browser (a "Color" toolbar button) so it's available on every surface
  // that uses this wrapper — the /browse page AND the binder card picker. Results are pushed back
  // into the browser as a result set (showCards), so filters / multi-select / actions all apply.
  //
  // The palette-based Tri-Color Search is a PAID (PRO/VIP) feature; free/guest users get the simple
  // energy-type search instead (with an upsell to tri-color). The gate is host-side — the kit stays
  // tier-agnostic and just fires onColorSearch; we branch on the tier here. This single site covers
  // both kit entry points (the Tri-Color button + the Color facet chip) on every surface.
  const { tier, isPaid, hasAdvancedSearch, hasFindSimilar, hasTcgscanPro, loading: tierUnknown } = useTier();
  // ONE FREE TASTE (store.taste, data/tastes). A lock here is a kit feature flag, so the taste is
  // taken in onLockedFeature below: the lock lifts in place and the next tap works.
  const { taste } = useBinders();
  // Whether this account already searches artwork unmetered: PRO and VIP (an active trial
  // included, since a trial resolves to the tier it grants) AND a paid TCGScan membership, which
  // the theme-search function honours from the shared ledger but which grants no michi tier at
  // all. The offer below is the only thing it gates.
  const unmetered = searchesArtworkUnmetered(tier, hasTcgscanPro);
  const [colorOpen, setColorOpen] = useState(false);
  /** The host's similarity seed this browser has already let through (see onLockedFeature). */
  const hostSeed = useRef<string[] | undefined>(undefined);
  /**
   * True while a tile tap should take the card's colours instead of placing it — READ FROM THE
   * STORE, because the React Compiler memoises a bare `eyedropperArmed()` call (it cannot know
   * module state moved) and the flag then never leaves `false`: onCardTap is never handed over
   * and every tile keeps opening the card sheet.
   */
  const armed = useSyncExternalStore(subscribeEyedropper, eyedropperArmed, eyedropperArmed);
  /**
   * THE MODE ENDS WITH THE SURFACE THAT OWNS IT. The colour sheet lives here, so if this browser
   * goes away (the picker closed) there is nothing left to reopen with the colour — a later pocket
   * tap would be swallowed and produce no visible result, which is worse than not being armed.
   * On a wide screen the dock stays mounted beside the binder, which is what makes tapping a
   * pocket work at all.
   */
  useEffect(() => () => cancelEyedropper(), []);
  /** The card the eyedropper last took, handed to the colour sheet as it reopens. */
  const [droppedCard, setDroppedCard] = useState<string | undefined>(undefined);
  /** The theme the button is offering right now; a new one is drawn after every press. */
  const [demoTheme, setDemoTheme] = useState(() => nextDemoTheme(null));
  // Read once per mount: a lab build may take it from ?ui= (lib/browseLayout).
  const [layoutChoice] = useState(browseLayout);
  // MIC-017 piece 5 ('browse-dock' dev flag): the compact header, theme dice and round-1 layout
  // (owner's picks, 2026-11-09) show only with the flag; everyone else keeps today's browser.
  const compactHeader = compactAsked && BROWSE_DOCK;
  // The dice is rolling (owner 2026-11-10: a button whose action takes a moment shows it and takes
  // no second press until the result is back).
  const [diceBusy, setDiceBusy] = useState(false);
  /**
   * PRESSING IT AGAIN AND AGAIN IS A QUESTION, and the answer is not only more pictures.
   *
   * Someone still pressing after five themes has understood that searching by artwork exists and
   * is working their way through a button because they do not know they can type one of their own.
   * So every fifth press ALSO raises the artwork wall - the same dialog the "+N more matches" row
   * raises, so an eligible member starts the free trial there and everyone meets one offer. The
   * search still runs; the offer is added to it, never instead of it.
   *
   * A ref, not state: it changes what a later press does and nothing on screen depends on it, so
   * re-rendering the browser to count would be a repaint for nobody.
   */
  const demoPresses = useRef(0);
  const [energyOpen, setEnergyOpen] = useState(false);
  // An eyedropper armed here points at THIS browser's colour sheet; once this browser is gone
  // (the phone's sheet closed) the arm would only swallow the next card tap, so it goes too.
  useEffect(() => () => cancelEyedropper(), []);
  // A palette seed from a pocket's Colors button, applied once per seed object. Adjusted during
  // render (not in an effect) so the sheet is up in the same commit the dock opens in, and held
  // until the tier is known: locking a subscriber out on an entitlement read that has not landed
  // is the mistake the similarity search already made once (see the note on tierUnknown below).
  const [appliedSeed, setAppliedSeed] = useState<{ cardId: string } | null>(null);
  if (paletteSeed && paletteSeed !== appliedSeed && !tierUnknown) {
    setAppliedSeed(paletteSeed);
    if (isPaid) {
      setDroppedCard(paletteSeed.cardId);
      setColorOpen(true);
    } else {
      setEnergyOpen(true);
    }
  }
  const router = useRouter();
  // "Advanced Search" (PRO/VIP) as the kit's feature locks. The kit enforces them — including
  // against typed `sort:value` / `>$100`, not just the chips — and calls back here for the upsell.
  // colorSearch is listed for completeness even though the swap below is what actually gates it.
  //
  // FIND SIMILAR is its own lock and its own tier (PRO, see TierLimits.findSimilar) — it happens
  // to line up with Advanced Search today, but they are sold as different things and the kit
  // stopped conflating them in 0.9.0. Locking it HERE is what covers both browser mounts: the
  // /browse page and the binder card picker, which supplies no action factory of its own and
  // would otherwise get the kit's ungated default sheet.
  //
  // NOTHING IS LOCKED WHILE THE TIER IS UNKNOWN. `useTier` answers 'guest' until the entitlement
  // read lands, and locking on that answer denies a paying subscriber their own feature on the
  // evidence of a query that has not come back yet. It bites HERE and almost nowhere else,
  // because the kit runs a handed-in `initialSimilar` search the moment this mounts — no human
  // delay to hide behind. A VIP opening Find similar from the binder with the cards dock closed
  // mounted this component and the search in the same frame and hit the PRO wall.
  //
  // Waiting costs a locked user nothing: the locks arrive a moment later, and the caps that
  // actually protect revenue are enforced server-side regardless of what this array says.
  /**
   * WHICH GAME THIS BROWSER IS SHOWING (lib/games — every game, unless `?multi-tcg=off`).
   *
   * One browser at a time, never two: `browseState` in the kit is a module singleton, so a second
   * mounted CatalogBrowser corrupts the first one's query and sort. Switching the chip swaps which
   * catalog this ONE browser holds, and its `key` remounts it so the previous game's query, filters
   * and scroll position do not carry over into a catalog that has never heard of them.
   */
  const [game, setGame] = useState<GameId>('pokemon');
  const [attempt, setAttempt] = useState(0);
  // Repaint when a secondary catalog finishes building (it is not the kit's catalog store).
  useSyncExternalStore(subscribeOtherGame, otherGameVersion, otherGameVersion);
  useEffect(() => {
    if (game !== 'pokemon') void loadOtherGameCatalog(game);
  }, [game, attempt]);
  /**
   * POINT COLOUR SEARCH AT THE GAME ON SCREEN. michi configures the kit ONCE, with Pokémon's
   * browseUrl, because the binder is Pokémon's — but the picker can browse another game entirely.
   * The kit derives its palette URL from browseUrl, so One Piece colour searches were reading
   * POKÉMON's blob, getting Pokémon ids, and having every one filtered away against the One Piece
   * catalog: "No color matches", from a game with 6,907 published palettes.
   *
   * Set before paint (useLayoutEffect-ish ordering is not needed: the sheet that reads it opens on
   * a tap, long after this runs) and reset to '' for Pokémon so its own default comes back. The
   * kit keys its colour index by URL, so flipping between games keeps both loaded.
   */
  useEffect(() => {
    const secondaryGame = PUBLISHED_SECONDARY_GAMES.find((g) => g.key === game);
    setColorUrl(secondaryGame ? `${browseUrl}/${secondaryGame.prefix}/color` : '');
  }, [game]);
  // Every game but Pokémon is a secondary source, browsed from its own published catalog.
  const secondary = game !== 'pokemon';
  /**
   * MIC-137 MATCH A PICTURE: under the flag, on the web, with Pokemon on screen. The sheet is a
   * component loaded on first press; `pictureShown` is the last picture result's thumbnail, the
   * chip beside the results that reopens the sheet with the same picture and no new read.
   */
  const pictureOn = ART_MATCH && game === 'pokemon';
  const [PictureSheet, setPictureSheet] = useState<MatchPictureSheetType | null>(null);
  const [pictureOpen, setPictureOpen] = useState<{ resume: boolean } | null>(null);
  const [pictureShown, setPictureShown] = useState<string | null>(null);
  const openPictureSheet = (resume: boolean) => {
    if (!pictureOn) return;
    // The colour sheet closes only once the sheet's code has arrived: a chunk that fails to load
    // (offline, or a deploy replaced it under an open page) leaves the colour sheet where it was
    // instead of closing it onto nothing.
    import('@/components/binder/MatchPictureSheet')
      .then((m) => {
        setColorOpen(false);
        setPictureSheet(() => m.MatchPictureSheet);
        setPictureOpen({ resume });
      })
      .catch(() => {
        console.warn('[match-picture] sheet failed to load');
      });
  };
  const openedPicture = useRef(false);
  useEffect(() => {
    if (!openPicture || !pictureOn || openedPicture.current) return;
    openedPicture.current = true;
    openPictureSheet(false);
    // Once, as the browser mounts with the wizard's ask.
  }, [openPicture, pictureOn]); // eslint-disable-line react-hooks/exhaustive-deps
  /**
   * DOES THIS GAME SEARCH ITS ARTWORK? The data project's registry says (lib/themeGames), one row
   * per game: games go live one at a time by flipping that row, with no deploy here. Read through
   * the store for the same React Compiler reason as the catalog below. Fails closed: no row, an
   * unreadable row or a failed read is a game without theme search, exactly as before.
   */
  const tg = useSyncExternalStore(subscribeThemeGames, () => themeGame(game), () => themeGame(game));
  const gameThemed = secondary && tg?.enabled === true;
  /**
   * POKEMON'S THEME TOOLBAR (All art / Full art / Windowed, type chips, Group by type). Pokemon has
   * no `themeServer`: its themed queries stay on `search_cards`, and the kit (0.9.29 `themeTools`)
   * adds the toolbar's `frame` / `tgroup` / `group` fields to them. The registry row's `tools` is
   * the switch (`publish_theme.ps1 -Game pokemon -Tools on|off`), NOT `enabled`: that one says
   * whether `theme_search` serves a game, and Pokemon never uses it. Fails closed like the rest:
   * no row, an unreadable row or a failed read is Pokemon without the toolbar, exactly as before.
   * Memoised on the registry row (a stable reference until re-read) so the prop does not churn.
   */
  const pokemonTools = useMemo(
    () => (!secondary && tg?.tools === true ? { typeLabel: tg.type_label, typeGroups: tg.type_groups } : undefined),
    [secondary, tg],
  );
  const themeGamesLoad = useSyncExternalStore(subscribeThemeGames, themeGamesState, themeGamesState);
  /**
   * A TYPED `theme:` ON A GAME WITHOUT THEME SEARCH is a gap in the game, not in the account, so it
   * gets a line under the game picker rather than the plans page: selling PRO to somebody who may
   * already hold it, for something PRO would not give them, is the app not knowing what it is
   * saying. Cleared on every game change (switchGame).
   */
  const [themeNote, setThemeNote] = useState(false);
  // READ THROUGH THE STORE, NOT CALLED BARE (2026-09-20). `otherGameCatalog(game)` reads module
  // state, and the React Compiler memoises a bare call on `game` alone: it cannot know the
  // catalog landed. The version subscription above re-rendered this component and the cached
  // `null` came straight back, so the picker said "loading" for ever over a catalog that had
  // built. Same trap as `eyedropperArmed()` further up; the snapshot IS the value here, so there
  // is nothing left to cache wrongly. A catalog or null is a stable reference, as a snapshot must be.
  const secondaryCatalog = useSyncExternalStore(
    subscribeOtherGame,
    () => (game === 'pokemon' ? null : otherGameCatalog(game)),
    () => (game === 'pokemon' ? null : otherGameCatalog(game)),
  );
  const activeCatalog = secondary ? secondaryCatalog : FORCE_COLD ? null : catalog;
  // The bucket said this game's catalog is not there (lib/otherGame `absent`): final for the
  // session, so "loading… (tap to retry)" would be a promise the tap cannot keep. Read through the
  // store for the same reason as the catalog above.
  const secondaryAbsent = useSyncExternalStore(
    subscribeOtherGame,
    () => game !== 'pokemon' && otherGameAbsent(game),
    () => game !== 'pokemon' && otherGameAbsent(game),
  );
  /**
   * THE KIT'S BROWSE STATE IS A MODULE SINGLETON (`browseState`), not component state, so a
   * remount re-reads the query, drill-down and facets the OTHER game left behind — a `key` change
   * cannot clear it. Cleared here, before the swap, so One Piece never opens on "charizard" inside
   * a set id it has never heard of.
   */
  const switchGame = (next: GameId) => {
    if (next === game) return;
    setThemeNote(false);
    setPictureShown(null);
    // The theme button offers a theme from the NEXT game's rotation (data/demoThemes).
    setDemoTheme(nextDemoTheme(null, next));
    Object.assign(browseState, {
      cardQuery: '',
      seriesId: null,
      setId: null,
      selection: {},
      sortSel: null,
      similarTo: null,
      similarCards: [],
      similarSteps: [],
    });
    setGame(next);
  };

  /**
   * FIND SIMILAR FOR A GAME WITH NO SERVER (2026-09-19). Pokémon's similarity is an RPC over the
   * data project's embeddings, and that table holds Pokémon alone, so a One Piece seed came back
   * empty from every entry point: the pocket's Similar button, "Find similar to all", and the
   * tile's own action, which was locked and answered a PAYING account with the PRO wall. The
   * neighbours exist, as the published graph Fill page already reads (lib/otherGame). This ranks
   * from that graph, puts the browser on the seed's game, and shows the result the way a colour
   * search does, as a result set filters and placement still apply to. Several seeds sum their
   * neighbours' scores, which is the static stand-in for the server's mean-embedding search.
   */
  const [pendingShow, setPendingShow] = useState<{ game: string; ids: string[]; label: string } | null>(null);
  const sentShow = useRef<object | null>(null);
  const showOtherGameSimilar = async (seedIds: string[]): Promise<void> => {
    let home = otherGameCatalogFor(seedIds[0]);
    if (!home) {
      await loadOtherGameCatalog();
      home = otherGameCatalogFor(seedIds[0]);
    }
    if (!home) return;
    await loadOtherGameSimilar(home.game);
    const score = new Map<string, number>();
    for (const seed of seedIds) {
      for (const n of otherGameSimilar(home.game, seed, 60)) {
        if (!seedIds.includes(n.id)) score.set(n.id, (score.get(n.id) ?? 0) + n.similarity);
      }
    }
    const ids = [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([id]) => id);
    const name = home.catalog.getCard(seedIds[0])?.name ?? 'this card';
    const label = ids.length === 0 ? `Nothing similar to ${name} yet` : seedIds.length > 1 ? `Similar to ${seedIds.length} cards` : `Similar to ${name}`;
    if (home.game !== game) switchGame(home.game as GameId);
    setPendingShow({ game: home.game, ids, label });
  };
  // Sent once the browser showing that game is the one mounted: a child's effects run before this
  // one, so the new browser is already listening, and the old one can no longer take the command.
  useEffect(() => {
    if (!pendingShow || pendingShow.game !== game || !activeCatalog || sentShow.current === pendingShow) return;
    sentShow.current = pendingShow;
    sendBrowseCommand({ type: 'showCards', ids: pendingShow.ids, label: pendingShow.label });
  }, [pendingShow, game, activeCatalog]);
  // A seed handed in from the binder (Similar, Find similar to all). With Pokémon's catalog loaded
  // and the first id absent from it, the seed is another game's: it is withheld from the kit,
  // whose RPC would answer with nothing, and ranked here instead.
  const seedIsOther = !!initialSimilar?.length && !!catalog && !catalog.getCard(initialSimilar[0]);
  const ranSeed = useRef<string[] | null>(null);
  useEffect(() => {
    if (!seedIsOther || !initialSimilar || ranSeed.current === initialSimilar) return;
    ranSeed.current = initialSimilar;
    void showOtherGameSimilar(initialSimilar);
    // showOtherGameSimilar is rebuilt every render and reads only what the seed needs.
  }, [seedIsOther, initialSimilar]); // eslint-disable-line react-hooks/exhaustive-deps
  // A secondary game's tile: the kit's own Find similar is the RPC this game has no server for, so
  // it is taken out of the sheet and this one put in its place, behind the same tier gate.
  const gameCardActions: CardActionsFactory | undefined = secondary
    ? (card, builtins) => {
        const base = cardActions ? cardActions(card, builtins) : ([builtins.viewSet, builtins.viewIllustrator].filter(Boolean) as CardAction[]);
        const mine: CardAction = {
          key: 'otherGameSimilar',
          label: '≈ Find similar',
          onPress: (c) => {
            if (!hasFindSimilar && !tierUnknown && !taste.pass('findSimilar', false, 'browser')) onSimilarLocked?.();
            else void showOtherGameSimilar([c.id]);
          },
        };
        return [...base.filter((a) => a !== builtins.findSimilar && a.key !== builtins.findSimilar?.key), mine];
      }
    : cardActions;

  const lockedFeatures = useMemo<BrowseFeature[] | undefined>(() => {
    if (tierUnknown && !secondary) return undefined;
    const locked: BrowseFeature[] = [];
    if (secondary) {
      /**
       * WHAT A SECONDARY GAME HAS NO DATA FOR, locked rather than left to fail quietly. Similarity
       * is a Pokémon-only server feature; artwork themes are served per game by the data project's
       * `theme_search`, and locked here only for a game its registry has not enabled.
       *
       * THE OLD LEAK STAYS CLOSED. The kit falls back to the server's `search_cards` RPC when a
       * query is themed or the catalog is missing, and that RPC only knows Pokémon, so another
       * game's themed search could silently return Pokémon cards. A themed game gets `themeServer`
       * below, and a browser holding one never calls `search_cards` at all (kit >= 0.9.28): its
       * themed queries go to `theme_search` for THIS game. An unthemed game keeps themeSearch
       * locked. Either way, with a warm secondary catalog the cold path is unreachable.
       */
      /**
       * COLOUR SEARCH IS NOT LOCKED ANY MORE for a game that publishes palettes: One Piece's blob
       * lives at browse/onepiece/color/*, and the kit derives its colour URL from the active
       * browse URL, so the picker searches the right game's art. (The kit's colour index is keyed
       * by that URL as of 0.9.18 — before that it answered One Piece queries out of Pokémon's
       * palettes.) A game whose blob is not published yet finds nothing rather than the wrong
       * game's cards, which is the failure we can live with.
       *
       * VALUE SORT AND PRICE FILTERS ARE NOT LOCKED ANY MORE EITHER (kit >= 0.9.24). They read the
       * kit's own price summary, and lib/catalogConfig now registers every secondary game's
       * summary into it, so the kit prices these cards itself instead of seeing $0. A paying
       * account could not sort One Piece or Lorcana by price at all before that.
       *
       * `findSimilar` stays locked: that one is an RPC this game has no server for.
       */
      locked.push(...(gameThemed ? [] : (['themeSearch'] as BrowseFeature[])), 'findSimilar', 'similarRefine');
      return locked;
    }
    if (!hasFindSimilar && !taste.active('findSimilar')) locked.push('findSimilar');
    if (!hasAdvancedSearch && !taste.active('advancedSearch')) locked.push('sortByValue', 'priceFilter', 'similarRefine', 'colorSearch');
    // THEME SEARCH IS NEVER LOCKED HERE (owner decision 2026-09-07). A locked theme: is stripped
    // by the kit before the query leaves the device, which is exactly what the server's meter
    // must not be bypassed by. Every tier runs any theme query; the data project hands a free or
    // guest caller the top few rows and the true total, and the kit draws the "+N more matches"
    // row under them. That row's tap comes back through onLockedFeature('themeSearch') below.
    return locked.length ? locked : undefined;
  }, [hasAdvancedSearch, hasFindSimilar, tierUnknown, secondary, gameThemed, taste]);
  // A phone, not merely a narrow window: at 375px this page spent 59% of the screen on chrome
  // before the first card, and every label on it is competing for the same row.
  const phone = width < Breakpoints.phone;

  // THE GAME IS ONE DROPDOWN (owner, 2026-10-25), not a row of chips: eight chips wrapped onto
  // three lines on a phone, and with the tray, the tabs, the search and its hints, the first card
  // sat below the fold. The dropdown rides the kit's Color / Theme row (featureRowLead), so the
  // game costs no line at all; the notes about a game still loading keep their own line.
  const gameMenu =
    PICKER_GAMES.length > 1 ? <GameMenu tall={touchControls} game={game} onPick={switchGame} border={browseTheme.border ?? '#e4e4e8'} ink={browseTheme.text ?? '#222'} panel={browseTheme.panel ?? '#fff'} accent={browseTheme.accent ?? '#3B82F6'} accentText={browseTheme.accentText ?? '#fff'} /> : null;
  const gameNotes = secondary && (!activeCatalog || (themeNote && !gameThemed));
  // MIC-137: the picture's thumbnail rides the Color / Theme row beside the game, no extra row
  // (and the dock's row when the browser is docked, below).
  const pictureChip =
    pictureOn && pictureShown ? (
      <Pressable
        onPress={() => openPictureSheet(true)}
        accessibilityRole="button"
        accessibilityLabel="Your picture. Change the match"
        testID="picture-results-chip"
        style={({ pressed }) => [styles.pictureChip, { borderColor: browseTheme.border ?? '#e4e4e8' }, pressed && styles.pictureChipPressed]}>
        <Image source={{ uri: pictureShown }} style={styles.pictureChipImg} resizeMode="cover" />
      </Pressable>
    ) : null;
  const featureLead = pictureChip ? (
    <View style={styles.leadRow}>
      {gameMenu}
      {pictureChip}
    </View>
  ) : gameMenu;

  return (
    <>
      {gameNotes ? (
        <View style={styles.gameRow}>
          {secondary && !activeCatalog ? (
            secondaryAbsent ? (
              <Text style={[styles.gameNote, styles.gameNoteLine, { color: browseTheme.subtext ?? '#888' }]}>
                {`${gameLabel(game)} isn't available yet.`}
              </Text>
            ) : (
              <Pressable style={styles.gameNoteLine} onPress={() => setAttempt((n) => n + 1)} accessibilityRole="button">
                <Text style={[styles.gameNote, { color: browseTheme.subtext ?? '#888' }]}>
                  {`loading ${gameLabel(game)}… (tap to retry)`}
                </Text>
              </Pressable>
            )
          ) : null}
          {secondary && themeNote && !gameThemed ? (
            <Text style={[styles.gameNote, styles.gameNoteLine, { color: browseTheme.subtext ?? '#888' }]}>
              {themeGamesLoad === 'loading'
                ? `Checking artwork search for ${gameLabel(game)}…`
                : `Artwork search isn't available for ${gameLabel(game)} yet.`}
            </Text>
          ) : null}
        </View>
      ) : null}
      {/*
        NOT MOUNTED COLD FOR A SECONDARY GAME. The kit treats a null catalog as "search the
        server", and that server (`search_cards`) only knows Pokémon — so mounting while another
        game's catalog is still building would answer its query with Pokémon cards and sets.
        `lockedFeatures` cannot close that door: the kit's cold path is `!warm || themedQuery`, and
        locking themeSearch only removes the second half. Withholding the mount removes the first.
      */}
      {secondary && !activeCatalog ? null : (
      <CatalogBrowser
        key={game}
        theme={browseTheme}
        featureRowLead={featureLead}
        catalog={activeCatalog}
        // A THEMED SECONDARY GAME searches its artwork on the data project's `theme_search`, for
        // this game only; the ids come back ranked and are mapped onto the catalog above. The
        // registry row names and colours the type chips, and `tools` decides the toolbar.
        themeServer={gameThemed && tg ? { game, typeLabel: tg.type_label, typeGroups: tg.type_groups, tools: tg.tools } : undefined}
        // POKEMON'S toolbar over `search_cards` (see `pokemonTools`); the kit ignores it beside a
        // `themeServer`, and a secondary game never gets it.
        themeTools={pokemonTools}
        selectedCardId={selectedCardId}
        onPickCard={onPickCard ?? (() => {})}
        onPickVUnion={onPickVUnion}
        onPickCards={onPickCards}
        onAddAllResults={onAddAllResults}
        // Kit 0.9.105: in the results row, in place of the count line, and that row's three
        // buttons in one secondary style (owner, 2026-12-21). The editor's button only says how
        // many, because it then asks hand or binder; /browse names the binder it opens.
        addAllInRow
        secondaryRow
        addAllLabel={(n, total, compact) => addAllButtonLabel(n, total, compact || !!pickCardsActions)}
        // The hand-or-page wording only where there is a hand (the editor); /browse says "Add to a binder" (owner, 2026-11-11).
        pickCardsLabel={pickCardsActions ? ADD_ALL_LABEL : 'Add to a binder'}
        pickCardsActions={onPickCards ? pickCardsActions : undefined}
        bigSelection={BIG_SELECTION}
        /**
         * WHILE THE DROPPER IS ARMED, A TILE IS A COLOUR, NOT A CARD.
         *
         * A plain tap is claimed above by `onCardTap`, so the sheet should not appear at all.
         * These two remain as the belt and braces: the quick pill is still a one-tap pick, and if
         * the sheet is reached some other way it offers only the colour. Placement is withheld
         * rather than listed beside it, because a sheet offering "place" during a colour pick is
         * offering to do the thing the person left this screen to avoid.
         */
        /**
         * A PLAIN TAP IS THE PICK (kit >= 0.9.21). Without this the tile opens the card sheet and
         * the colour is two taps behind a modal that covers the very grid you are picking from —
         * which is not an eyedropper, it is a menu.
         */
        onCardTap={armed ? (c: CatalogCard) => pickWithEyedropper(c.id) : onCardTap}
        moreCardActions={armed ? undefined : moreCardActions}
        cardActions={
          armed
            ? () => [{ key: 'eyedropper', label: '⌇ Take these colours', kind: 'primary' as const, onPress: (c: CatalogCard) => pickWithEyedropper(c.id) }]
            : gameCardActions
        }
        quickAction={
          armed
            ? () => ({ key: 'eyedropper', label: '⌇', onPress: (c: CatalogCard) => pickWithEyedropper(c.id) })
            : quickAction
        }
        initialSimilar={seedIsOther ? undefined : initialSimilar}
        languages={languages}
        ownedIds={ownedIds}
        lockedFeatures={lockedFeatures}
        // Value sort / price filters / similarity refine all route here when locked. Colour has
        // its own richer path (the tri-colour upsell below), so it is deliberately not sent to
        // the plans page — a live demo converts better than a price table.
        onLockedFeature={(f) => {
          // A SEED THE HOST HANDED IN WAS GATED BY THE HOST (owner, 2026-11-06: a guest's one
          // Similar sample was taken by the pocket's Similar, then refused here as a second one).
          // The first locked check for a new `initialSimilar` runs; a later tap pays its own way.
          if (f === 'findSimilar' && initialSimilar && hostSeed.current !== initialSimilar) {
            hostSeed.current = initialSimilar;
            return true;
          }
          // The free taste first (store.taste). Find similar is counted per use: spend a sample
          // and return true so the kit runs this very search. Advanced search is one visit: the
          // unlock lands through lockedFeatures and this tap is refused as before.
          if (f === 'findSimilar' && taste.use('findSimilar', 'browser')) return true;
          if ((f === 'sortByValue' || f === 'priceFilter' || f === 'similarRefine' || f === 'colorSearch') && taste.use('advancedSearch', 'browser')) return;
          if (f === 'colorSearch') setEnergyOpen(true);
          else if (f === 'findSimilar' && onSimilarLocked) onSimilarLocked();
          // A theme on a game that has none (or whose registry read has not landed): say so here,
          // never the plans page, which cannot sell what the game does not have.
          else if (f === 'themeSearch' && secondary && !gameThemed) setThemeNote(true);
          // The meter row under a free themed search ("+N more matches"): a deliberate tap on an
          // unlock offer, so the plans page is the right answer unless the surface says otherwise
          // (the binder editor toasts rather than navigating away from an open binder).
          else if (f === 'themeSearch') (onThemeLocked ?? (() => router.push('/plans' as Href)))();
          else router.push('/plans' as Href);
        }}
        // A DIFFERENT PICTURE EVERY PRESS (see data/demoThemes). The button carries the theme it
        // will run, so it reads as "this is the kind of thing you can ask for" rather than as one
        // fixed demo; the label is always one press behind what the box will show, which is the
        // right way round, because the label IS the offer.
        // NO THEME BUTTON ON A GAME THAT HAS NO THEME INDEX (owner, 2026-09-21). The kit hides
        // the button when the handler is absent. A demo that runs against Pokémon's themes while
        // One Piece is on screen would answer with the wrong game's cards; better no offer.
        // A GAME THE REGISTRY HAS ENABLED rotates like Pokémon does (owner, 2026-10-16), through
        // its own measured list (data/demoThemes, DEMO_THEMES_BY_GAME), fifth-press offer included.
        onThemeSearch={secondary && !gameThemed ? undefined : () => {
          if (compactHeader) {
            // THE DICE (MIC-017): a random theme query, sometimes two themes or one minus another,
            // rolled again (up to 3 times) when it would find nothing. The field shows the query.
            if (diceBusy) return;
            setDiceBusy(true);
            void rollUntilFound(Math.random, game, async (q) => {
              if (secondary) return null; // other games: no count call, any roll stands
              const page = await searchCards(parseQuery(q), { limit: 1 });
              return page.failed ? null : page.total;
            }).then((roll) => {
              track('demo.theme_search', { surface: 'browser', theme: roll.query, kind: roll.kind });
              sendBrowseCommand({ type: 'search', query: roll.query });
            })
            .finally(() => setDiceBusy(false));
          } else {
            runThemeDemo('browser', demoTheme);
            setDemoTheme(nextDemoTheme(demoTheme, game));
          }
          demoPresses.current += 1;
          // Every fifth press: they have understood the feature and are still pressing a button
          // for it, which is the moment to say what searching one of their own costs. NEVER to
          // somebody who already has it - a trial, or a TCGScan membership that unlocks this from
          // the shared ledger without granting a michi tier. Selling PRO to someone who is already
          // getting every match is the app not knowing who it is talking to.
          if (!unmetered && demoPresses.current % DEMO_PRESSES_BEFORE_OFFER === 0) {
            (onThemeLocked ?? (() => router.push('/plans' as Href)))();
          }
        }}
        // MIC-024: a theme query that searched a synonym group, for analytics (surface as
        // card.search uses it). Only `searched` exists now that there is no switch.
        onSimilarWordsEvent={(e) => {
          if (e.type !== 'searched') return;
          trackSimilarWordsSearched({ game: e.game, surface: onPickCard ? 'binder_editor' : 'home', expanded: e.expanded, hits: e.hits });
        }}
        themeSearchLabel={compactHeader ? (diceBusy ? ((dock && phone) || width < CHIPS_ONE_ROW_W ? 'Rolling…' : '🎲 Rolling…') : (dock && phone) || width < CHIPS_ONE_ROW_W ? 'Theme' : 'Theme 🎲') : `Theme: ${demoTheme}`}
        themeSearchBusy={compactHeader && diceBusy}
        compactHeader={compactHeader}
        // MIC-017 piece 5 ('browse-dock'): thumb dock, results as binder pages, no-results that explain.
        dock={compactHeader && dock}
        // MIC-137: a docked browser (a phone on /browse) draws no header row, so the picture chip
        // rides the dock too. Only one of the two is ever on screen; without the flag the chip is null.
        dockExtra={pictureChip ? <>{dockExtra}{pictureChip}</> : dockExtra}
        resultsAsPages={BROWSE_DOCK && resultsAsPages}
        explainEmpty={BROWSE_DOCK}
        // Round 1 of the style picker (MIC-017): michi's layout choices, one file (lib/browseLayout).
        layout={compactHeader ? layoutChoice : undefined}
        // "Color Search" on a phone pushed its own row into a wrap and shoved the kit's NEW!
        // nudge off the right edge. "Color" says the same thing beside a button that is visibly a
        // button; "Search" was doing no work the row's position did not already do.
        colorSearchLabel={phone ? 'Color' : 'Color Search'}
        onColorSearch={() => {
          // Theme presses are already demo.theme_search (data/themeDemo); this is the other button.
          track('card.search', { kind: 'color', paid: isPaid, surface: onPickCard ? 'binder_editor' : 'home' });
          if (isPaid) setColorOpen(true);
          else setEnergyOpen(true);
        }}
        footer={null}
        cardTileWidth={dense ? CARD_BROWSE_TILE_WIDTH_DENSE : CARD_BROWSE_TILE_WIDTH}
        cardSize={cardSize}
        taxTileHeight={CARD_BROWSE_TAX_TILE_HEIGHT}
      />
      )}
      {colorOpen ? (
        <ColorSearchSheet
          paletteCardId={droppedCard}
          /**
           * ARM AND GET OUT OF THE WAY. The cards worth taking a colour from are underneath this
           * sheet — in the binder, in the dock, in the results behind it — so arming closes it and
           * the next card tap anywhere reopens it with that card's palette on the bar.
           */
          onEyedropper={() => {
            setColorOpen(false);
            armEyedropper((cardId) => {
              setDroppedCard(cardId);
              setColorOpen(true);
            });
          }}
          onResults={(ids, label) => {
            /**
             * ARTWORK LEADS A COLOUR PAGE. Palette distance alone is honest and slightly joyless:
             * the closest match to a red mix is as often a frame with a red symbol as it is the
             * Illustration Rare whose whole picture is that red. Promoted, not filtered — a card
             * that is the wrong colour is still the wrong colour, however beautiful (data/artRank).
             */
            const ranked = promoteArtCards(ids, (id) => activeCatalog?.getCard(id)?.fullArtKind);
            sendBrowseCommand({ type: 'showCards', ids: ranked, label });
            setColorOpen(false);
            if (pictureOn) setPictureShown(null);
          }}
          onClose={() => setColorOpen(false)}
          onPicture={pictureOn ? () => openPictureSheet(false) : undefined}
        />
      ) : null}
      {pictureOn && pictureOpen && PictureSheet ? (
        <PictureSheet
          resume={pictureOpen.resume}
          facts={(id) => {
            const c = activeCatalog?.getCard(id);
            return c ? { name: c.name, fullArtKind: c.fullArtKind ?? '', rarity: c.rarity } : undefined;
          }}
          onResults={(ids, label, thumbUrl) => {
            // Its own handler: the art bonus is already in the blend, so no promoteArtCards here.
            sendBrowseCommand({ type: 'showCards', ids, label });
            setPictureShown(thumbUrl);
            setPictureOpen(null);
          }}
          onClose={() => setPictureOpen(null)}
        />
      ) : null}
      {energyOpen ? <EnergyColorSheet catalog={catalog} game={game} onClose={() => setEnergyOpen(false)} /> : null}
    </>
  );
}

/**
 * The game dropdown: the current game's name with a chevron, and a small card of every game under
 * it when pressed. A transparent Modal at window coordinates, as the page bar's cards are, so it is
 * never clipped by the dock or the sheet and closes on a tap anywhere else.
 */
function GameMenu({
  tall = false,
  game,
  onPick,
  border,
  ink,
  panel,
  accent,
  accentText,
}: {
  tall?: boolean;
  game: GameId;
  onPick: (game: GameId) => void;
  border: string;
  ink: string;
  panel: string;
  accent: string;
  accentText: string;
}) {
  const ref = useRef<ViewType>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const { width: winW } = useWindowDimensions();
  const open = () => ref.current?.measureInWindow((x, y, _w, h) => setAt({ x, y: y + h + 4 }));
  return (
    <>
      <Pressable
        ref={ref}
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`Game: ${gameLabel(game)}. Change`}
        testID="picker-game"
        // Filled with the accent (owner, 2026-10-25): the game is the one control on this bar that
        // changes what every other control means, and an outlined chip read as just another filter.
        style={[styles.gameBtn, tall && styles.gameBtnTall, !tall && winW < CHIPS_ONE_ROW_W && styles.gameBtnSnug, { borderColor: accent, backgroundColor: accent }]}>
        <Text style={[styles.gameBtnText, tall && styles.gameBtnTextTall, { color: accentText }]} numberOfLines={1}>
          {gameLabel(game)}
        </Text>
        <Text style={[styles.gameChevron, MODAL_SHELL && styles.v2Small, { color: accentText }]}>{'▾'}</Text>
      </Pressable>
      {at ? (
        <Modal visible transparent animationType="none" onRequestClose={() => setAt(null)}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setAt(null)} accessibilityLabel="Close" />
          <View style={[styles.gameCard, { top: at.y, left: Math.max(8, Math.min(at.x, winW - 228)), backgroundColor: panel, borderColor: border }]}>
            {PICKER_GAMES.map((g) => {
              const on = g === game;
              return (
                <Pressable
                  key={g}
                  onPress={() => {
                    setAt(null);
                    if (!on) onPick(g);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  testID={MODAL_SHELL ? `picker-game-${g}` : undefined}
                  style={[styles.gameItem, MODAL_SHELL && styles.v2Item, on && { backgroundColor: accent }]}>
                  <Text style={[styles.gameItemText, MODAL_SHELL && styles.v2ItemText, { color: on ? accentText : ink }]}>{gameLabel(g)}</Text>
                </Pressable>
              );
            })}
          </View>
        </Modal>
      ) : null}
    </>
  );
}

/** Below this window width the card browser's chip row is tightened to fit one row (MIC-039 p36): the dice leaves the Theme label and the game menu takes the kit's snug size. */
const CHIPS_ONE_ROW_W = 500;

const styles = StyleSheet.create({
  // The notes about a game still loading, on a line of their own above the browser.
  gameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, rowGap: 6, paddingHorizontal: 8, paddingBottom: 6 },
  gameNote: { fontSize: MODAL_SHELL ? 13 : 11 },
  // A status note takes a line of its own under the chips, never a slot between them.
  gameNoteLine: { flexBasis: '100%' },
  // The dropdown button: the same height as the kit's Color / Theme buttons beside it.
  gameBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 7, paddingLeft: 10, paddingRight: 8, borderRadius: 9, borderWidth: 1, maxWidth: 170 },
  gameBtnText: { fontSize: 13, fontWeight: '700', flexShrink: 1 },
  gameBtnTall: { minHeight: 44, paddingVertical: 0 },
  /** The kit's narrow chip metrics (0.9.102), so five chips share one row on a phone (MIC-039 p36). */
  gameBtnSnug: { minHeight: 36, paddingVertical: 0, paddingLeft: 9, paddingRight: 7, gap: 3 },
  gameBtnTextTall: { fontSize: 15 },
  gameChevron: { fontSize: 12 },
  gameCard: { position: 'absolute', width: 220, borderRadius: 12, borderWidth: 1, paddingVertical: 6, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  gameItem: { paddingVertical: 9, paddingHorizontal: 14, marginHorizontal: 6, borderRadius: 8 },
  gameItemText: { fontSize: 14, fontWeight: '600' },
  // MIC-137 ('art-match'): the game menu and the picture's thumbnail side by side.
  leadRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pictureChip: { width: 44, height: 44, borderRadius: 9, borderWidth: 1, overflow: 'hidden' },
  pictureChipImg: { width: '100%', height: '100%' },
  pictureChipPressed: { opacity: 0.7 },
  // MIC-086 ('modal-shell'): DropdownSelect's row metrics.
  v2Item: { minHeight: 44, justifyContent: 'center', paddingVertical: 8 },
  v2ItemText: { fontSize: 15 },
  v2Small: { fontSize: 13 },
});
