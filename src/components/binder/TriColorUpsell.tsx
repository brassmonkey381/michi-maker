/**
 * Upsell shown when a FREE user taps the locked "Color match · tri-color" composer method in the
 * AutoFill sheet. A 3-step SLIDING flow that is a genuine LIVE demo of the paid Tri-Color Search —
 * everything is computed client-side from the loaded catalog + colour engine:
 *
 *   1. The picker  — the actual `GradientMixBar` + `HsvColorPicker`. Drag the three stops; the
 *                    colour mix drives a real `searchByColors` (debounced) behind the scenes.
 *   2. The match   — the closest REAL card the search returns for that mix, beside the swatches.
 *   3. The results — a binder page of the real cards the search returned, revealed one by one.
 *
 * Because pages 2 & 3 read off the same live query, dragging a colour on page 1 changes the match
 * and the results. CTA routes to /plans. The gate itself lives in AutoFillSheet (this is the sell).
 *
 * IT RUNS FOR GUESTS TOO. Slides 2 and 3 used to require the loaded catalog, which is a signed-in
 * perk, so a guest got two permanently blank pages: the picker dragged and nothing ever appeared —
 * a demo that silently demonstrated nothing, to exactly the audience it exists to convert.
 *
 * Nothing here actually needed the catalog. `searchByColors` already falls back to the
 * `search_by_colors` server RPC when no on-device index is loaded, and that RPC is granted to anon;
 * card thumbnails resolve from an id alone. The only genuinely catalog-shaped need was card
 * METADATA — `rarity`, to keep the walkthrough on full-art cards, plus the match's name and set —
 * and `fetchCardsByIds` reads those same columns over PostgREST with the anon key. So the demo is
 * ungated (see resolveDemoCards): warm users take the local catalog, everyone else the server.
 *
 * Tri-colour itself stays PRO. Only the SELL is open to everyone, which is the point of a sell.
 */
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { fetchCardsByIds, searchByColors, srgbToLab, useColorIndex, type Lab } from 'tcgscan-browse';

import { GradientMixBar, HsvColorPicker, rgbToHex, stopWeights, type Stop } from '@/components/color/ColorPicker';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { sheet } from '@/constants/ui';
import { TRIAL_CTA_LABEL } from '@/data/subscriptions';
import { useTrial } from '@/hooks/use-trial';
import { track } from '@/lib/analytics';
import type { Catalog } from '@/lib/catalog';
import { cardThumbUrl, useImageManifest } from '@/lib/catalogConfig';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { flag } from '@/lib/flags';

/** MIC-086 ('dev'): the tri-colour sell on the one modal shell; Back / Next / the plan button in its footer. */
const MODAL_SHELL = flag('modal-shell');

// The palette the flow opens on: purple → magenta → orange (the colours the story names).
const TRIAD: Stop[] = [
  { pos: 0.2, rgb: [108, 77, 255] },
  { pos: 0.5, rgb: [214, 74, 168] },
  { pos: 0.8, rgb: [251, 140, 78] },
];

// Full-art / chase rarity tiers — the gorgeous cards to showcase. Substring match (case-insensitive)
// so it's robust across eras/naming: Illustration Rare + Special Illustration Rare, Ultra Rare
// (full-art ex/Trainer), Hyper Rare, Secret Rare, Rainbow, Shiny, Amazing, Radiant, explicit Full
// Art, Character/Trainer-Gallery, gold secrets. Deliberately TIGHTER than data/premiumRarity's
// isPremiumRarity, which lets through Rare Holo V/GX and other non-full-art "premium" tiers.
const AESTHETIC_RARITY = [
  'illustration',
  'ultra rare',
  'hyper rare',
  'secret',
  'rainbow',
  'amazing',
  'radiant',
  'shiny',
  'full art',
  'character',
  'trainer gallery',
  'gold',
];
function isAesthetic(rarity: string | undefined | null): boolean {
  const r = (rarity ?? '').toLowerCase();
  return AESTHETIC_RARITY.some((k) => r.includes(k));
}

// Safety net if the colour search yields too few full-arts: hand-picked chase cards (all Special
// Illustration / full-art tier) so the page is never padded with plain rarities. Ids from
// data/exampleCollection.ts.
const FALLBACK_IDS = ['517045', '610516', '590026', '509980', '517017', '662184'];

/** The card fields the walkthrough needs, from either source. */
type DemoCard = { name: string; setName: string; rarity: string };

