/**
 * Binder route (`/binder/[id]`) — the single addressable surface for a binder.
 *
 * Resolves the binder locally first (your own binders + the bundled examples, held in the store):
 *  - your binder → the full editor (`BinderScreen`)
 *  - an example  → the editor in read-only / Duplicate mode
 * Falling back to Supabase for a shared link to someone ELSE's public binder → a read-only viewer.
 * Card images resolve from ids (no catalog needed), so a shared page paints without the catalog.
 */
import { Link, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { pageSide } from '@/data/binderPhysics';
import { TIER_LIMITS } from '@/data/tiers';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BinderGrid } from '@/components/binder/BinderGrid';
import { ProfileAvatarButton } from '@/components/people/ProfileAvatarButton';
import { BinderScreen } from '@/components/binder/BinderScreen';
import {
  AboutHoverCard,
  AboutPopup,
  BINDER_DESCRIPTION_PLACEHOLDER,
  useHoverReveal,
} from '@/components/binder/AboutPopup';
import { BinderPages } from '@/components/binder/BinderPages';
import { pageAboutText } from '@/data/pageFacts';
import { usePageFactsLine } from '@/lib/pageFactsStore';
import { TrackPill } from '@/components/binder/TrackPill';
import { LikeButton } from '@/components/binder/LikeButton';
import { ReportSheet } from '@/components/binder/ReportSheet';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Fonts, FontSize, MaxContentWidthWide, Palette, Spacing, Weight } from '@/constants/theme';
import { fetchBinder } from '@/data/binderRepo';
import { setTrack, stopPlayer } from '@/lib/binderAudio';
import type { DemoBinder } from '@/data/binderTypes';
import { fetchBinderOwner, profileHandle, type PublicProfile } from '@/data/profileRepo';
import { CONTEST } from '@/data/contest';
import { safeBackHref } from '@/data/backLink';
import { fetchEntry } from '@/data/contestRepo';
import { isSupabaseConfigured } from '@/lib/env';
import { flag } from '@/lib/flags';
import { useAuth } from '@/store/auth';
import { useBinders } from '@/store/binders';
import { PocketsArt, StatePanel } from 'tcgscan-ui';
import { AuthSheet } from '@/components/auth/AuthSheet';
import { PageShell } from '@/components/layout/PageShell';
import { SaveErrorBanner } from '@/components/binder/SaveErrorBanner';
import { StateSignInHint } from '@/components/layout/StateSignInHint';

/** MIC-045 M3 ('dev'): a binder that cannot open says so in the kit's StatePanel, inside the page shell. */
const STATE_PANEL = flag('state-panel');

/**
 * `?page=N` — which page a link opens on. ONE-BASED, because the number in the link is the number
 * the page strip shows and the one someone would say out loud; page=1 is the first page.
 *
 * Anything that is not a whole number at least 1 is ignored rather than argued with, so a truncated
 * or hand-edited link opens the binder at the front instead of failing. The TOP of the range needs
 * no handling here: the binder is not loaded yet at this point, and both surfaces already clamp an
 * out-of-range index to the last page (BinderPages line ~362, BinderScreen's own render), so
 * page=999 lands on the end of the book.
 *
 * In double-sided mode a page is half of a spread, so the binder opens on the SPREAD holding it,
 * which is what "open to the page" means once a binder reads as a book.
 */
function pageParam(page: string | string[] | undefined): number {
  const raw = Array.isArray(page) ? page[0] : page;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n - 1 : 0;
}

