/**
 * Search-by-color PICKER sheet. Builds a query and hands the resulting card ids back to the browse
 * page (`onResults`), which pushes them into the CatalogBrowser as a result set — so color results
 * get the full search-result treatment (facets, multi-select, sort, card actions).
 *   · PICK    — a gradient mix bar with up to 3 draggable color STOPS (positions set the weights) +
 *               a continuous HSV picker per stop → searchByColors.
 *   · SIMILAR — seeded from a card → findSimilarByColor (warm on-device; falls back to a note).
 * Region toggle: full card face ("Full art") vs illustration window ("Art panel").
 */
import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { srgbToLab, type ColorRegion, type Lab } from 'tcgscan-browse';

import { GradientMixBar, HsvColorPicker, stopWeights, type Stop } from '@/components/color/ColorPicker';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { stopsForCard } from '@/lib/cardPalette';
import { colorIndexHolding, searchLoadedIndexes, usePokemonColorIndexes } from '@/lib/colorIndexes';
import { track } from '@/lib/analytics';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Checklist, Field, Segmented } from '@/components/ui/modal/ModalParts';
import { flag } from '@/lib/flags';

/**
 * MIC-086 ('dev'): Colour search on the one modal shell: the region as a Segmented, its help in a
 * fold, Take from a card first, the mix bar and picker, and Find matches as the footer's primary.
 */
const MODAL_SHELL = flag('modal-shell');

const REGIONS: { value: ColorRegion; label: string }[] = [
  { value: 'noborder', label: 'Full art' },
  { value: 'art', label: 'Art panel' },
];

/** What each region analyzes — shown in the "?" help (text + explainer image, from the pipeline's
 *  colors.py `explain` / MODE_INFO). */
const REGION_HELP: { label: string; desc: string; img: number; descV2?: string }[] = [
  {
    label: 'Full art, no border',
    desc: 'Uses the whole card face, illustration, text box and background. Only the outer border is ignored.',
    img: require('@/assets/images/color-help-noborder.png'),
  },
  {
    label: 'Art panel',
    desc: "Focuses on just the illustration window. Only the artwork's colors are used.",
    // Round 6 (62): the shell sheet spells it one way throughout.
    descV2: "Focuses on just the illustration window. Only the artwork's colours are used.",
    img: require('@/assets/images/color-help-art.png'),
  },
];

// Session-sticky picker state so reopening the picker resumes the last color mix + region (module
// level, mirrors the app's viewModePref/recentLangPref prefs — resets on a fresh app load).
let savedStops: Stop[] = [
  { pos: 0.2, rgb: [226, 59, 59] },
  { pos: 0.5, rgb: [59, 123, 226] },
  { pos: 0.8, rgb: [237, 226, 58] },
];
let savedRegion: ColorRegion = 'noborder';
let savedActive = 0; // which stop the HSV picker edits (open by default)

/** A pipette drawn from views, tilted the way an eyedropper sits in a hand: no icon font here. */
function Eyedropper() {
  return (
    <View style={styles.dropper}>
      <View style={styles.dropperBody}>
        <View style={styles.dropperBulb} />
        <View style={styles.dropperNeck} />
        <View style={styles.dropperTube} />
        <View style={styles.dropperTip} />
      </View>
    </View>
  );
}