/**
 * Metadata for a batch of ids, warm OR cold.
 *
 * Signed-in users have the catalog in memory, so use it — free and instant. Everyone else reads
 * the same columns over PostgREST with the anon key. That second path is the whole reason a guest
 * now sees a real demo instead of two blank slides.
 */
async function resolveDemoCards(
  ids: string[],
  catalog: Catalog | null | undefined,
): Promise<Map<string, DemoCard>> {
  if (catalog) {
    const m = new Map<string, DemoCard>();
    for (const id of ids) {
      const c = catalog.getCard(id);
      if (c) m.set(id, { name: c.name, setName: c.setName, rarity: c.rarity });
    }
    return m;
  }
  const rows = await fetchCardsByIds(ids);
  return new Map(rows.map((c) => [c.id, { name: c.name, setName: c.setName, rarity: c.rarity }]));
}

export function TriColorUpsell({
  visible,
  onClose,
  catalog,
  /** Runs just before navigating to /plans — close the covering AutoFill sheet so /plans shows. */
  onBeforeUpgrade,
  shell = MODAL_SHELL,
}: {
  visible: boolean;
  onClose: () => void;
  catalog: Catalog | null | undefined;
  onBeforeUpgrade?: () => void;
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
}) {
  const router = useRouter();
  const trial = useTrial();
  const { height: winH } = useWindowDimensions();
  useImageManifest(); // so cardThumbUrl resolves once the hashed manifest hydrates
  useColorIndex(true); // warm the on-device colour index so searchByColors has a path

  const [step, setStep] = useState(0);
  const [pagerW, setPagerW] = useState(0);
  const [tx] = useState(() => new Animated.Value(0));
  const pagerH = Math.min(440, Math.round(winH * 0.64));

  // The live colour mix (shared by all three slides).
  const [stops, setStops] = useState<Stop[]>(TRIAD);
  const [active, setActive] = useState(0);
  const query = useMemo<Lab[]>(() => {
    const w = stopWeights(stops);
    return stops.map((s, i) => ({ ...srgbToLab(s.rgb[0], s.rgb[1], s.rgb[2]), w: w[i] })).filter((c) => c.w > 0);
  }, [stops]);

  useEffect(() => {
    Animated.timing(tx, { toValue: -step * pagerW, duration: 300, useNativeDriver: true }).start();
  }, [step, pagerW, tx]);

  useEffect(() => {
    if (visible) setStep(0); // eslint-disable-line react-hooks/set-state-in-effect
  }, [visible]);

  // Live results for the current mix — the exact `searchByColors` the real Tri-Color Search runs,
  // debounced so dragging a stop doesn't fire a request per frame.
  const [results, setResults] = useState<string[] | null>(null);
  /** Resolved metadata for whatever the current mix returned (see resolveDemoCards). */
  const [cards, setCards] = useState<Map<string, DemoCard>>(new Map());
  // Emit the demo funnel event once per open — the mix reruns searchByColors on every drag, so a
  // per-search emit would spam. Reset when the sheet closes so the next open counts again.
  const searchTracked = useRef(false);
  useEffect(() => {
    if (!visible) {
      searchTracked.current = false;
      return;
    }
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    if (!searchTracked.current) {
      searchTracked.current = true;
      track('demo.tricolor_search', { surface: 'tricolor_upsell' });
    }
    let alive = true;
    const t = setTimeout(() => {
      // Rank deep, then keep ONLY the aesthetic full-art / chase rarities (isAesthetic) that have a
      // real mirrored cover — so the whole walkthrough shows gorgeous cards, never plain ones.
      // Full-art region ('noborder') matches on the whole illustration.
      searchByColors(query, 'noborder', { limit: 200 })
        .then(async (ids) => {
          if (!alive) return;
          const meta = await resolveDemoCards(ids, catalog);
          if (!alive) return;
          const nice = ids.filter((id) => {
            const c = meta.get(id);
            return c && isAesthetic(c.rarity) && cardThumbUrl(id, 245);
          });
          // Never drop to plain rarities: pad a thin result from the curated (also full-art)
          // fallback rather than backfilling with non-aesthetic cards.
          const chosen = nice.length >= 9 ? nice : [...nice, ...FALLBACK_IDS.filter((f) => !nice.includes(f))];
          const final = chosen.length ? chosen : FALLBACK_IDS;
          // The padding ids need captions too, or the match slide loses its name when a mix is thin.
          const missing = final.filter((id) => !meta.has(id));
          if (missing.length) {
            for (const [id, c] of await resolveDemoCards(missing, catalog)) meta.set(id, c);
            if (!alive) return;
          }
          setCards(meta);
          setResults(final);
        })
        .catch(() => alive && setResults(FALLBACK_IDS));
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [visible, catalog, query]);

  const goTo = (i: number) => setStep(Math.max(0, Math.min(2, i)));
  const upgrade = () => {
    onClose();
    onBeforeUpgrade?.();
    router.push('/plans');
  };

  const heroId = results?.[0];
  const heroCard = heroId ? cards.get(heroId) : undefined;

  if (shell) {
    const cta = !trial.loading && trial.state === 'eligible' ? TRIAL_CTA_LABEL : 'See plans';
    return (
      <ModalShell
        visible={visible}
        title="Color match · tri-color"
        subtitle="A PRO search. Drag the colours to try it."
        onClose={onClose}
        width={460}
        testID="tricolor-v2"
        secondary={step > 0 ? { label: '‹ Back', onPress: () => goTo(step - 1), testID: 'tricolor-back' } : undefined}
        primary={step < 2 ? { label: 'Next ›', onPress: () => goTo(step + 1), testID: 'tricolor-next' } : { label: cta, onPress: upgrade, testID: 'tricolor-cta' }}>
        <View style={[styles.viewport, { height: pagerH }]} onLayout={(e) => setPagerW(e.nativeEvent.layout.width)}>
          <Animated.View style={[styles.row, { width: pagerW * 3, transform: [{ translateX: tx }] }]}>
            <Slide width={pagerW} shell>
              <SlidePicker stops={stops} active={active} onChange={setStops} onActive={setActive} shell />
            </Slide>
            <Slide width={pagerW} shell>
              <SlideMatch cardId={heroId} name={heroCard?.name} setName={heroCard?.setName} stops={stops} shell />
            </Slide>
            <Slide width={pagerW} shell>
              <SlideResults results={results} pagerW={pagerW} active={step === 2} shell />
            </Slide>
          </Animated.View>
        </View>
        <View style={[styles.dots, styles.dotsCentre]} accessibilityLabel={`Step ${step + 1} of 3`}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={[styles.dot, i === step && styles.dotOn]} />
          ))}
        </View>
      </ModalShell>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={sheet.dialogBackdrop} onPress={onClose}>
        <Pressable onPress={(e) => e.stopPropagation()} style={styles.wrap}>
          <ThemedView type="backgroundElement" style={styles.card}>
            <View style={styles.header}>
              <ThemedText type="subtitle" style={styles.title}>
                Color match · tri-color <Text style={styles.pro}>PRO</Text>
              </ThemedText>
              <Pressable onPress={onClose} hitSlop={8}>
                <ThemedText type="link" themeColor="textSecondary">
                  Close
                </ThemedText>
              </Pressable>
            </View>

            <View
              style={[styles.viewport, { height: pagerH }]}
              onLayout={(e) => setPagerW(e.nativeEvent.layout.width)}>
              <Animated.View style={[styles.row, { width: pagerW * 3, transform: [{ translateX: tx }] }]}>
                <Slide width={pagerW}>
                  <SlidePicker stops={stops} active={active} onChange={setStops} onActive={setActive} />
                </Slide>
                <Slide width={pagerW}>
                  <SlideMatch cardId={heroId} name={heroCard?.name} setName={heroCard?.setName} stops={stops} />
                </Slide>
                <Slide width={pagerW}>
                  <SlideResults results={results} pagerW={pagerW} active={step === 2} />
                </Slide>
              </Animated.View>
            </View>

            <View style={styles.footer}>
              <Pressable onPress={() => goTo(step - 1)} disabled={step === 0} hitSlop={8}>
                <Text style={[styles.back, step === 0 && styles.hidden]}>‹ Back</Text>
              </Pressable>
              <View style={styles.dots}>
                {[0, 1, 2].map((i) => (
                  <View key={i} style={[styles.dot, i === step && styles.dotOn]} />
                ))}
              </View>
              {step < 2 ? (
                <Pressable onPress={() => goTo(step + 1)} style={styles.nextBtn} hitSlop={8}>
                  <Text style={styles.nextText}>Next ›</Text>
                </Pressable>
              ) : (
                <Pressable onPress={upgrade} style={styles.ctaBtn} hitSlop={8}>
                  <Text style={styles.ctaText}>{!trial.loading && trial.state === 'eligible' ? TRIAL_CTA_LABEL : 'See plans'}</Text>
                </Pressable>
              )}
            </View>
          </ThemedView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** One page of the flow — vertical-scrolls if a device is short so nothing ever clips. */
function Slide({ width, shell, children }: { width: number; /** MIC-086 round 6: on the shell, no side inset (one left edge with the title). */ shell?: boolean; children: ReactNode }) {
  return (
    <View style={{ width }}>
      <ScrollView style={styles.slideScroll} contentContainerStyle={[styles.slideBody, shell && styles.slideBodyShell]} showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
    </View>
  );
}

// ---- Slide 1: the real picker ------------------------------------------------

function SlidePicker({
  stops,
  active,
  onChange,
  onActive,
  shell,
}: {
  stops: Stop[];
  active: number;
  onChange: (s: Stop[]) => void;
  onActive: (i: number) => void;
  shell?: boolean;
}) {
  const setActiveRgb = (rgb: [number, number, number]) =>
    onChange(stops.map((s, i) => (i === active ? { ...s, rgb } : s)));
  return (
    <>
      <StepHead n={1} kicker="The picker" title="Mix up to three colours" shell={shell} />
      <ThemedText type="small" themeColor="textSecondary" style={styles.lead}>
        {shell
          ? 'Drag the stops to weight each colour.'
          : 'Drag the stops to weight each colour. This is the exact tool the search runs on, no energy type, just the palette you want.'}
      </ThemedText>
      <View style={styles.pickerWrap}>
        <GradientMixBar stops={stops} active={active} onChange={onChange} onActive={onActive} />
        <HsvColorPicker rgb={stops[active].rgb} onChange={setActiveRgb} />
      </View>
    </>
  );
}

// ---- Slide 2: the closest real card -----------------------------------------

function SlideMatch({
  cardId,
  name,
  setName,
  stops,
  shell,
}: {
  /** Only the id is needed — the thumbnail resolves from it, and the caption comes in separately. */
  cardId: string | undefined;
  name?: string;
  setName?: string;
  stops: Stop[];
  shell?: boolean;
}) {
  return (
    <>
      <StepHead n={2} kicker="The match" title="A real card in your palette" shell={shell} />
      <ThemedText type="small" themeColor="textSecondary" style={styles.lead}>
        {shell
          ? 'Here’s the closest match to your mix.'
          : 'Tri-color reads each card’s actual artwork. Here’s the closest match to your mix, the same card the paid search puts first.'}
      </ThemedText>
      <View style={styles.matchWrap}>
        <View style={styles.swatchCol}>
          {stops.map((s, i) => (
            <View key={i} style={[styles.swatchSm, { backgroundColor: rgbToHex(s.rgb) }]} />
          ))}
        </View>
        <View style={styles.heroCard}>
          {cardId ? (
            <Image source={{ uri: cardThumbUrl(cardId, 640) }} style={styles.heroImg} resizeMode="cover" />
          ) : (
            <View style={styles.heroLoading} />
          )}
        </View>
      </View>
      {name ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.matchCaption}>
          {name}
          {setName ? ` · ${setName}` : ''}
        </ThemedText>
      ) : null}
    </>
  );
}

// ---- Slide 3: the real search results as a binder page ----------------------

function SlideResults({ results, pagerW, active, shell }: { results: string[] | null; pagerW: number; active: boolean; shell?: boolean }) {
  const gridW = Math.min(pagerW - Spacing.four * 2, 300);
  const cell = Math.floor((gridW - GRID_GAP * 2) / 3);
  const cellH = Math.round(cell * 1.39);
  const ids = (results ?? []).slice(0, 9);

  return (
    <>
      <StepHead n={3} kicker="The results" title="Your page, palette-matched" shell={shell} />
      <ThemedText type="small" themeColor="textSecondary" style={styles.lead}>
        {shell
          ? 'The real cards the Tri-Color Search returns for your mix.'
          : 'The real cards the Tri-Color Search returns for your mix, a whole binder page in your exact colours, composed in one tap.'}
      </ThemedText>
      <View style={[styles.grid, { width: cell * 3 + GRID_GAP * 2 }]}>
        {Array.from({ length: 9 }, (_, i) => {
          const id = ids[i];
          const pocket = (
            <View style={[styles.pocket, { width: cell, height: cellH }]}>
              {!results ? (
                <View style={styles.pocketLoading} />
              ) : id ? (
                <Image source={{ uri: cardThumbUrl(id, 245) }} style={{ width: cell, height: cellH }} resizeMode="cover" />
              ) : (
                <View style={styles.pocketLoading} />
              )}
            </View>
          );
          return results && active ? (
            <Reveal key={i} delay={i * 70}>
              {pocket}
            </Reveal>
          ) : (
            <View key={i}>{pocket}</View>
          );
        })}
      </View>
      <ThemedText type="small" themeColor="textSecondary" style={[styles.hintCenter, shell && styles.hintLeft]}>
        {shell ? 'Free keeps Color by type.' : 'Unlock this with PRO. Free keeps “Color by type”.'}
      </ThemedText>
    </>
  );
}

function Reveal({ delay, children }: { delay: number; children: ReactNode }) {
  const [a] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 340, delay, useNativeDriver: true }).start();
  }, [a, delay]);
  return (
    <Animated.View style={{ opacity: a, transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }] }}>
      {children}
    </Animated.View>
  );
}