export default function BinderRoute() {
  const { id, print, edit, slice, fill, page, back, resume, seeded, tip, pocket } = useLocalSearchParams<{
    id: string;
    print?: string;
    edit?: string;
    /** `1` when my-binders just made this binder for a tagged ad arrival (data/seedPages). */
    seeded?: string;
    /** `1` when the new-binder wizard's reveal opened this binder (MIC-017 B1-A): one tip. */
    tip?: string;
    /** `<row>.<col>` (zero-based): open the card picker aimed at this pocket of the opening page (MIC-044, the wizard's first run). */
    pocket?: string;
    slice?: string;
    /** `<page>.<pocket>` (zero-based): reopen the Fill page sheet there - the way back from a sign-in (lib/authReturn). */
    fill?: string;
    /** `1` when this link is the way back from a sign-in: a binder that is gone falls back to the shelf. */
    resume?: string;
    page?: string;
    /** Where "‹ Michi-Maker" goes, put here by whichever feed opened this binder. */
    back?: string;
  }>();
  const router = useRouter();
  const store = useBinders();
  const goHome = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const openAt = pageParam(page);

  const local = id ? store.getBinder(id) : undefined;
  // THE WAY BACK FROM A SIGN-IN, when the binder moved under the link. A guest who creates an
  // account keeps their binders under BRAND-NEW ids (store.migrateOwnBindersToFreshIds), so the
  // remembered /binder/<old> names nothing the moment the upgrade lands: follow the move, same
  // query. A guest who instead signed in to a DIFFERENT existing account left the guest's binders
  // behind by design; with `resume=1` that lands on their own shelf rather than on a stranger's
  // read-only view of an id that no longer exists.
  const migrated = !local && id ? store.migratedBinderId(id) : undefined;
  const strandedResume = !local && !migrated && !store.loading && resume === '1';
  useEffect(() => {
    if (migrated) {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries({ print, edit, slice, fill, page, back, seeded, tip, pocket })) if (v) q.set(k, v);
      const qs = q.toString();
      router.replace(`/binder/${migrated}${qs ? `?${qs}` : ''}` as Href);
    } else if (strandedResume) {
      router.replace('/my-binders' as Href);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the params are read when the move is seen
  }, [migrated, strandedResume]);
  if (local) {
    // Your binder → editable; an example → read-only + Duplicate (BinderScreen handles both).
    return (
      <BinderScreen
        binderId={local.id}
        initialPrintOpen={print === '1'}
        initialEditing={edit === '1' || slice === '1' || !!fill}
        seeded={seeded === 'wizard' ? 'wizard' : seeded === '1'}
        firstRunTip={tip === '1'}
        initialStudioOpen={slice === '1'}
        initialFillAt={fill || null}
        initialPocketAt={edit === '1' ? pocket || null : null}
        initialPageIndex={openAt}
        onClose={goHome}
        onOpenBinder={(bid) => router.replace(`/binder/${bid}`)}
      />
    );
  }

  // Not in the store: either the owner's binders are still loading, or it's a shared link to
  // someone else's public binder — fetch it read-only.
  if (store.loading) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={[styles.flex, styles.center]} edges={['top']}>
          <ActivityIndicator />
        </SafeAreaView>
      </ThemedView>
    );
  }
  return <PublicViewer id={id} openAt={openAt} backHref={safeBackHref(back) as Href} />;
}

type State =
  | { status: 'loading' }
  | { status: 'ok'; binder: DemoBinder; contestCapped?: boolean }
  | { status: 'missing' };

