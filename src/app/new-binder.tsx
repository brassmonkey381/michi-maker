/**
 * THE NEW-BINDER WIZARD (owner, 2026-11-05: "make a seeded wizard for all other mobile traffic,
 * similar to pkmnbindr. Take them to the landing page first, but then next should be a new
 * binder wizard"). Three screens, one question each, one button at the foot:
 *
 *   1. What kind of binder?   Three cards I like · One Pokémon · One set · One artist
 *   2. Which one?             a search box, or the set list; the count updates as they type,
 *                             and Create binder is the foot of the same screen (owner,
 *                             2026-11-05: no preview step)
 *
 * The cards come from the same anonymous questions guest fill asks the data server (cards by a
 * filter on the public columns, cards of a set, cards by id), so a guest gets a full binder with
 * no account. "Three cards I like" seeds a page the way a Reddit arrival's is seeded, and hands
 * over to the seeded walkthrough, whose first step is Complete.
 *
 * A phone's landing CTAs come here (welcome.tsx); a wide screen keeps the plain editor.
 */
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { fetchSetCards, getApiKey, getApiUrl, type CardAction, type CatalogCard } from 'tcgscan-browse';

import { AuthSheet } from '@/components/auth/AuthSheet';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Checklist } from '@/components/ui/modal/ModalParts';
import { CardBrowse } from '@/components/binder/CardBrowse';
import { Toast, type ToastSpec } from '@/components/binder/Toast';
import { cardPictureAction } from '@/lib/cardPicture';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Breakpoints, FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { emptyPage, pagesForCards } from '@/data/binderTypes';
import { fetchAllCardsWhere } from '@/data/guestFill';
import { where } from '@/data/guestFillQuery';
import { oneOfEachNumber } from '@/data/setChecklist';
import { wizardSetLanguage, withoutEmptySet } from '@/data/wizardSets';
import { walkthroughLanding, wizardEditorHref } from '@/data/firstOpenPocket';
import { track } from '@/lib/analytics';
import { cardThumbUrl, useImageManifest } from '@/lib/catalogConfig';
import { useCatalog } from '@/hooks/use-catalog';
import { useBinders } from '@/store/binders';
import { NewBinderChat } from '@/components/wizard/NewBinderChat';
import { darkBand, WizardStartDark } from '@/components/wizard/WizardStartDark';
import { flag } from '@/lib/flags';
import { markMadeVisited } from '@/lib/signupLanding';

type Kind = 'pokemon' | 'set' | 'artist' | 'three';

interface SetMeta {
  id: string;
  name: string;
  series: string;
  cardCount: number;
  logoUrl: string;
  releaseDate: string;
}

/** Cards out by today: an unreleased printing has no picture yet, and showed as a blank tile. */
function released(cards: CatalogCard[]): CatalogCard[] {
  const today = new Date().toISOString().slice(0, 10);
  return cards.filter((c) => !c.releaseDate || c.releaseDate <= today);
}

/** Every set with cards, newest first: the kit's own set question plus the release date. */
async function fetchSets(): Promise<SetMeta[]> {
  const url = getApiUrl();
  const key = getApiKey();
  if (!url || !key) return [];
  try {
    const res = await fetch(`${url}/sets?select=id,name,series,card_count,logo_url,release_date&order=release_date.desc.nullslast`, { headers: { apikey: key } });
    if (!res.ok) return [];
    const rows = (await res.json()) as { id: number | string; name: string | null; series: string | null; card_count: number | null; logo_url: string | null; release_date: string | null }[];
    return rows
      .filter((r) => (r.card_count ?? 0) > 0)
      .map((r) => ({ id: String(r.id), name: r.name ?? '', series: r.series ?? '', cardCount: r.card_count ?? 0, logoUrl: r.logo_url ?? '', releaseDate: r.release_date ?? '' }));
  } catch {
    return [];
  }
}

const KINDS: { key: Kind; title: string; body: string; note?: string }[] = [
  // MIC-054 (owner 2026-11-17): the pick-three start first, One Pokémon under it, set and artist lower.
  { key: 'three', title: 'Three cards I like', body: 'Pick three. Use tools to complete the page by color, similarity, and theme.' },
  { key: 'pokemon', title: 'One Pokémon', body: 'Every card of one Pokémon, across every set.', note: 'Most made' },
  { key: 'set', title: 'One set', body: 'Every card from one set, in order.' },
  { key: 'artist', title: 'One artist', body: 'Every card one illustrator drew.' },
];

/**
 * MIC-137 ('art-match', dev only, web): one more start, "A picture I love". It opens the same Pick 3
 * browser with Match a picture already open; the person still picks three cards from the grid.
 * Without the flag the list is KINDS itself, exactly as before.
 */
const ART_MATCH = flag('art-match') && Platform.OS === 'web';
type StartKey = Kind | 'picture';
const START_ROWS: { key: StartKey; title: string; body: string; note?: string }[] = ART_MATCH
  ? [...KINDS, { key: 'picture', title: 'A picture I love', body: 'Upload any art. We find cards in its colours and mood.' }]
  : KINDS;

const PLACEHOLDER: Record<Exclude<Kind, 'set' | 'three'>, string> = {
  pokemon: 'Pikachu, Charizard, Eevee…',
  artist: 'Mitsuhiro Arita, Kagemaru Himeno…',
};

/** The question the second screen asks, by kind. */
const ASK: Record<Kind, string> = {
  pokemon: 'Which Pokémon?',
  set: 'Which set?',
  artist: 'Which artist?',
  three: 'Pick 3 cards',
};