export function ColorSearchSheet({
  seedCardId,
  seedName,
  paletteCardId,
  onEyedropper,
  onResults,
  onClose,
  onPicture,
  shell = MODAL_SHELL,
}: {
  /**
   * MIC-137 ('art-match', dev only): open Match a picture instead. The host passes it only under
   * the flag, on the web, with Pokemon on screen; without it the shell sheet is exactly as before.
   */
  onPicture?: () => void;
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
  seedCardId?: string;
  seedName?: string;
  /** A card the eyedropper just took: its palette lands on the mix bar as this sheet reopens. */
  paletteCardId?: string;
  /** Arm the eyedropper. The host hides this sheet so the cards underneath can be tapped. */
  onEyedropper?: () => void;
  /** The ranked result ids (nearest first) + a short label — the page shows them in the browser. */
  onResults: (ids: string[], label: string) => void;
  onClose: () => void;
}) {
  // Both Pokémon blobs, English and Japanese; the hook re-renders this as each one lands.
  const { settled: indexesSettled, failed: indexesFailed } = usePokemonColorIndexes();
  const [region, setRegion] = useState<ColorRegion>(savedRegion);
  const [stops, setStops] = useState<Stop[]>(savedStops);
  const [active, setActive] = useState<number>(savedActive); // the stop the HSV picker edits
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  /**
   * THE EYEDROPPER'S ANSWER. The host reopens this sheet with the card that was tapped, and its
   * palette becomes the mix — read with the sheet's OWN region, so switching Full art / Art panel
   * and dropping again gives the two different answers the toggle promises.
   */
  const [dropped, setDropped] = useState<string | undefined>(undefined);
  // Adjusted DURING RENDER rather than in an effect: React's own idiom for "a prop changed, fold it
  // into state", and it paints the new mix in the same pass instead of flashing the old one first.
  const holder = paletteCardId ? colorIndexHolding(paletteCardId) : null;
  if (paletteCardId && paletteCardId !== dropped && (holder || indexesSettled)) {
    setDropped(paletteCardId);
    const picked = stopsForCard(holder, paletteCardId, region);
    if (picked.length) {
      setStops(picked);
      setActive(0); // a two-colour card would leave the HSV editor pointing past the end
      setNote('');
    } else {
      // Colour is computed from the picture; a card without one in the mirror has none yet.
      setNote('Colours appear once this card has a picture. Take from another card, or mix by hand.');
    }
  }
  /**
   * WHILE THE COLOUR DATA IS STILL ON ITS WAY (owner, 2026-10-22: "Colors should auto take the
   * colors of that card"). It did, but only once the on-device blob had loaded, and the first press
   * of a session is what starts that load: for a second or more the sheet sat on the previous mix
   * with nothing said, which reads as the button not working. Now the mix is dimmed and labelled
   * until the card's palette lands, and a failed load says so instead of waiting forever.
   */
  const reading = Boolean(paletteCardId) && paletteCardId !== dropped;
  const loadFailed = indexesFailed;

  /** Switching Full art / Art panel re-reads the card that is on the bar, as the toggle promises. */
  const pickRegion = (r: ColorRegion) => {
    setRegion(r);
    if (!dropped) return;
    const picked = stopsForCard(colorIndexHolding(dropped), dropped, r);
    if (picked.length) {
      setStops(picked);
      setActive(0);
    }
  };

  // Remember the mix + region + active stop across opens (session-sticky).
  useEffect(() => {
    savedStops = stops;
    savedRegion = region;
    savedActive = active;
  }, [stops, region, active]);

  const similarUnavailable = Boolean(seedCardId) && !colorIndexHolding(seedCardId ?? '');

  const query = useMemo<Lab[]>(() => {
    const w = stopWeights(stops);
    return stops.map((s, i) => ({ ...srgbToLab(s.rgb[0], s.rgb[1], s.rgb[2]), w: w[i] })).filter((c) => c.w > 0);
  }, [stops]);

  const findMatches = async () => {
    setBusy(true);
    setNote('');
    // No `languages` argument: both helpers inherit the shared EN/JP preference, and the bound is
    // applied inside the search (server `p_lang`, or the on-device index's scan) rather than to the
    // 120 ids we get back — otherwise an EN-only collector saw roughly half a result set.
    // Both language blobs, merged by distance; the browser's own language filter narrows after.
    const ids = seedCardId
      ? (colorIndexHolding(seedCardId)?.findSimilar(seedCardId, region, 120) ?? []).map((h) => h.id)
      : searchLoadedIndexes(query, region, 120).map((h) => h.id);
    setBusy(false);
    if (ids.length) onResults(ids, seedCardId ? `Similar: ${seedName ?? 'card'}` : 'Color mix');
    else {
      setNote(shell ? 'No colour matches.' : 'No color matches.');
      // A real search the user ran returned nothing. `kind` pairs with card.search: the seed path is
      // 'similar' (findSimilarByColor); the free color mix is its own stable kind. No PII: kind only.
      track('search.no_results', { kind: seedCardId ? 'similar' : 'color' });
    }
  };

  if (shell) {
    const waiting = reading && !loadFailed;
    return (
      <ModalShell
        title={seedCardId ? `Similar by colour${seedName ? `: ${seedName}` : ''}` : 'Search by colour'}
        subtitle={seedCardId ? 'Cards whose palette is closest to this card.' : undefined}
        onClose={onClose}
        testID="color-search-v2"
        primary={{ label: busy ? 'Searching…' : 'Find matches', onPress: () => void findMatches(), busy, disabled: similarUnavailable, testID: 'color-search-v2-go' }}>
        {/* Round 6 (62): what each region looks at sits behind the (i) on its own Field, not in a fold. */}
        <Field
          label="Colours from"
          testID="color-search-v2-region-field"
          info={
            <View style={styles.v2Help}>
              {REGION_HELP.map((h) => (
                <View key={h.label} style={styles.v2HelpItem}>
                  <Image source={h.img} style={styles.v2HelpImg} contentFit="contain" />
                  <View style={styles.flex1}>
                    <Text style={styles.helpLabel}>{h.label}</Text>
                    <Text style={styles.v2Text}>{h.descV2 ?? h.desc}</Text>
                  </View>
                </View>
              ))}
            </View>
          }>
          <Segmented<ColorRegion> value={region} options={REGIONS} onChange={pickRegion} testID="color-search-v2-region" />
        </Field>

        {similarUnavailable ? (
          <Checklist items={[{ tone: 'warn', text: 'Similar by colour needs the on-device colour data, still publishing. Use the colour picker meanwhile.' }]} />
        ) : !seedCardId ? (
          <>
            {onEyedropper ? (
              <Field label="From a card">
                <View style={styles.v2CardRow}>
                  <Pressable
                    onPress={onEyedropper}
                    style={({ pressed }) => [styles.cardBtn, styles.v2CardBtn, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel="Take colours from a card on screen"
                    testID="color-take-from-card">
                    <Eyedropper />
                    <Text style={styles.cardBtnTxt}>Take from a card</Text>
                  </Pressable>
                  <Text style={[styles.v2Text, styles.flex1]}>Then tap any card on screen.</Text>
                </View>
              </Field>
            ) : null}
            {onPicture ? (
              <Field label="From a picture">
                <View style={styles.v2CardRow}>
                  <Pressable
                    onPress={onPicture}
                    style={({ pressed }) => [styles.cardBtn, styles.v2CardBtn, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel="Choose a picture to match"
                    testID="color-from-picture">
                    <Text style={styles.cardBtnTxt}>Choose a picture</Text>
                  </Pressable>
                  <Text style={[styles.v2Text, styles.flex1]}>Cards in its colours and mood.</Text>
                </View>
              </Field>
            ) : null}
            <Field label="Or mix by hand" hint={reading ? (loadFailed ? 'The colour data did not load. Check the connection and try again.' : 'Reading this card’s colours…') : 'Drag a stop to reweight it; pick its colour below.'}>
              <View style={waiting ? styles.waiting : undefined} pointerEvents={waiting ? 'none' : 'auto'}>
                <GradientMixBar stops={stops} active={active} onChange={setStops} onActive={setActive} />
                <HsvColorPicker rgb={stops[active].rgb} onChange={(rgb) => setStops((prev) => prev.map((s, i) => (i === active ? { ...s, rgb } : s)))} />
              </View>
            </Field>
          </>
        ) : null}

        {note ? <Checklist items={[{ tone: 'info', text: note }]} /> : null}
      </ModalShell>
    );
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.headerRow}>
            <Text style={styles.title} numberOfLines={1}>
              {seedCardId ? `Similar by color${seedName ? ` · ${seedName}` : ''}` : 'Search by color'}
            </Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <Text style={styles.close}>✕</Text>
            </Pressable>
          </View>

          <View style={styles.regionRow}>
            {REGIONS.map((r) => {
              const on = r.value === region;
              return (
                <Pressable key={r.value} onPress={() => pickRegion(r.value)} style={[styles.regionBtn, on && styles.regionBtnOn]}>
                  <Text style={[styles.regionTxt, on && styles.regionTxtOn]}>{r.label}</Text>
                </Pressable>
              );
            })}
            <View style={styles.spacer} />
            <Pressable
              onPress={() => setShowHelp((v) => !v)}
              style={[styles.helpBtn, showHelp && styles.helpBtnOn]}
              hitSlop={8}
              accessibilityLabel="What do Full art and Art panel analyze?">
              <Text style={[styles.helpTxt, showHelp && styles.helpTxtOn]}>?</Text>
            </Pressable>
          </View>

          {showHelp ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.help}
              contentContainerStyle={styles.helpContent}>
              {REGION_HELP.map((h) => (
                <View key={h.label} style={styles.helpItem}>
                  <Image source={h.img} style={styles.helpImg} contentFit="contain" />
                  <View style={styles.helpText}>
                    <Text style={styles.helpLabel}>{h.label}</Text>
                    <Text style={styles.helpDesc}>{h.desc}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
          ) : null}

          {similarUnavailable ? (
            <Text style={styles.msg}>
              Similar-by-color needs the on-device color data (still publishing). Use the color picker meanwhile.
            </Text>
          ) : !seedCardId ? (
            <View style={styles.picker}>
              {/* START FROM A REAL CARD, as the obvious way in (owner, 2026-10-14). Mixing three
                  colours from nothing is the hard way to ask "more cards like this one looks"; a
                  card already IS a palette. The hand mix below stays as the second path. */}
              {onEyedropper ? (
                <View style={styles.cardRow}>
                  <Pressable
                    onPress={onEyedropper}
                    style={({ pressed }) => [styles.cardBtn, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel="Take colours from a card on screen"
                    testID="color-take-from-card">
                    <Eyedropper />
                    <Text style={styles.cardBtnTxt}>Take from a card</Text>
                  </Pressable>
                  <Text style={styles.cardBtnHelp}>Then tap any card on screen: in your binder, the dock or the results.</Text>
                </View>
              ) : null}
              <Text style={styles.hint}>
                {reading
                  ? loadFailed
                    ? 'The colour data did not load. Check the connection and press Colors again.'
                    : 'Reading this card’s colours…'
                  : 'Or mix by hand: drag a stop to reweight, pick its colour below'}
              </Text>
              <View style={reading && !loadFailed ? styles.waiting : undefined} pointerEvents={reading && !loadFailed ? 'none' : 'auto'}>
                <GradientMixBar stops={stops} active={active} onChange={setStops} onActive={setActive} />
                <HsvColorPicker
                  rgb={stops[active].rgb}
                  onChange={(rgb) => setStops((prev) => prev.map((s, i) => (i === active ? { ...s, rgb } : s)))}
                />
              </View>
            </View>
          ) : (
            <Text style={styles.msg}>Find cards whose palette is closest to this card.</Text>
          )}


          {note ? <Text style={styles.note}>{note}</Text> : null}

          <Pressable
            onPress={findMatches}
            disabled={busy || similarUnavailable}
            style={({ pressed }) => [styles.searchBtn, (busy || similarUnavailable) && styles.searchBtnOff, pressed && styles.pressed]}
            accessibilityRole="button">
            <Text style={styles.searchBtnText}>{busy ? 'Searching…' : 'Find matches'}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, flexWrap: 'wrap' },
  cardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.four,
    paddingVertical: Spacing.two,
    borderRadius: Radius.pill,
    backgroundColor: Palette.accent,
  },
  cardBtnTxt: { color: Palette.accentText, fontSize: FontSize.control, fontWeight: Weight.bold },
  cardBtnHelp: { flex: 1, minWidth: 180, color: Palette.muted, fontSize: FontSize.xs, lineHeight: 16 },
  dropper: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
  dropperBody: { alignItems: 'center', transform: [{ rotate: '45deg' }] },
  dropperBulb: { width: 7, height: 7, borderRadius: 2, backgroundColor: Palette.accentText },
  dropperNeck: { width: 9, height: 2, backgroundColor: Palette.accentText },
  dropperTube: { width: 4, height: 8, backgroundColor: Palette.accentText },
  dropperTip: { width: 0, height: 0, borderLeftWidth: 2, borderRightWidth: 2, borderTopWidth: 4, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: Palette.accentText },
  backdrop: { flex: 1, backgroundColor: Palette.scrim45, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Palette.surface,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.six,
    gap: Spacing.three,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { flex: 1, fontSize: FontSize.body, fontWeight: Weight.bold, color: Palette.ink },
  close: { fontSize: FontSize.md, color: Palette.muted, paddingHorizontal: Spacing.two },
  regionRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  regionBtn: { paddingVertical: 6, paddingHorizontal: Spacing.three, borderRadius: Radius.pill, backgroundColor: Palette.panel },
  regionBtnOn: { backgroundColor: Palette.accent },
  regionTxt: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.ink2 },
  regionTxtOn: { color: Palette.accentText },
  spacer: { flex: 1 },
  helpBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  helpBtnOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  helpTxt: { fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.ink2 },
  helpTxtOn: { color: Palette.accentText },
  help: { borderRadius: Radius.control, backgroundColor: Palette.panel },
  helpContent: { flexDirection: 'row', gap: Spacing.four, padding: Spacing.three, alignItems: 'center' },
  helpItem: { flexDirection: 'row', gap: Spacing.three, alignItems: 'center' },
  helpImg: { width: 265, height: 460, borderRadius: Radius.control, backgroundColor: Palette.surface },
  helpText: { width: 150, gap: Spacing.one },
  helpLabel: { fontSize: FontSize.body, fontWeight: Weight.bold, color: Palette.ink },
  helpDesc: { fontSize: FontSize.control, lineHeight: 19, color: Palette.ink2 },
  picker: { gap: Spacing.two },
  hint: { fontSize: FontSize.xs, color: Palette.muted },
  waiting: { opacity: 0.35 },
  msg: { fontSize: FontSize.control, color: Palette.muted },
  note: { fontSize: FontSize.control, color: Palette.muted, textAlign: 'center' },
  searchBtn: { paddingVertical: Spacing.two, borderRadius: Radius.pill, backgroundColor: Palette.accent, alignItems: 'center' },
  searchBtnOff: { opacity: 0.5 },
  searchBtnText: { fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.accentText },
  pressed: { opacity: 0.7 },
  // MIC-086 shell
  flex1: { flex: 1, minWidth: 0 },
  v2Text: { fontSize: FontSize.label, lineHeight: 18, color: Palette.ink2 },
  v2Help: { gap: Spacing.three },
  v2HelpItem: { flexDirection: 'row', gap: Spacing.three, alignItems: 'center' },
  v2HelpImg: { width: 96, height: 166, borderRadius: Radius.control, backgroundColor: Palette.surface },
  v2CardRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  v2CardBtn: { minHeight: 44 },
});