/** Read-only viewer for a shared link (a public binder that isn't in your local store). */
function PublicViewer({ id, openAt, backHref }: { id?: string; openAt: number; backHref: Href }) {
  const { width } = useWindowDimensions();
  const backRouter = useRouter();
  /**
   * POP, DO NOT PUSH. Opening a binder is a push, so a back link that pushes Discover again grows
   * the history stack: discover, binder, discover, binder. The browser's own back button then
   * walks the reader backwards through that trail instead of leaving. Going back really goes back,
   * and the address it falls back to is only used when there is no history to pop, which is the
   * case for someone who arrived on a shared link.
   */
  const goBack = () => (backRouter.canGoBack() ? backRouter.back() : backRouter.replace(backHref));
  // Clamp to the scroll shell's usable width (max width minus its padding) — the window can be
  // wider than the shell, and BinderPages sizes the wide-screen spread from this number. On a
  // desktop this now crosses the ≥900 spread breakpoint, so shared binders get the full
  // prev · current · next spread instead of a single page.
  // THE WHOLE WINDOW, not the 1440px shell. A two-page 3x4 book wants about 1330px at a height a
  // 3x3 fits comfortably, so on a large monitor the cap bit long before the height budget did and
  // the wider shape came out SMALLER than the narrower one. The header keeps the shell width so
  // its controls stay near the title; only the binder row spreads out.
  const availableWidth = width - Spacing.four * 2;
  // Wide enough for the way back to share the title row with the like button and the gear. On a
  // phone the three would crowd a wrapped title, so the back link keeps its own row there.
  const wideHead = width >= WIDE_HEAD_MIN;
  const [state, setState] = useState<State>({ status: 'loading' });
  const [pageIndex, setPageIndex] = useState(0);


  /* eslint-disable react-hooks/set-state-in-effect -- fetch-on-id-change: reset to loading, then resolve. */
  useEffect(() => {
    if (!isSupabaseConfigured || !id) {
      setState({ status: 'missing' });
      return;
    }
    let active = true;
    setState({ status: 'loading' });
    setPageIndex(0);
    // A contest ENTRY shows at most the first N public pages (the submission cap). RLS already
    // filters this fetch to public pages; the entry gate + ShareSheet cap public pages at N, and
    // this slice is the backstop for any that slip past (e.g. pages added after entering). The
    // owner's own view (store path above) is uncapped.
    Promise.all([fetchBinder(id), fetchEntry(id).catch(() => null)])
      .then(([binder, entry]) => {
        if (!active) return;
        // A binder with no visible pages (all private, or a copy whose pages are still being
        // written) has nothing to show, and BinderPages needs at least one page to lay out.
        if (!binder || binder.pages.length === 0) {
          setState({ status: 'missing' });
          return;
        }
        const capped = Boolean(entry) && binder.pages.length > CONTEST.pageCap;
        setState({
          status: 'ok',
          binder: capped ? { ...binder, pages: binder.pages.slice(0, CONTEST.pageCap) } : binder,
          contestCapped: capped,
        });
      })
      .catch(() => {
        if (active) setState({ status: 'missing' });
      });
    return () => {
      active = false;
    };
  }, [id]);
  /* eslint-enable react-hooks/set-state-in-effect */

  /**
   * THE SOUNDTRACK PLAYS FOR VISITORS TOO, which is the entire point of putting one on a binder.
   *
   * It did not. `BinderScreen` — the OWNER's view — was the only place that ever called setTrack or
   * rendered the player, so a VIP could hear their own binder and nobody they shared it with could.
   * The track was fetched (fetchBinder selects it) and then ignored, which is the quietest possible
   * way for a paid feature to be missing: no error, no empty state, just silence on someone else's
   * machine that the owner has no way to notice.
   *
   * Same rule as the editor: the page's own track while it is open, else the binder's, else
   * silence. Autoplay is the browser's call — where it refuses, the pill reads "tap to play" rather
   * than pretending, and a muted visitor stays muted across binders (the preference is remembered).
   */
  const binderNow = state.status === 'ok' ? state.binder : undefined;
  // One track per binder (owner, 2026-10-14); a page's own stored track, if any, is ignored.
  const trackNow = binderNow?.track;
  useEffect(() => {
    setTrack(trackNow?.url ?? null, trackNow?.name ?? '');
  }, [trackNow?.url, trackNow?.name]);
  // Leaving the page stops the audio: a shared link that keeps playing after you navigate away is
  // the behaviour people close tabs over.
  useEffect(() => () => stopPlayer(), []);

  // Nice browser-tab title on web.
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.title = state.status === 'ok' ? `${state.binder.title} · Michi-Maker` : 'Michi-Maker';
    }
  }, [state]);

  if (STATE_PANEL && state.status === 'missing') return <BinderUnavailable />;

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        {/* The way back has its own row only while there is no title row to share. Once the
            binder is up, it sits on the title row (Viewer), which gives the pages that row back. */}
        {state.status !== 'ok' ? (
          <View style={styles.topbar}>
            <Pressable hitSlop={8} onPress={goBack} accessibilityRole="button" accessibilityLabel="Back">
              <ThemedText type="link" themeColor="textSecondary">‹ Michi-Maker</ThemedText>
            </Pressable>
          </View>
        ) : null}

        {state.status === 'loading' ? (
          <View style={styles.center}>
            <ActivityIndicator />
          </View>
        ) : state.status === 'missing' ? (
          <View style={styles.center}>
            <ThemedText type="subtitle" style={styles.missTitle}>
              Binder not available
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.missText}>
              This binder is private or no longer exists.
            </ThemedText>
            <Link href="/" asChild>
              <Pressable style={styles.cta} hitSlop={8}>
                <ThemedText type="smallBold" style={styles.ctaText}>
                  Explore michi-maker
                </ThemedText>
              </Pressable>
            </Link>
          </View>
        ) : (
          <>
            {state.contestCapped ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.capNote}>
                Contest entry, showing the first {CONTEST.pageCap} pages.
              </ThemedText>
            ) : null}
            <Viewer
              binder={state.binder}
              pageIndex={Math.min(pageIndex, state.binder.pages.length - 1)}
              onPage={setPageIndex}
              openAt={openAt}
              availableWidth={availableWidth}
              wideHead={wideHead}
              backHref={backHref}
            />
          </>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