/** MIC-017 piece 7 ('dev'): the chat in place of the step wizard. */
const NEWBINDER_CHAT = flag('newbinder-chat');
/** MIC-086 ('dev'): the guest page cap on the one modal shell, with a visible ×. */
const MODAL_SHELL = flag('modal-shell');
/** MIC-017 B1-A ('dev'): note not stop, then the editor at the first open pocket with one tip
 *  (MIC-044 dropped the page-one reveal: the owner wants people editing straight away). */
const FIRSTRUN_A = flag('firstrun-a');
/** The wizard's column on a desktop window (MIC-039 p06). */
const WIZARD_MAX_W = 1040;

export default function NewBinderScreen() {
  return NEWBINDER_CHAT ? <NewBinderChat /> : <NewBinderWizard />;
}

/** MIC-130 (?dev=1 only until the owner makes it live): Pick wording and the card-size queue. */
const PICK3_V2 = flag('pick3-queue');
/** MIC-133 (owner pick: look C): the dark-stage first screen and the pick-3 head on the dark band. */
const DARK_START = flag('wizard-dark-start');
/**
 * MIC-126 phone QA (Triage, 2026-12-31; 'dev'): Cancel / Back are 44 px tall, and on a phone the
 * pick-3 queue sits on its own row under the title with cards 48 px wide instead of 32.
 */
const GUIDE_V2_START = flag('starter-guide-v2');
const PHONE_FIXES = flag('phone-qa-fixes');