function StepHead({ n, kicker, title, shell }: { n: number; kicker: string; title: string; shell?: boolean }) {
  return (
    <View style={styles.stepHead}>
      {/* Round 6 (row 64): on the shell the dots already say which step, so the kicker drops "n / 3". */}
      <Text style={[styles.kicker, MODAL_SHELL && styles.kicker13, shell && styles.kickerShell]}>
        {shell ? kicker.toUpperCase() : `${n} / 3 · ${kicker.toUpperCase()}`}
      </Text>
      <ThemedText type="subtitle" style={styles.stepTitle}>
        {title}
      </ThemedText>
    </View>
  );
}

const GRID_GAP = 5;

const styles = StyleSheet.create({
  wrap: { width: '100%', maxWidth: 460, maxHeight: '92%' },
  card: { borderRadius: Radius.sheet, padding: Spacing.four, gap: Spacing.three, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: FontSize.h2, lineHeight: 26 },
  pro: { fontSize: FontSize.sm, color: '#6C4DFF', fontWeight: '800', letterSpacing: 0.5 },

  viewport: { overflow: 'hidden' },
  row: { flexDirection: 'row', height: '100%' },
  slideScroll: { flex: 1 },
  slideBody: { paddingHorizontal: Spacing.one, paddingBottom: Spacing.two, gap: Spacing.two },
  slideBodyShell: { paddingHorizontal: 0 },

  stepHead: { gap: 3, marginBottom: Spacing.one },
  kicker: { fontSize: FontSize.sm, letterSpacing: 1, color: '#6C4DFF', fontWeight: '800' },
  kicker13: { fontSize: FontSize.label },
  kickerShell: { fontSize: FontSize.label, color: Palette.accent },
  dotsCentre: { alignSelf: 'center' },
  stepTitle: { fontSize: FontSize.lg, lineHeight: 26 },
  lead: { fontSize: FontSize.body, lineHeight: 21 },
  hintCenter: { fontSize: FontSize.body, textAlign: 'center', lineHeight: 20, marginTop: Spacing.one },
  hintLeft: { textAlign: 'left' },

  pickerWrap: { gap: Spacing.two, marginTop: Spacing.one },

  // Slide 2 hero
  matchWrap: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.three, marginTop: Spacing.two },
  swatchCol: { gap: Spacing.two },
  swatchSm: { width: 30, height: 30, borderRadius: Radius.thumb, borderWidth: 2, borderColor: '#FFFFFF' },
  heroCard: { width: 150, height: 209, borderRadius: Radius.control, overflow: 'hidden', backgroundColor: Palette.panel },
  heroImg: { width: 150, height: 209 },
  heroLoading: { flex: 1, backgroundColor: Palette.panel },
  matchCaption: { fontSize: FontSize.body, textAlign: 'center', marginTop: Spacing.two },

  // Slide 3 grid
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP, alignSelf: 'center', marginTop: Spacing.one },
  pocket: { borderRadius: Radius.thumb, overflow: 'hidden', backgroundColor: Palette.panel },
  pocketLoading: { flex: 1, backgroundColor: Palette.panel },

  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: Spacing.one },
  back: { fontSize: FontSize.md, fontWeight: Weight.semibold, color: Palette.muted, paddingVertical: Spacing.one },
  hidden: { opacity: 0 },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: Palette.hairlineStrong },
  dotOn: { backgroundColor: Palette.accent, width: 22 },
  nextBtn: { paddingVertical: Spacing.two, paddingHorizontal: Spacing.three },
  nextText: { fontSize: FontSize.md, fontWeight: Weight.bold, color: Palette.accent },
  ctaBtn: { backgroundColor: Palette.accent, paddingVertical: Spacing.three, paddingHorizontal: Spacing.five, borderRadius: Radius.pill },
  ctaText: { color: Palette.accentText, fontWeight: Weight.bold, fontSize: FontSize.md },
});