/**
 * MIC-045 M3: private or gone, one panel inside the page shell (the rail and Back stay). A private
 * binder and a missing one are the same answer to a visitor (RLS returns neither), so the copy
 * claims nothing it cannot know. The sign-in hint is for the owner who is signed out.
 */
function BinderUnavailable() {
  const router = useRouter();
  const { isSignedIn } = useAuth();
  const [authOpen, setAuthOpen] = useState(false);
  return (
    <PageShell>
      {/* MIC-100: a binder whose creation never saved is gone after Reload; the list of what to put back stays here. */}
      <SaveErrorBanner />
      <StatePanel
        art={<PocketsArt badge="lock" />}
        title="We can’t open this binder"
        body="It’s private, or it no longer exists. If someone sent you this link, ask them to switch the binder to public."
        primary={{ label: 'Discover binders', onPress: () => router.push('/discover' as Href) }}
        secondary={{ label: 'Make your own', onPress: () => router.push('/new-binder' as Href) }}
        hint={
          isSignedIn ? undefined : (
            <StateSignInHint before="Is this your binder?" after="to open it." onSignIn={() => setAuthOpen(true)} />
          )
        }
      />
      <AuthSheet visible={authOpen} onClose={() => setAuthOpen(false)} />
    </PageShell>
  );
}