function NewBinderWizard() {
  const router = useRouter();
  // THE PICTURE LIST, LOADED AND WATCHED (2026-11-08). cardThumbUrl names a card's picture from the
  // image manifest, and nothing on this route loaded it: a guest who lands here first (the Reddit
  // wizard arm) saw every preview tile grey, since an empty URL never repaints. Home, Discover and
  // My Binders each call this; the wizard now does too, and the tiles read it, so they repaint
  // the moment the list lands.
  const manifestReady = useImageManifest();
  const store = useBinders();
  const { width, height } = useWindowDimensions();
  // Desktop queue cards: 120 px wide, a little smaller on a short window so a full row of
  // results still shows above the fold.
  // MIC-126 (QA 2026-12-31, ?dev=1): a sideways phone (844x390) had the pinned Create binder bar over
  // the Pick 3 search box. Short screens get small picks, no extra lines, and a grid with no floor.
  const shortScreen = PHONE_FIXES && height < 500;
  const queueW = shortScreen ? 36 : height >= 760 ? 120 : 92;
  // MIC-132: this browser has been in the wizard (a new account made later goes home, not here).
  useEffect(() => markMadeVisited(), []);
  // `/new-binder?kind=set&set=<id>` opens on that set, picked and loaded, ready for Create binder:
  // the "Start a <set> binder" link on each /sets/<slug> planner page (MIC-037). The guest cap
  // below applies exactly as it does to a set picked by hand. An unknown id leaves the set list.
  const params = useLocalSearchParams<{ kind?: string; set?: string }>();
  const linkedSet = params.kind === 'set' && params.set ? String(params.set) : '';
  const [kind, setKind] = useState<Kind | null>(linkedSet ? 'set' : null);
  // MIC-137: the start was "A picture I love" (kind 'three' with Match a picture open).
  const [pictureAsk, setPictureAsk] = useState(false);
  // The card sheet's Share picture says where the picture went (MIC-032).
  const [toast, setToast] = useState<ToastSpec | null>(null);
  const toastId = useRef(0);
  const showToast = (message: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, message });
  };
  const [query, setQuery] = useState('');
  const [cards, setCards] = useState<CatalogCard[]>([]);
  const [picked, setPicked] = useState<CatalogCard[]>([]);
  // A fourth pick's "remove one first" line (pick-3 queue): a count, so a repeat restarts its timer.
  const [fullNote, setFullNote] = useState(0);
  useEffect(() => {
    if (!fullNote) return;
    const t = setTimeout(() => setFullNote(0), 4000);
    return () => clearTimeout(t);
  }, [fullNote]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a pick removed answers the line
  useEffect(() => { if (picked.length < 3) setFullNote(0); }, [picked.length]);
  const [sets, setSets] = useState<SetMeta[]>([]);
  const [set, setSet] = useState<SetMeta | null>(null);
  const [loading, setLoading] = useState(!!linkedSet);
  const [refused, setRefused] = useState(false);
  // A GUEST WHOSE BINDER WANTS MORE THAN THE GUEST CAP (owner, 2026-11-05): a modal, as soon as a
  // set over the cap is picked or Create is pressed on a search, with two ways on: an account, or
  // the first pages of what they chose. `capSeen` is the selection it was shown for, so it asks
  // once per pick and not again on the way back.
  const [capAsk, setCapAsk] = useState(false);
  // B1-A: the binder just made, shown page by page before the editor opens.
  const [capSeen, setCapSeen] = useState<string | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  // THE THREE PICKS COME FROM THE KIT'S BROWSER (owner, 2026-11-05: "use the browse kit to find
  // the cards. its so much more user friendly"): the same browser as a pocket's Add, its ＋ pill
  // picking a card, up to three.
  const { catalog } = useCatalog(kind === 'three');

  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) return;
    shown.current = true;
    track('wizard.shown', { wizard: 'new-binder', width });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  // A linked set (see `linkedSet`): the set list, then that set and its cards, once on arrival.
  useEffect(() => {
    if (!linkedSet) return;
    let live = true;
    fetchSets()
      .then(async (all) => {
        if (!live) return;
        setSets(all);
        const s = all.find((x) => x.id === linkedSet);
        if (!s) return;
        setSet(s);
        const found = await fetchSetCards(s.id, ['en']);
        // One card per number, as the set page counts it (MIC-118).
        if (live) setCards(oneOfEachNumber(released(found)));
      })
      .catch(() => {})
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [linkedSet]);

  // The set list, once, when asked for (from the kind's press, not an effect).
  const loadSets = () => {
    if (sets.length) return;
    setLoading(true);
    fetchSets()
      .then(setSets)
      .finally(() => setLoading(false));
  };

  // The search, debounced: cards by name, by illustrator, or by name for the three picks.
  useEffect(() => {
    if (!kind || kind === 'set' || kind === 'three') return;
    const q = query.trim();
    if (q.length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      setLoading(true);
      const filters = kind === 'artist' ? [`illustrator=ilike.*${q}*`] : where.nameHas(q);
      fetchAllCardsWhere(filters, ['en'])
        .then((found) => {
          if (live) setCards(released(found));
        })
        .finally(() => live && setLoading(false));
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [kind, query]);

  // A set's cards in its own language (MIC-043: Japanese sets asked for English and loaded 0 cards).
  // A set that still has none leaves the list instead of being offered with 0 cards.
  const chooseSet = (s: SetMeta) => {
    setSet(s);
    setLoading(true);
    fetchSetCards(s.id, [wizardSetLanguage(s.series)])
      .then((found) => {
        const cards = oneOfEachNumber(released(found));
        if (cards.length) {
          setCards(cards);
          return;
        }
        setCards([]);
        setSet(null);
        setSets((list) => withoutEmptySet(list, s.id));
        showToast(`${s.name} has no cards to build with yet.`);
      })
      .finally(() => setLoading(false));
  };

  // What the binder will hold: the picks, or the search, newest first as the server gives them.
  // A search box wiped below two letters shows nothing, whatever the last answer was.
  const found = kind === 'set' || query.trim().length >= 2 ? cards : [];
  // MIC-130 (owner 2026-12-30): in the three-cards step a card is PICKED, not added to a binder;
  // Create binder adds all three at the end. One toggle behind the tile pill, the card sheet and the
  // queue, so all three say the same thing.
  const isPicked = (c: CatalogCard) => picked.some((x) => x.id === c.id);
  const togglePick = (c: CatalogCard): boolean => {
    if (isPicked(c)) {
      setPicked((p) => p.filter((x) => x.id !== c.id));
      return true;
    }
    if (picked.length >= 3) {
      // QA 2026-12-30: the toast sat on Create binder and took its press. Under the pick-3 queue the
      // message is a line under the queue instead, nowhere near the button.
      if (PICK3_V2) setFullNote((n) => n + 1);
      else showToast('You have picked 3. Remove one above to pick this one.');
      return false;
    }
    setPicked((p) => (p.some((x) => x.id === c.id) || p.length >= 3 ? p : [...p, c]));
    return true;
  };
  const pickAction: CardAction = {
    key: 'wizard-pick',
    kind: 'primary',
    label: (c) => (isPicked(c) ? 'Remove from my picks' : 'Pick this card'),
    onPress: (c) => togglePick(c),
  };
  const desktopPicks = PICK3_V2 && width >= Breakpoints.phone;
  // Live (no ?dev): a tap toggles, and a fourth card is quietly ignored, as before MIC-130.
  const toggleLive = (c: CatalogCard) => setPicked((p) => (p.some((x) => x.id === c.id) ? p.filter((x) => x.id !== c.id) : p.length < 3 ? [...p, c] : p));
  const chosen = kind === 'three' ? picked : found;
  const pageCap = store.limits.pagesPerBinder;
  const cardCap = pageCap * 9;
  const capped = chosen.slice(0, cardCap);
  const title =
    kind === 'set' ? (set?.name ?? 'New binder') : kind === 'three' ? 'My picks' : query.trim() ? query.trim().replace(/^\w/, (ch) => ch.toUpperCase()) : 'New binder';
  const ready = kind === 'three' ? picked.length === 3 : capped.length > 0;

  const wantPages = pagesForCards(chosen.map((c) => c.id)).length;
  const overCap = store.tier === 'guest' && chosen.length > capped.length;
  const askCap = () => {
    setCapAsk(true);
    track('wizard.cap_ask', { wizard: 'new-binder', kind, cards: chosen.length, pages: wantPages, cap: pageCap });
  };
  // A set is one pick, so the question comes with it; a typed name settles only on Create.
  const setKey = kind === 'set' && set && overCap && !loading ? set.id : null;
  if (setKey && capSeen !== setKey && !FIRSTRUN_A) {
    setCapSeen(setKey);
    askCap();
  }
  const createLabel = ready
    ? `Create binder · ${overCap && !FIRSTRUN_A ? `${capped.length} / ${chosen.length}` : capped.length} ${chosen.length === 1 ? 'card' : 'cards'}`
    : 'Create binder';
  const create = (truncate = false) => {
    if (!kind) return;
    if (!truncate && !FIRSTRUN_A && store.tier === 'guest' && chosen.length > capped.length) {
      askCap();
      return;
    }
    const pages = pagesForCards(capped.map((c) => c.id));
    // MIC-054: a one-Pokémon or one-artist binder opens on its last page for the walkthrough; when
    // that page is exactly full it gets one empty page after it (within the page cap) to start on.
    // MIC-126 (QA 2026-12-31, ?dev=1): under the guide v2 these open on page 1 with no sheet, like One
    // set; the last-page landing put a "Complete this page" sheet of other Pokémon over an Eevee binder.
    const landing = (kind === 'pokemon' || kind === 'artist') && !GUIDE_V2_START ? walkthroughLanding('_', pages) : null;
    if (landing?.addPage && pages.length < pageCap) pages.push(emptyPage(pages[0]?.rows ?? 3, pages[0]?.cols ?? 3, `Page ${pages.length + 1}`));
    // At the page cap (a guest's 9 pages, all full) there is no room for that page: the last page
    // gives back its last 3 cards instead, so it is part-filled and the walkthrough can run there.
    else if (landing?.addPage && pages.length) {
      const lastPage = pages[pages.length - 1];
      pages[pages.length - 1] = { ...lastPage, slots: lastPage.slots.slice(0, Math.max(0, lastPage.slots.length - 3)) };
    }
    const made = store.createBinder({ title, pages }, kind === 'three' ? { seed: { theme: 'wizard-three' } } : undefined);
    track('wizard.create', { wizard: 'new-binder', kind, cards: capped.length, pages: pages.length, capped: chosen.length > capped.length, ok: !!made });
    if (!made) {
      setRefused(true);
      return;
    }
    if ((kind === 'pokemon' || kind === 'artist') && GUIDE_V2_START) {
      router.replace(`/binder/${made.id}?edit=1` as Href);
      return;
    }
    if (kind === 'pokemon' || kind === 'artist') {
      // MIC-054: the last part-filled page with the seeded walkthrough (step one: Complete); a
      // binder whose cards fill their pages exactly opens on the empty page added above.
      const madePages = store.getBinder(made.id)?.pages ?? made.pages;
      const added = !!landing?.addPage && madePages.length > pagesForCards(capped.map((c) => c.id)).length;
      router.replace((added ? wizardEditorHref(made.id, madePages) : walkthroughLanding(made.id, madePages).href) as Href);
      return;
    }
    if (FIRSTRUN_A && kind !== 'three') {
      // MIC-044: straight into the editor, on the first page with an open pocket, aimed at it.
      // The three-card binder is one page waiting for Complete: it goes straight to its walkthrough.
      router.replace(wizardEditorHref(made.id, store.getBinder(made.id)?.pages ?? made.pages) as Href);
      return;
    }
    router.replace(`/binder/${made.id}?edit=1${kind === 'three' ? '&seeded=wizard' : ''}` as Href);
  };

  const step = kind ? 2 : 1;
  const back = () => {
    if (kind) {
      setKind(null);
      setPictureAsk(false);
      setQuery('');
      setCards([]);
      setPicked([]);
      setSet(null);
    } else if (router.canGoBack()) router.back();
    // Arrived by replace (the landing page's Start building): there is no history to go back to,
    // so Cancel did nothing (owner, 2026-11-05). Home is where a guest without a binder belongs.
    else router.replace('/');
  };

  const gridW = Math.min(width - Spacing.three * 2, 420);

  return (
    <ThemedView style={styles.flex}>
      {/* MIC-039 p06: on a desktop window the wizard is a centred column, not the phone layout
          stretched to the window's full width. */}
      <SafeAreaView style={[styles.flex, styles.column]} edges={['top']}>
      <View style={styles.top}>
        <Pressable onPress={back} hitSlop={10} accessibilityRole="button" accessibilityLabel={step === 1 ? 'Cancel' : 'Back'} testID="wizard-back" style={PHONE_FIXES ? styles.topTap : undefined}>
          <Text style={styles.topLink}>{step === 1 ? 'Cancel' : '‹ Back'}</Text>
        </Pressable>
        <Text style={styles.stepText}>STEP {step} / 2</Text>
      </View>

      {step === 1 && DARK_START ? (
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: Spacing.four }]}>
          <WizardStartDark
            kinds={START_ROWS}
            wide={width >= 700}
            onPick={(k) => {
              setPictureAsk(k === 'picture');
              setKind(k === 'picture' ? 'three' : k);
              if (k === 'set') loadSets();
              track('wizard.kind', { wizard: 'new-binder', kind: k });
            }}
          />
        </ScrollView>
      ) : null}
      {step === 1 && !DARK_START ? (
        <View style={styles.body}>
          <ThemedText type="title" style={styles.h1}>
            What kind of binder?
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.sub}>
            Pick a starting point. You can change anything later.
          </ThemedText>
          {START_ROWS.map((k) => (
            <Pressable
              key={k.key}
              onPress={() => {
                setPictureAsk(k.key === 'picture');
                setKind(k.key === 'picture' ? 'three' : k.key);
                if (k.key === 'set') loadSets();
                track('wizard.kind', { wizard: 'new-binder', kind: k.key });
              }}
              accessibilityRole="button"
              testID={`wizard-kind-${k.key}`}
              style={({ pressed }) => [styles.option, pressed && styles.pressed]}>
              {k.note ? (
                <View style={styles.note}>
                  <Text style={styles.noteText}>{k.note}</Text>
                </View>
              ) : null}
              <Text style={styles.optionTitle}>{k.title}</Text>
              <Text style={styles.optionBody}>{k.body}</Text>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {step === 2 && kind ? (
        <View style={[styles.body, kind === 'three' && styles.bodyThree]}>
          {kind === 'three' ? null : (
            <ThemedText type="title" style={styles.h1}>
              {ASK[kind]}
            </ThemedText>
          )}
          {kind === 'three' ? (
            <>
              {/* MIC-053 (owner 2026-11-17: the header ate the grid on a phone): one line, the title
                  with the picks beside it, so the card grid starts high. */}
              {desktopPicks ? (
                /* MIC-130 follow-up (owner 2026-12-30: the picks still read as thumbnails on a
                   desktop): the queue gets its own band under the title, at card size. */
                <View style={[styles.queueHead, DARK_START && darkBand.head]} testID="wizard-three-head">
                  {shortScreen ? null : <Text style={[styles.threeTitle, DARK_START && darkBand.title]} numberOfLines={1}>{ASK.three}</Text>}
                  <View style={[styles.queueBand, shortScreen && styles.queueBandShort]} testID="wizard-queue">
                    {[0, 1, 2].map((i) => (
                      <QueueSlot
                        key={picked[i]?.id ?? `empty-${i}`}
                        n={i + 1}
                        card={picked[i]}
                        big
                        slotW={queueW}
                        uri={picked[i] && manifestReady ? cardThumbUrl(picked[i].id, 'full') : ''}
                        onRemove={(c) => setPicked((p) => p.filter((x) => x.id !== c.id))}
                      />
                    ))}
                    <View style={styles.queueSide}>
                      <Text style={[styles.queueCount, DARK_START && darkBand.count]} accessibilityLiveRegion="polite">{`${picked.length} of 3`}</Text>
                      {shortScreen ? null : <Text style={[styles.queueSub, DARK_START && darkBand.sub]}>Create binder adds all three.</Text>}
                    </View>
                    {shortScreen ? (
                      <Pressable
                        onPress={() => create()}
                        disabled={!ready || loading}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: !ready || loading }}
                        testID="wizard-create"
                        style={({ pressed }) => [styles.primary, styles.createInBand, (!ready || loading) && styles.primaryOff, pressed && styles.pressed]}>
                        <Text style={styles.primaryText} numberOfLines={1}>{createLabel}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              ) : (
              <View style={[styles.threeHead, PHONE_FIXES && PICK3_V2 && styles.threeHeadStacked, DARK_START && darkBand.head, DARK_START && { paddingVertical: 8 }]} testID="wizard-three-head">
                {PICK3_V2 ? (
                  <View style={styles.threeTitleCol}>
                    <Text style={[styles.threeTitle, DARK_START && darkBand.title]} numberOfLines={1}>{ASK.three}</Text>
                  </View>
                ) : (
                  <Text style={styles.threeTitle} numberOfLines={1}>{ASK.three}</Text>
                )}
                {!PICK3_V2 ? (
                  <View style={styles.trayRow}>
                    {[0, 1, 2].map((i) => {
                      const c = picked[i];
                      return c ? (
                        <Pressable key={c.id} onPress={() => setPicked((p) => p.filter((x) => x.id !== c.id))} accessibilityRole="button" accessibilityLabel={`Remove ${c.name}`}>
                          <Image source={{ uri: manifestReady ? cardThumbUrl(c.id, 'full') : '' }} style={styles.trayThumb} contentFit="cover" />
                        </Pressable>
                      ) : (
                        <View key={i} style={styles.traySlot} />
                      );
                    })}
                    <Text style={styles.trayCount}>{picked.length}/3</Text>
                  </View>
                ) : (
                <View style={styles.trayRow} testID="wizard-queue">
                  {[0, 1, 2].map((i) => (
                    <QueueSlot
                      key={picked[i]?.id ?? `empty-${i}`}
                      n={i + 1}
                      card={picked[i]}
                      big={PHONE_FIXES}
                      slotW={PHONE_FIXES ? 48 : undefined}
                      uri={picked[i] && manifestReady ? cardThumbUrl(picked[i].id, 'full') : ''}
                      onRemove={(c) => setPicked((p) => p.filter((x) => x.id !== c.id))}
                    />
                  ))}
                  <Text style={[styles.trayCount, DARK_START && darkBand.count]} accessibilityLiveRegion="polite">
                    {`${picked.length}/3`}
                  </Text>
                </View>
                )}
              </View>
              )}
              {PICK3_V2 && fullNote ? (
                <Text style={styles.fullNote} accessibilityLiveRegion="polite" testID="wizard-full-note">
                  You have picked 3. Remove one above to pick this one.
                </Text>
              ) : null}
              <View style={[styles.browse, shortScreen && styles.browseShort]} testID="wizard-browse">
                <CardBrowse
                  catalog={catalog}
                  openPicture={pictureAsk}
                  compactHeader
                  // MIC-053: three cards to a row on a phone, so three full rows show on arrival.
                  cardSize={width < Breakpoints.phone ? 'S' : undefined}
                  // The sheet's first button picks (the kit's default says "Place in pocket").
                  moreCardActions={PICK3_V2 ? undefined : () => [cardPictureAction('wizard', showToast)]}
                  cardActions={!PICK3_V2 ? undefined : (_card, b) =>
                    [pickAction, b.moreLikeThis, b.lessLikeThis, b.findSimilar, b.viewSet, b.viewIllustrator, cardPictureAction('wizard', showToast)].filter(
                      (a): a is CardAction => Boolean(a),
                    )
                  }
                  onPickCard={(_id, card) => {
                    if (!card) return;
                    if (PICK3_V2) togglePick(card);
                    else toggleLive(card);
                  }}
                  // The tile pill says Pick on a desktop; a phone's pill is too small for a word.
                  quickAction={(card) => ({
                    key: 'wizard-pick',
                    label: isPicked(card) ? '✓' : desktopPicks ? 'Pick' : '＋',
                    onPress: (c) => (PICK3_V2 ? togglePick(c) : toggleLive(c)),
                  })}
                />
              </View>
            </>
          ) : kind === 'set' ? (
            <>
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search sets"
                placeholderTextColor={Palette.muted}
                style={styles.input}
                autoCorrect={false}
                testID="wizard-query"
              />
              {set ? (
                <View style={styles.chosenSet}>
                  <Text style={styles.chosenSetName}>{set.name}</Text>
                  <Text style={styles.countLine}>
                    {loading ? 'Loading…' : `${cards.length} cards · ${Math.max(1, Math.ceil(cards.length / 9))} pages`}
                  </Text>
                </View>
              ) : null}
              <ScrollView style={styles.setList} keyboardShouldPersistTaps="handled">
                {sets
                  .filter((s) => !query.trim() || `${s.name} ${s.series}`.toLowerCase().includes(query.trim().toLowerCase()))
                  .slice(0, 40)
                  .map((s) => (
                    <Pressable
                      key={s.id}
                      onPress={() => chooseSet(s)}
                      accessibilityRole="button"
                      testID={`wizard-set-${s.id}`}
                      style={({ pressed }) => [styles.setRow, set?.id === s.id && styles.setRowOn, pressed && styles.pressed]}>
                      {s.logoUrl ? <Image source={{ uri: s.logoUrl }} style={styles.setLogo} contentFit="contain" /> : <View style={styles.setLogo} />}
                      <View style={styles.setWords}>
                        <Text style={styles.setName} numberOfLines={1}>
                          {s.name}
                        </Text>
                        <Text style={styles.setMeta} numberOfLines={1}>
                          {s.series} · {s.cardCount} cards
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                {!sets.length && loading ? <ActivityIndicator style={styles.spinner} /> : null}
              </ScrollView>
            </>
          ) : (
            <>
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={PLACEHOLDER[kind]}
                placeholderTextColor={Palette.muted}
                style={styles.input}
                autoCorrect={false}
                autoFocus
                testID="wizard-query"
              />
              <Text style={styles.countLine}>
                {loading
                  ? 'Searching…'
                  : query.trim().length < 2
                    ? 'Type a name to see every printing across all sets.'
                    : found.length
                      ? `${found.length} cards · ${Math.max(1, Math.ceil(found.length / 9))} pages`
                      : 'Nothing found. Try another spelling.'}
              </Text>
              <ScrollView style={styles.results} keyboardShouldPersistTaps="handled">
                <View style={styles.grid}>
                  {found.slice(0, 60).map((c) => (
                    <View key={c.id} testID={`wizard-card-${c.id}`} style={[styles.tile, { width: (gridW - 16) / 3 }]}>
                      <Image source={{ uri: manifestReady ? cardThumbUrl(c.id, 'full') : '' }} style={styles.tileImg} contentFit="cover" />
                    </View>
                  ))}
                </View>
              </ScrollView>
            </>
          )}
        </View>
      ) : null}

      {/* MIC-119: the three-cards step always shows Create, greyed with a hint until three are picked
          (it used to appear only at three, and 89 of 299 left the wizard with no binder). */}
      {step > 1 && !(shortScreen && kind === 'three' && desktopPicks && !refused) ? (
        <View style={[styles.foot, kind === 'three' && styles.footThree, shortScreen && styles.footShort]}>
          {refused ? (
            <View style={styles.refused}>
              <Text style={styles.refusedText}>You already have a binder. Open it, or make room for another with a free account.</Text>
              <Pressable onPress={() => router.replace('/my-binders' as Href)} accessibilityRole="button" style={styles.secondary}>
                <Text style={styles.secondaryText}>Go to my binders</Text>
              </Pressable>
            </View>
          ) : null}
          {FIRSTRUN_A && overCap && !loading ? (
            <View style={styles.capNote} testID="wizard-cap-note">
              <Text style={styles.capNoteText}>
                Your first binder holds {pageCap} pages. The first {capped.length} cards go in now; a free account has room for the other {chosen.length - capped.length}.
              </Text>
            </View>
          ) : null}
          {chosen.length > capped.length && store.tier !== 'guest' ? <Text style={styles.capLine}>The first {cardCap} cards go in. PRO holds more.</Text> : null}
          {kind === 'three' && !ready && !shortScreen ? (
            <Text style={styles.threeHint} testID="wizard-three-hint">
              Pick {3 - picked.length} more {3 - picked.length === 1 ? 'card' : 'cards'} to create your binder.
            </Text>
          ) : null}
          <Pressable
            onPress={() => create()}
            disabled={!ready || loading}
            accessibilityRole="button"
            accessibilityState={{ disabled: !ready || loading }}
            testID="wizard-create"
            style={({ pressed }) => [styles.primary, (!ready || loading) && styles.primaryOff, pressed && styles.pressed]}>
            <Text style={styles.primaryText}>{createLabel}</Text>
          </Pressable>
        </View>
      ) : null}
      {/* THE GUEST CAP (owner, 2026-11-05): a modal over the picks. Create keeps the first pages;
          an account lifts the cap; the cross goes back to the picks, where the button still says
          81 / NNN. */}
      {MODAL_SHELL ? (
        <ModalShell
          visible={capAsk}
          title={`This binder wants ${wantPages} pages`}
          subtitle={`A guest binder holds ${pageCap}. Try unlimited pages with a free account.`}
          onClose={() => setCapAsk(false)}
          testID="wizard-cap-ask"
          secondary={{ label: 'Create account', onPress: () => { setCapAsk(false); setAuthOpen(true); }, testID: 'wizard-cap-account' }}
          primary={{ label: `Create with ${capped.length} cards`, onPress: () => { setCapAsk(false); create(true); }, testID: 'wizard-cap-truncate' }}>
          <Checklist items={[{ tone: 'info', text: `Create now keeps the first ${pageCap} pages: ${capped.length} of ${chosen.length} cards.` }]} />
        </ModalShell>
      ) : null}
      <Modal visible={capAsk && !MODAL_SHELL} transparent animationType="fade" onRequestClose={() => setCapAsk(false)}>
        <View style={styles.capBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setCapAsk(false)} accessibilityLabel="Close" />
          <View style={styles.capAsk} testID="wizard-cap-ask">
            <Text style={styles.capAskTitle}>This binder wants {wantPages} pages</Text>
            <Text style={styles.refusedText}>A guest binder holds {pageCap}. Try unlimited pages with a free account.</Text>
            <View style={styles.capAskRow}>
              <Pressable onPress={() => { setCapAsk(false); create(true); }} accessibilityRole="button" testID="wizard-cap-truncate" style={({ pressed }) => [styles.primary, styles.capAskBtn, pressed && styles.pressed]}>
                <Text style={styles.primaryText}>Create binder · {capped.length} / {chosen.length} cards</Text>
              </Pressable>
              <Pressable onPress={() => { setCapAsk(false); setAuthOpen(true); }} accessibilityRole="button" testID="wizard-cap-account" style={({ pressed }) => [styles.secondary, styles.capAskBtn, styles.capAskSecondary, pressed && styles.pressed]}>
                <Text style={styles.secondaryText}>Create an account</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <AuthSheet visible={authOpen} onClose={() => setAuthOpen(false)} />
      <Toast spec={toast} onDismiss={() => setToast(null)} />
      </SafeAreaView>
    </ThemedView>
  );
}

/**
 * One place in the pick-3 queue (MIC-130). Empty: a dashed outline with its number. Filled: the card
 * itself, its number, and a remove cross (44 px to tap). A card landing pops in, so the pick is seen
 * from the grid without looking for it. Keyed by card id, so a new card mounts a new slot.
 */
function QueueSlot({ n, card, big, slotW, uri, onRemove }: { n: number; card?: CatalogCard; big: boolean; slotW?: number; uri: string; onRemove: (c: CatalogCard) => void }) {
  const [pop] = useState(() => new Animated.Value(card ? 1.18 : 1));
  useEffect(() => {
    if (card) Animated.spring(pop, { toValue: 1, friction: 4, tension: 140, useNativeDriver: false }).start();
  }, [card, pop]);
  const size = big ? { width: slotW ?? 120, height: Math.round((slotW ?? 120) * 1.4) } : styles.slotSmall;
  // A phone's 48 px queue card (phone-qa-fixes) keeps the small number, so the card still shows.
  const roomy = big && (slotW ?? 120) >= 80;
  if (!card) {
    return (
      <View style={[size, styles.slotEmpty]} accessibilityLabel={`Pick ${n} of 3, empty`}>
        <Text style={[styles.slotNum, roomy && styles.slotNumBig]}>{n}</Text>
      </View>
    );
  }
  return (
    <Animated.View style={[size, { transform: [{ scale: pop }] }]}>
      <Pressable onPress={() => onRemove(card)} accessibilityRole="button" accessibilityLabel={`Remove ${card.name}, pick ${n} of 3`} style={styles.slotFill}>
        <Image source={{ uri }} style={[styles.slotImg, big && styles.slotImgBig]} contentFit="cover" />
        {big ? (
          <>
            <View style={[styles.slotBadge, roomy && styles.slotBadgeBig]}>
              <Text style={[styles.slotBadgeText, roomy && styles.slotBadgeTextBig]}>{n}</Text>
            </View>
            <View style={styles.slotX}>
              <Text style={styles.slotXText}>✕</Text>
            </View>
          </>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  column: { width: '100%', maxWidth: WIZARD_MAX_W, alignSelf: 'center' },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: Spacing.three, paddingTop: Spacing.three, paddingBottom: Spacing.two },
  topLink: { fontSize: FontSize.control, fontWeight: Weight.semibold, color: Palette.accent },
  stepText: { fontSize: FontSize.label, fontWeight: Weight.bold, letterSpacing: 1, color: Palette.muted },
  body: { paddingHorizontal: Spacing.three, gap: Spacing.two, flex: 1 },
  h1: { marginBottom: 2 },
  bodyThree: { gap: Spacing.one },
  threeHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two, minHeight: 48 },
  threeTitle: { flexShrink: 1, fontSize: FontSize.lg, fontWeight: Weight.bold, color: Palette.ink },
  threeTitleCol: { flexShrink: 1, gap: 2 },
  threeSub: { fontSize: FontSize.sm, color: Palette.ink2 },
  trayRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  trayThumb: { width: 32, height: 45, borderRadius: 4, borderWidth: 2, borderColor: Palette.accent },
  traySlot: { width: 32, height: 45, borderRadius: 4, borderWidth: 1.5, borderStyle: 'dashed', borderColor: Palette.hairlineStrong },
  trayCount: { fontSize: FontSize.sm, fontWeight: Weight.bold, color: Palette.ink2, minWidth: 28, textAlign: 'right' },
  queueHead: { gap: Spacing.two },
  queueBand: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingTop: 8, paddingRight: 8 },
  queueSide: { gap: 4, marginLeft: Spacing.one, flexShrink: 1 },
  queueSub: { fontSize: FontSize.body, color: Palette.ink2 },
  fullNote: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink, backgroundColor: Palette.panel, borderRadius: Radius.panel, paddingHorizontal: Spacing.three, paddingVertical: 10, marginTop: Spacing.two },
  queueCount: { fontSize: FontSize.lg, fontWeight: Weight.bold, color: Palette.ink },
  // The phone keeps its one-line header (MIC-053); a desktop shows the picks at card size.
  slotSmall: { width: 32, height: 45 },
  topTap: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  threeHeadStacked: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-start', gap: 6 },
  slotEmpty: { borderRadius: 6, borderWidth: 1.5, borderStyle: 'dashed', borderColor: Palette.hairlineStrong, alignItems: 'center', justifyContent: 'center' },
  slotNum: { fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.muted },
  slotNumBig: { fontSize: FontSize.h2 },
  slotFill: { width: '100%', height: '100%' },
  slotImg: { width: '100%', height: '100%', borderRadius: 4, borderWidth: 2, borderColor: Palette.accent },
  slotImgBig: { borderRadius: 6, borderWidth: 3 },
  slotBadge: { position: 'absolute', left: 4, bottom: 4, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, backgroundColor: Palette.accent, alignItems: 'center', justifyContent: 'center' },
  slotBadgeBig: { left: 6, bottom: 6, minWidth: 28, height: 28, borderRadius: 14 },
  slotBadgeTextBig: { fontSize: FontSize.control },
  slotBadgeText: { fontSize: FontSize.label, fontWeight: Weight.bold, color: '#fff' },
  slotX: { position: 'absolute', top: -8, right: -8, width: 24, height: 24, borderRadius: 12, backgroundColor: Palette.ink, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: Palette.surface },
  slotXText: { fontSize: 13, fontWeight: Weight.bold, color: '#fff', lineHeight: 15 },
  footThree: { paddingTop: Spacing.two, paddingBottom: Spacing.three },
  footShort: { paddingTop: Spacing.one, paddingBottom: Spacing.two },
  browseShort: { minHeight: 0 },
  queueBandShort: { paddingTop: 0, gap: Spacing.two },
  createInBand: { height: 44, flex: 1, marginLeft: 'auto', paddingHorizontal: Spacing.three },
  sub: { marginBottom: Spacing.two },
  option: {
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    borderRadius: Radius.panel,
    padding: Spacing.three,
    paddingRight: 36,
    gap: 4,
    backgroundColor: Palette.surface,
  },
  optionTitle: { fontSize: FontSize.lg, fontWeight: Weight.bold, color: Palette.ink },
  optionBody: { fontSize: FontSize.body, lineHeight: 20, color: Palette.ink2 },
  chevron: { position: 'absolute', right: 14, top: '50%', marginTop: -2, fontSize: 22, color: Palette.muted },
  note: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.pill, backgroundColor: Palette.accentSoft, marginBottom: 2 },
  noteText: { fontSize: FontSize.xs, fontWeight: Weight.bold, color: Palette.accent },
  input: {
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    borderRadius: Radius.control,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    fontSize: FontSize.lg,
    color: Palette.ink,
    backgroundColor: Palette.surface,
  },
  countLine: { fontSize: FontSize.body, color: Palette.ink2, lineHeight: 20 },
  picks: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pickCount: { fontSize: FontSize.sm, fontWeight: Weight.bold, color: Palette.ink2, width: 44 },
  pickThumb: { width: 54, height: 75, borderRadius: 6, borderWidth: 2, borderColor: Palette.accent },
  results: { flex: 1, minHeight: 200 },
  browse: { flex: 1, minHeight: 320, marginHorizontal: -Spacing.three },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 100 },
  tile: { aspectRatio: 63 / 88, borderRadius: 8, overflow: 'hidden', backgroundColor: Palette.panel },
  tileOn: { borderWidth: 3, borderColor: Palette.accent },
  tileImg: { width: '100%', height: '100%' },
  tick: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: Palette.accent, alignItems: 'center', justifyContent: 'center' },
  tickText: { color: Palette.accentText, fontWeight: Weight.bold },
  setList: { flex: 1, minHeight: 200 },
  setRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 6, borderRadius: Radius.control },
  setRowOn: { backgroundColor: Palette.accentSoft },
  setLogo: { width: 64, height: 32 },
  setWords: { flex: 1, minWidth: 0 },
  setName: { fontSize: FontSize.control, fontWeight: Weight.semibold, color: Palette.ink },
  setMeta: { fontSize: FontSize.sm, color: Palette.muted },
  chosenSet: { gap: 2 },
  chosenSetName: { fontSize: FontSize.lg, fontWeight: Weight.bold, color: Palette.ink },
  spinner: { marginTop: Spacing.three },
  previewWrap: { alignItems: 'center', marginTop: Spacing.two },
  pageLine: { textAlign: 'center', fontSize: FontSize.sm, color: Palette.muted },
  refused: { gap: Spacing.two, marginTop: Spacing.two },
  capBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: Spacing.three },
  capAsk: { alignSelf: 'stretch', maxWidth: 440, gap: Spacing.two, padding: Spacing.three, borderRadius: Radius.sheet, backgroundColor: Palette.surface },
  capAskTitle: { fontSize: FontSize.md, fontWeight: Weight.bold, color: Palette.ink },
  capAskRow: { gap: Spacing.two },
  capAskBtn: { alignSelf: 'stretch', alignItems: 'center' },
  capAskSecondary: { height: 50, justifyContent: 'center', borderRadius: Radius.control },
  refusedText: { fontSize: FontSize.body, color: Palette.ink2, lineHeight: 20 },
  secondary: { alignSelf: 'flex-start', paddingVertical: 10, paddingHorizontal: 16, borderRadius: Radius.pill, borderWidth: 1.5, borderColor: Palette.accent },
  secondaryText: { color: Palette.accent, fontWeight: Weight.bold },
  foot: { padding: Spacing.three, paddingBottom: Spacing.four, gap: Spacing.two },
  capNote: { backgroundColor: Palette.accentSoft, borderRadius: Radius.control, paddingHorizontal: Spacing.three, paddingVertical: 10 },
  capNoteText: { fontSize: FontSize.sm, lineHeight: 19, color: Palette.ink },
  capLine: { fontSize: FontSize.sm, color: Palette.muted, textAlign: 'center' },
  threeHint: { fontSize: FontSize.label, color: Palette.muted, textAlign: 'center' },
  primary: { height: 50, borderRadius: Radius.control, backgroundColor: Palette.accent, alignItems: 'center', justifyContent: 'center' },
  primaryOff: { opacity: 0.4 },
  primaryText: { fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.accentText },
  pressed: { opacity: 0.7 },
});