function Viewer({
  binder,
  pageIndex,
  onPage,
  openAt,
  availableWidth,
  wideHead,
  backHref,
}: {
  binder: DemoBinder;
  pageIndex: number;
  onPage: (i: number) => void;
  /** Zero-based page a `?page=N` link asked for; the opening runs inside BinderPages. */
  openAt: number;
  availableWidth: number;
  /** The back link shares the title row (wide windows) rather than sitting above it. */
  wideHead: boolean;
  /** Already resolved and checked by BinderRoute; never re-derive it from the raw parameter. */
  backHref: Href;
}) {
  const store = useBinders();
  const [needAccount, setNeedAccount] = useState(false);
  const [copyHint, setCopyHint] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  // Where the scroller starts in the window — the one term of the page's height budget that lives
  // outside it. Rounded and only accepted on a real change, so a sub-pixel wobble cannot loop.
  const [viewportTop, setViewportTopRaw] = useState(0);
  const setViewportTop = (y: number) =>
    setViewportTopRaw((cur) => (Math.abs(cur - y) > 2 ? Math.round(y) : cur));
  const router = useRouter();
  // Pops rather than pushes; see the note on PublicViewer's goBack.
  const goBack = () => (router.canGoBack() ? router.back() : router.replace(backHref));

  // Who made this. A shared binder arrives with no owner attached — a DemoBinder carries pages,
  // not people — so the author is resolved separately and appears when it lands. Deliberately NOT
  // folded into the page's loading state: the binder is the point and should never wait on a
  // byline. A private or missing profile resolves to null and simply shows nothing.
  const [author, setAuthor] = useState<PublicProfile | null>(null);
  useEffect(() => {
    if (!isSupabaseConfigured || !binder.id) return;
    let alive = true;
    fetchBinderOwner(binder.id)
      .then((p) => alive && setAuthor(p))
      .catch(() => {
        /* no byline; the binder still reads fine without one */
      });
    return () => {
      alive = false;
    };
  }, [binder.id]);
  const openAuthor = () => author && router.push(`/u/${profileHandle(author)}` as never);
  // The view chips (double-sided, card labels, where the page strip sits) used to be a row above
  // the pages here too. They are a dialog now, opened from the gear beside the like button, so a
  // visitor's first sight of a shared binder is the binder.
  const [settingsOpen, setSettingsOpen] = useState(false);
  // MIC-125: a reader opens a page's description, with the facts its cards share, from the page's title.
  const [pageAboutOpen, setPageAboutOpen] = useState(false);
  const shownPage = binder.pages[Math.min(pageIndex, binder.pages.length - 1)];
  const shownFacts = usePageFactsLine(shownPage?.id);
  const shownAbout = pageAboutText(shownPage?.description, shownFacts);
  const [infoOpen, setInfoOpen] = useState(false);
  // The title row and byline sit between the top of this screen and the binder, and BinderPages
  // cannot see them: it measures only its own chrome. Measured here and added to viewportTop,
  // or the page sizes itself as if the header were not there and runs off the bottom.
  const [headH, setHeadH] = useState(0);
  const titleHover = useHoverReveal(!infoOpen);
  const about = binder.description?.trim() || BINDER_DESCRIPTION_PLACEHOLDER;

  /**
   * NO SCROLLER. Everything on this screen now has a fixed height except the binder, which sizes
   * itself to what is left, so there is nothing to scroll to and scrolling to reach the page
   * navigation was the bug. The page grows and shrinks with the window instead.
   */
  return (
    <View
      // Where the binder's height budget starts. Measured rather than assumed: BinderPages used to
      // fall back to a 96px allowance, which was a guess about THIS screen made in another file.
      onLayout={(e) => setViewportTop(e.nativeEvent.layout.y)}
      style={styles.page}>
      {/* ONE ROW: the binder's name, and the two things you can do to it. The like button and the
          gear had a row of their own under the title, which cost the page a band of height to
          hold two controls that fit in the space beside a centred heading. */}
      <View style={styles.head} onLayout={(e) => setHeadH(e.nativeEvent.layout.height)}>
        {/* ONE ROW FOR EVERYTHING ABOVE THE BINDER. The way back and the track player had a row
            of their own above the title, and the two rows together pushed the pages down by a
            band nothing was using. Placed absolutely on the left, mirroring the actions on the
            right, so the title stays centred and the row costs the page nothing extra. */}
        {/* On a phone the same link sits at the left of the BYLINE row instead, which is short
            and centred, so it costs no row of its own there either and never touches the title. */}
        <View style={wideHead ? styles.headLeading : styles.headLeadingNarrow}>
          <Pressable hitSlop={8} onPress={goBack} accessibilityRole="button" accessibilityLabel="Back">
            <ThemedText type="link" themeColor="textSecondary">‹ Michi-Maker</ThemedText>
          </Pressable>
          {/* Renders nothing unless this binder has a track. */}
          <TrackPill />
        </View>
        <View style={[styles.titleWrap, !wideHead && styles.titleWrapNarrow]}>
          <Pressable
            onPress={() => setInfoOpen(true)}
            onHoverIn={titleHover.onHoverIn}
            onHoverOut={titleHover.onHoverOut}
            accessibilityRole="button"
            accessibilityLabel="About this binder"
            testID="binder-title">
            <ThemedText type="subtitle" style={[styles.title, !wideHead && styles.titleNarrow]}>
              {binder.title}
            </ThemedText>
          </Pressable>
          {titleHover.shown ? (
            <AboutHoverCard
              kicker={binder.title || 'This binder'}
              text={about}
              style={styles.titleHover}
            />
          ) : null}
        </View>
        {/* Beside the title rather than under it, and absolutely placed so a long title does not
            shove them off the row or drag the heading off centre. */}
        <View style={styles.headActions}>
          {/* DUPLICATE, when the owner allows it (owner, 2026-09-16): a private copy in the
              visitor's own account, the owner's art credited as borrowed. Refusals read the same
              way the like button's do: a hint under the title, not a dialog. */}
          {binder.allowCopies ? (
            <Pressable
              onPress={() => {
                const result = store.duplicateSharedBinder(binder);
                if ('copy' in result) {
                  router.replace(`/binder/${result.copy.id}`);
                  return;
                }
                const n = binder.pages.length;
                setCopyHint(
                  result.refused === 'pages'
                    ? `This binder has ${n} pages. ${store.tier === 'guest' ? `Guests get ${store.limits.pagesPerBinder} per binder; a free account gets ${TIER_LIMITS.free.pagesPerBinder}.` : `Your plan allows ${store.limits.pagesPerBinder} per binder.`}`
                    : result.refused === 'binders'
                      ? 'You are at your binder limit, so there is no room for a copy.'
                      : result.refused === 'save'
                        ? 'Create an account to duplicate this binder into it.'
                        : 'This binder cannot be copied.',
                );
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Duplicate this binder into your account"
              testID="binder-duplicate-shared"
              style={styles.dupBtn}>
              <ThemedText type="small" style={styles.dupText}>Duplicate</ThemedText>
            </Pressable>
          ) : null}
          <LikeButton binderId={binder.id} onNeedsAccount={() => setNeedAccount(true)} />
          <Pressable
            onPress={() => setSettingsOpen(true)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="View settings"
            testID="binder-settings-btn">
            <ThemedText type="small" themeColor="textSecondary" style={styles.gear}>
              ⚙
            </ThemedText>
          </Pressable>
        </View>
      {author ? (
        <View style={styles.authorRow}>
          <ProfileAvatarButton
            username={author.username}
            avatarUrl={author.avatarUrl}
            size={28}
            onPress={openAuthor}
          />
          <Pressable onPress={openAuthor} hitSlop={6} accessibilityRole="link">
            <ThemedText type="small" themeColor="textSecondary">
              by {author.username ? `@${author.username}` : 'a collector'}
            </ThemedText>
          </Pressable>
        </View>
      ) : null}
      </View>
      {needAccount ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.likeHint}>
          Sign in with an account to like this binder.
        </ThemedText>
      ) : null}
      {copyHint ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.likeHint}>
          {copyHint}
        </ThemedText>
      ) : null}
      {infoOpen ? (
        <AboutPopup
          kicker={binder.title || 'This binder'}
          text={about}
          onClose={() => setInfoOpen(false)}
        />
      ) : null}
      {pageAboutOpen && shownPage && shownAbout ? (
        <AboutPopup
          kicker={shownPage.title || `Page ${Math.min(pageIndex, binder.pages.length - 1) + 1}`}
          text={shownAbout}
          onClose={() => setPageAboutOpen(false)}
        />
      ) : null}

      {/* The same page-browsing surface the owner sees — read-only here. */}
      <BinderPages
        viewportTop={viewportTop + headH}
        viewportBottom={BANNER_H}
        settingsOpen={settingsOpen}
        onCloseSettings={() => setSettingsOpen(false)}
        binder={binder}
        pageIndex={pageIndex}
        openTo={openAt}
        onPageChange={onPage}
        availableWidth={availableWidth}
        editable={false}
        onEditPage={shownAbout ? () => setPageAboutOpen(true) : undefined}
        renderGrid={({ page, width, captionFields, decorative }) => (
          <BinderGrid
            page={page}
            width={width}
            pageStyle={binder.pageStyle}
            outerEdge={pageSide(binder.pages.findIndex((pg) => pg.id === page.id)) === 'left' ? 'left' : 'right'}
            editable={false}
            captionFields={captionFields}
            // A page-turn copy of a page already on screen: no fade-in, or it reads as refreshing.
            instantImages={decorative}
          />
        )}
      />

      {/* PINNED, AND THE BINDER KNOWS IT IS THERE. These two links sat at the end of the
          document, which on a tall window put a field of empty page between the binder and the
          only two things a visitor might click. As a banner they are always in reach, they cost
          a fixed 34px, and BinderPages is told that height so the page never sizes itself
          underneath them. */}
      <View style={styles.banner}>
        <Link href="/" asChild>
          <Pressable hitSlop={6}>
            <ThemedText type="small" themeColor="textSecondary" style={styles.bannerText}>
              Made with michi-maker · build your own binder ›
            </ThemedText>
          </Pressable>
        </Link>
        <ThemedText type="small" themeColor="textSecondary" style={styles.bannerDot}>
          ·
        </ThemedText>
        {/* Takedown intake: any viewer can report this public binder (see docs/roadmap/ART-RIGHTS). */}
        <Pressable onPress={() => setReporting(true)} hitSlop={6}>
          <ThemedText type="small" themeColor="textSecondary" style={styles.bannerReport}>
            Report this binder
          </ThemedText>
        </Pressable>
      </View>
      {reporting ? (
        <ReportSheet target={{ binderId: binder.id }} onClose={() => setReporting(false)} />
      ) : null}
    </View>
  );
}


/** The pinned footer's height, subtracted from the binder's budget so the two never overlap. */
const BANNER_H = 34;
/** From this window width the back link shares the title row; below it, it keeps its own. */
const WIDE_HEAD_MIN = 700;

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  // A row now: the way back on the left, the player on the right when there is one.
  topbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
  },
  capNote: { textAlign: 'center', paddingBottom: Spacing.one },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four, gap: Spacing.two },
  missTitle: { fontSize: FontSize.title, lineHeight: 30, textAlign: 'center' },
  missText: { textAlign: 'center' },
  cta: { marginTop: Spacing.three, paddingVertical: Spacing.two, paddingHorizontal: Spacing.four, borderRadius: 999, backgroundColor: Palette.accent },
  ctaText: { color: Palette.accentText },
  page: {
    flex: 1,
    // Tight on top: the row above is gone, and the title row is now the first thing on screen.
    paddingTop: Spacing.two,
    paddingHorizontal: Spacing.four,
    width: '100%',
    alignSelf: 'center',
    alignItems: 'center',
  },
  head: {
    width: '100%',
    // The header keeps the wide shell; the binder row below it takes the whole window.
    maxWidth: MaxContentWidthWide,
    alignItems: 'center',
    justifyContent: 'center',
    // ABOVE THE BINDER, and it has to be set HERE rather than on the card.
    //
    // Every react-native-web View is `position: relative; z-index: 0`, which creates a stacking
    // context. So the hover card's own z-index is sealed inside this header, and the header then
    // competes with the binder below it at z-index 0 — where the binder wins simply by coming
    // later in the tree. The card was painted over from the middle down, which is what "the title
    // hover goes behind the pages" was.
    zIndex: 30,
  },
  dupBtn: { paddingVertical: 5, paddingHorizontal: 12, borderRadius: 999, backgroundColor: Palette.accent },
  dupText: { color: Palette.accentText, fontWeight: Weight.semibold },
  headActions: {
    position: 'absolute',
    right: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  headLeading: {
    position: 'absolute',
    left: 0,
    top: 0,
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  // The byline row is the head's last row; 28 is the avatar's height, so the link centres on it.
  headLeadingNarrow: {
    position: 'absolute',
    left: 0,
    bottom: Spacing.two,
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  title: { textAlign: 'center', fontFamily: Fonts?.brand, fontSize: FontSize.nav, lineHeight: 34 },
  gear: { fontSize: 18 },
  // Above the binder in paint order, so the hover card is not covered by the page below it.
  titleWrap: { alignSelf: 'center', zIndex: 20, maxWidth: '70%' },
  // On a phone the like button and the gear take a good third of the row, on the right. A CENTRED
  // title ran under them: centred in 56% of the row it spanned the middle, and the heart sat over
  // its last letters. Start it at the left edge instead, in the 60% the actions leave free.
  titleWrapNarrow: { alignSelf: 'flex-start', maxWidth: '60%' },
  titleNarrow: { textAlign: 'left' },
  titleHover: { top: 36 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginTop: Spacing.one, marginBottom: Spacing.two },
  likeHint: { marginTop: Spacing.two, textAlign: 'center' },
  banner: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: BANNER_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderTopWidth: 1,
    borderTopColor: Palette.hairline,
    backgroundColor: Palette.surface,
  },
  bannerText: { fontSize: FontSize.sm },
  bannerDot: { fontSize: FontSize.sm },
  bannerReport: { fontSize: FontSize.sm, textDecorationLine: 'underline' },
});
