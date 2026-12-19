/**
 * THE PAGE BAR: what THIS page's pockets wear, on the page itself.
 *
 * Owner direction, 2026-09-14: binder-wide settings and defaults stay behind the gear, the
 * title and description stay behind the page's title, and the page-level colour choices (the
 * sleeves round its cards, the backing under its art) sit in a subtle toolbar attached to the
 * page, the way the pocket's tools attach to the pocket. Two chips, each showing the colour in
 * effect (the page's own, else the binder's, else bare); pressing one opens the same three-state
 * row the page dialog has (a colour, None, Use binder's) in a small card anchored under it.
 *
 * Drawn only on the page being edited, floating over its bottom edge so it costs the page no
 * height. The card is a transparent Modal placed at window coordinates, so it is never clipped
 * by the column or the scroller and closes on a tap anywhere else.
 */
import { Image } from 'expo-image';
import { useRef, useState, type Ref } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type View as ViewType } from 'react-native';

import { PillButton, Seg, WearRow } from '@/components/binder/inspector/controls';
import { MatPanel } from '@/components/binder/inspector/MatPanel';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BinderSurface, FontSize, Palette, Radius, Shadows, Weight } from '@/constants/theme';
import { ART_VIEWS, type ArtViewSetting, PAGE_ART_VIEWS, resolveArtView } from '@/data/artView';
import type { DemoBinder, DemoPage } from '@/data/binderTypes';
import { withMatStyle } from '@/data/matStyle';
import { isImageRef, resolveWear } from '@/data/pageStyle';
import { SELECT_GLYPH, SELECT_ON, SELECT_ON_TEXT, SELECT_WORD } from '@/constants/selectButton';
import { useBinders } from '@/store/binders';
import { Segmented } from '@/components/ui/modal/ModalParts';
import { ActionRows } from '@/components/ui/modal/parts/B';
import { flag } from '@/lib/flags';

/**
 * MIC-086 ('dev'): a bar of chips and a popover card, so it keeps its own container. The chips
 * grow to a 44 pt target (32 drawn plus the 6 pt hit slop each side) with 13 pt words, and the
 * art view picker is the shared Segmented.
 */
const MODAL_SHELL = flag('modal-shell');

type Kind = 'background' | 'sleeve' | 'artBacking' | 'artView';

/** Wide enough for Colour, the swatch, Picture and None on one line; narrower only on a phone. */
const CARD_W = 460;
/** The card's height before it has been measured: about one title and one row. */
const CARD_H_GUESS = 96;

export interface PageSelect {
  /** Select mode is on: taps on pockets add to the selection instead of opening them. */
  on: boolean;
  /** How many pockets are selected. */
  count: number;
  onToggle: () => void;
  /** Open the actions for the selection. */
  onActions: () => void;
}

export interface PageArtViews {
  /** ART VIEWS ARE PRO (owner, 2026-10-24): the picker shows, dimmed, and a tap says why. */
  locked: boolean;
  onLocked: () => void;
}

export function PageWearBar({
  binder,
  page,
  select,
  artViews,
  hint = false,
  barRef,
}: {
  binder: DemoBinder;
  page: DemoPage;
  /** The bar's own box, for the host's one-time hint to sit just above it. */
  barRef?: Ref<ViewType>;
  /** The Art view chip (owner, 2026-10-24): how this page shows its cards, on the page's own bar. */
  artViews?: PageArtViews;
  /** A one-time hint is pointing at this bar (data/editorHints): ring it. */
  hint?: boolean;
  /** The multi-select chip, when this page can be selected on. */
  select?: PageSelect;
}) {
  const store = useBinders();
  const { width: winW, height: winH } = useWindowDimensions();
  // ON A PHONE THE BAR WRAPS instead of scrolling (owner, 2026-10-29): a sideways scroll hides
  // chips with no sign that there are more. Two rows show every one.
  const narrow = winW < 500;
  // ICONS ONLY WHEN THE WORDS DO NOT FIT (MIC-039 p07): beside a dealt hand at 1280-1440 the row
  // with labels was wider than the page it sits on and scrolled, cutting "Select" to "Sele". The
  // labelled width is measured while the words show; if it overflows the bar, every chip drops
  // its word, as on a phone, instead of one being cut mid-word.
  const [barW, setBarW] = useState(0);
  const [labelledW, setLabelledW] = useState(0);
  const compact = narrow || (barW > 0 && labelledW > barW + 1);
  const [open, setOpen] = useState<{ kind: Kind; x: number; top: number; bottom: number } | null>(null);
  // The card's real height, once drawn: placed above the bar it has to clear the whole bar, and a
  // guess put it over the chips (the first draw sat 150px up and covered the row it came from).
  const [cardH, setCardH] = useState(CARD_H_GUESS);
  const refs = { background: useRef<ViewType>(null), sleeve: useRef<ViewType>(null), artBacking: useRef<ViewType>(null) };
  const artViewRef = useRef<ViewType>(null);
  // The page's own choice (or the binder's, inherited) and what that comes to on screen.
  const artView = page.artView ?? 'inherit';
  const shownView = resolveArtView(page.artView, binder.pageStyle?.artView) ?? 'card';
  const artViewLabel = ART_VIEWS.find((v) => v.id === shownView)?.label ?? 'Full card';

  const background = page.backgroundColor ?? BinderSurface.mat;
  // The page's mat popover (matStyle.ts): folded under the view picker until asked for.
  const [matOpen, setMatOpen] = useState(false);
  // MIC-092 (owner, 2026-12-19): picking a view that has options (the art window's mats) keeps the
  // panel open on them, so the next edit is right there. A view with nothing to set closes it.
  const keepOpenFor = (id: ArtViewSetting | 'inherit') => {
    const next = resolveArtView(id === 'inherit' ? null : id, binder.pageStyle?.artView) ?? 'card';
    if (next === 'window') setMatOpen(true);
    else setOpen(null);
  };
  const sleeve = resolveWear(page.sleeve, binder.pageStyle?.sleeve);
  const backing = resolveWear(page.artBacking, binder.pageStyle?.artBacking);

  const show = (kind: Kind) => {
    const node = kind === 'artView' ? artViewRef.current : refs[kind].current;
    if (!node) return;
    node.measureInWindow((x, y, w, h) => setOpen({ kind, x: x + w / 2, top: y, bottom: y + h }));
  };

  const chip = (kind: Exclude<Kind, 'artView'>, label: string, colour: string | undefined) => (
    <Pressable
      ref={refs[kind]}
      onPress={() => show(kind)}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={`${label} on this page: ${colour ?? 'none'}. Change`}
      testID={`page-bar-${kind}`}
      style={({ pressed }) => [styles.chip, MODAL_SHELL && v2.chip, pressed && styles.pressed]}>
      <View style={[styles.swatch, colour && !isImageRef(colour) ? { backgroundColor: colour } : styles.swatchNone]}>
        {isImageRef(colour) ? <Image source={{ uri: colour }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" transition={0} /> : null}
        {colour ? null : <View style={styles.swatchSlash} />}
      </View>
      {compact ? null : <Text style={[styles.chipText, MODAL_SHELL && v2.chipText]}>{label}</Text>}
    </Pressable>
  );

  // The card sits under the chip, centred on it, clamped to the window. Near the bottom, where it
  // would not fit, it goes ABOVE the bar instead: its bottom edge 8px over the chip's top, so the
  // chip that opened it and its neighbours stay in view.
  const cardW = Math.min(CARD_W, winW - 16);
  const cardLeft = open ? Math.max(8, Math.min(open.x - cardW / 2, winW - cardW - 8)) : 0;
  const below = open ? open.bottom + 8 : 0;
  const cardTop = open && below + cardH > winH - 8 ? Math.max(8, open.top - 8 - cardH) : below;

  return (
    <>
      <View ref={barRef} collapsable={false} style={[styles.bar, MODAL_SHELL && v2.bar]} pointerEvents="box-none" testID="page-bar">
        {hint ? <View pointerEvents="none" style={styles.hintRing} /> : null}
        {/* SCROLLS ON A PHONE, CENTRED ON A DESK (owner, 2026-10-29): a centred row wider than the
            window lost a chip off each side. The content grows to fill and centres when it fits,
            and scrolls from its first chip when it does not. */}
        {/* ONE ROW OF SWATCHES ON A PHONE (QA, 2026-11-05): with their words the four chips wrapped
            to two rows and sat on the bottom row of pockets. The swatch and the glyph carry each
            chip; its name stays in the accessibility label and on the card it opens. */}
        <ScrollView
          horizontal={!narrow}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.barContent, narrow && styles.barCompact]}
          keyboardShouldPersistTaps="handled"
          onLayout={(e) => setBarW(e.nativeEvent.layout.width)}
          onContentSizeChange={(w) => {
            if (!compact) setLabelledW(w);
          }}>
        {chip('background', 'Background', background)}
        {chip('sleeve', 'Sleeves', sleeve)}
        {chip('artBacking', 'Art backing', backing)}
        {artViews ? (
          <Pressable
            ref={artViewRef}
            onPress={() => show('artView')}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Art view on this page: ${artViewLabel}. Change`}
            testID="page-bar-artView"
            style={({ pressed }) => [styles.chip, MODAL_SHELL && v2.chip, shownView !== 'card' && styles.chipOn, pressed && styles.pressed]}>
            <Text style={[styles.chipGlyph, shownView !== 'card' && styles.chipTextOn]}>{'◫'}</Text>
            {compact ? null : <Text style={[styles.chipText, MODAL_SHELL && v2.chipText, shownView !== 'card' && styles.chipTextOn]}>Art view</Text>}
          </Pressable>
        ) : null}
        {select ? (
          <Pressable
            // ONE CHIP, TWO JOBS (owner, 2026-09-15): off, it starts selecting; on with pockets
            // chosen, it opens their actions; on with none chosen, it stops. The count sits in
            // the chip, so nothing else on screen has to announce the mode.
            onPress={select.on && select.count > 0 ? select.onActions : select.onToggle}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityState={{ selected: select.on }}
            accessibilityLabel={
              select.on
                ? select.count > 0
                  ? `Actions for ${select.count} selected pockets`
                  : 'Stop selecting pockets'
                : 'Select several pockets'
            }
            testID="binder-select-toggle"
            style={({ pressed }) => [styles.chip, MODAL_SHELL && v2.chip, select.on && styles.selectOn, pressed && styles.pressed]}>
            {/* Two overlapping squares: several pockets (owner, 2026-11-07: the ⊕ said nothing about 'multiple'). */}
            <Text style={[styles.chipGlyph, select.on && styles.selectTextOn]}>{SELECT_GLYPH}</Text>
            {compact && !select.on ? null : <Text style={[styles.chipText, MODAL_SHELL && v2.chipText, select.on && styles.selectTextOn]}>{SELECT_WORD}</Text>}
            {select.on && select.count > 0 ? (
              <View style={[styles.count, MODAL_SHELL && v2.count]} testID="binder-select-count">
                <Text style={[styles.countText, MODAL_SHELL && v2.countText]}>{select.count}</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}
        </ScrollView>
      </View>
      {open ? (
        <Modal visible transparent animationType="none" onRequestClose={() => setOpen(null)}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(null)} accessibilityLabel="Close" />
          <ThemedView
            type="backgroundElement"
            onLayout={(e) => setCardH(e.nativeEvent.layout.height)}
            testID="page-bar-card"
            style={[styles.card, { top: cardTop, left: cardLeft, width: cardW }]}>
            <ThemedText type="smallBold" style={styles.cardTitle}>
              {open.kind === 'background'
                ? 'Background of this page'
                : open.kind === 'sleeve'
                  ? 'Sleeves on this page'
                  : open.kind === 'artBacking'
                    ? 'Art backing on this page'
                    : artViews?.locked
                      ? 'How this page shows its cards · PRO'
                      : 'How this page shows its cards'}
            </ThemedText>
            {open.kind === 'background' ? (
              // THIS PAGE'S OWN BACKGROUND. The binder's Background in Settings paints every page
              // at once; this paints one, and "All pages" spreads it. A colour or a picture
              // (owner, 2026-11-03): the presets, the artists shelf, an upload or a link.
              <>
                <WearRow
                  label="Colour"
                  fieldKey={`${page.id}-bar-bg`}
                  own={background}
                  surface="background"
                  none={false}
                  onChange={(backgroundColor) => store.updatePage(binder.id, page.id, { backgroundColor: backgroundColor ?? BinderSurface.mat })}
                  testID="page-bg"
                  extra={MODAL_SHELL ? undefined : <PillButton label="All pages" onPress={() => store.setBinderBackground(binder.id, background)} testID="page-bg-all" />}
                />
                {/* MIC-086 ('dev'): an action, so a list row under the colour row, not a pill among settings. */}
                {MODAL_SHELL ? (
                  <ActionRows rows={[{ key: 'all', label: 'Use on all pages', onPress: () => store.setBinderBackground(binder.id, background), testID: 'page-bg-all' }]} />
                ) : null}
              </>
            ) : open.kind === 'sleeve' ? (
              <WearRow
                label="Colour"
                fieldKey={`${page.id}-bar-sleeve`}
                own={page.sleeve}
                above={binder.pageStyle?.sleeve}
                inherit="Use binder's"
                onChange={(sleeve) => store.updatePage(binder.id, page.id, { sleeve })}
                testID="page-sleeve"
              />
            ) : open.kind === 'artView' ? (
              // THE ART VIEW (data/artView.ts): the full card, the art window on a stock card, or
              // the art edge to edge. The same picker as the page fields, where it also lives.
              <View style={artViews?.locked ? styles.locked : undefined}>
                {MODAL_SHELL ? (
                  <Segmented
                    options={PAGE_ART_VIEWS.map((v) => ({ value: v.id, label: v.label }))}
                    value={artView}
                    onChange={(id) => {
                      if (artViews?.locked) {
                        artViews.onLocked();
                        return;
                      }
                      store.updatePage(binder.id, page.id, { artView: id === 'inherit' ? null : id });
                      keepOpenFor(id);
                    }}
                    testID="page-art-view"
                  />
                ) : (
                <Seg
                  options={PAGE_ART_VIEWS}
                  value={artView}
                  onChange={(id) => {
                    if (artViews?.locked) {
                      artViews.onLocked();
                      return;
                    }
                    store.updatePage(binder.id, page.id, { artView: id === 'inherit' ? null : id });
                    keepOpenFor(id);
                  }}
                />
                )}
                <ThemedText type="small" themeColor="textSecondary" style={styles.blurb}>
                  {artView === 'inherit'
                    ? MODAL_SHELL
                      ? `Binder\u2019s: ${artViewLabel.toLowerCase()}.`
                      : `Use binder\u2019s: ${artViewLabel.toLowerCase()} here. Set it for the whole binder behind the gear.`
                    : PAGE_ART_VIEWS.find((v) => v.id === artView)?.blurb}
                </ThemedText>
                {/* THIS PAGE'S MATS (owner, 2026-11-03; matStyle.ts): behind one pill, because the
                    customizer is five rows and most pages take the binder's. The first change
                    copies the binder's mat and edits that, so a page never starts from a blank
                    stock card the binder does not show. */}
                {shownView === 'window' ? (
                  <View style={styles.matWrap}>
                    {MODAL_SHELL ? (
                      // MIC-086 ('dev'): a disclosure row: the name, an Own tag when the page has its own, and a chevron.
                      <Pressable
                        onPress={() => setMatOpen((v) => !v)}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: matOpen }}
                        testID="page-mat-toggle"
                        style={({ pressed }) => [v2.disclose, pressed && styles.pressed]}>
                        <Text style={v2.discloseLabel}>Mats on this page</Text>
                        {page.mat ? (
                          <View style={v2.tag}>
                            <Text style={v2.tagText}>Own</Text>
                          </View>
                        ) : null}
                        <Text style={[v2.chevron, matOpen && v2.chevronOpen]}>›</Text>
                      </Pressable>
                    ) : (
                      <PillButton label={matOpen ? 'Hide mats' : page.mat ? 'Mats on this page (own)' : 'Mats on this page'} active={!!page.mat} onPress={() => setMatOpen((v) => !v)} testID="page-mat-toggle" />
                    )}
                    {matOpen ? (
                      <MatPanel
                        value={page.mat ?? binder.pageStyle?.mat}
                        fieldKey={`${page.id}-mat`}
                        onChange={(patch) => {
                          if (artViews?.locked) {
                            artViews.onLocked();
                            return;
                          }
                          store.updatePage(binder.id, page.id, { mat: withMatStyle(page.mat ?? binder.pageStyle?.mat, patch) ?? null });
                        }}
                        inherit={{ label: "Use binder's", own: !!page.mat, onPress: () => store.updatePage(binder.id, page.id, { mat: null }) }}
                        grid={{ rows: page.rows, cols: page.cols }}
                        testID="page-mat"
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : (
              <WearRow
                label="Colour"
                fieldKey={`${page.id}-bar-backing`}
                own={page.artBacking}
                above={binder.pageStyle?.artBacking}
                inherit="Use binder's"
                onChange={(artBacking) => store.updatePage(binder.id, page.id, { artBacking })}
                testID="page-backing"
              />
            )}
          </ThemedView>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  matWrap: { gap: 8, marginTop: 8, alignSelf: 'stretch' },
  /** Over the page's bottom edge, centred: attached to the page, not a row of its own. */
  /** The ring a one-time hint draws round the whole row of chips. */
  hintRing: {
    position: 'absolute',
    top: -6,
    bottom: -6,
    left: '12%',
    right: '12%',
    borderRadius: 999,
    borderWidth: 2,
    borderColor: Palette.accent,
  },
  bar: {
    position: 'absolute',
    bottom: -15,
    left: 0,
    right: 0,
    zIndex: 61,
  },
  barContent: { flexGrow: 1, flexDirection: 'row', justifyContent: 'center', gap: 6, paddingHorizontal: 8 },
  barWrap: { flexWrap: 'wrap', rowGap: 6 },
  /** A phone: the chips are swatches, one row, centred. */
  barCompact: { flexWrap: 'nowrap', justifyContent: 'center', gap: 10 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 5,
    paddingLeft: 6,
    paddingRight: 10,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    ...Shadows.page,
  },
  chipText: { fontSize: FontSize.sm, fontWeight: Weight.semibold, color: Palette.ink2 },
  chipGlyph: { fontSize: FontSize.md, lineHeight: 16, color: Palette.ink2 },
  chipOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  chipTextOn: { color: Palette.accentText },
  /** The multi-select chip's own on state (constants/selectButton): 6.70:1, the kit's pill. */
  selectOn: { backgroundColor: SELECT_ON, borderColor: SELECT_ON },
  selectTextOn: { color: SELECT_ON_TEXT },
  /** The count, inside the chip: a small number, not a second control. */
  count: { minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, backgroundColor: Palette.surface, alignItems: 'center', justifyContent: 'center' },
  countText: { fontSize: FontSize.xs, fontWeight: Weight.bold, color: SELECT_ON, fontVariant: ['tabular-nums'] },
  swatch: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  swatchNone: { backgroundColor: Palette.panel },
  /** A diagonal through an empty swatch: "none", the way a colour picker draws it. */
  swatchSlash: { width: 20, height: 1.5, backgroundColor: Palette.dangerAlt, transform: [{ rotate: '-45deg' }] },
  card: {
    position: 'absolute',
    padding: 14,
    gap: 10,
    borderRadius: Radius.panel,
    borderWidth: 1,
    borderColor: Palette.hairline,
    ...Shadows.page,
  },
  cardTitle: { marginBottom: 2 },
  locked: { opacity: 0.45 },
  blurb: { marginTop: 8 },
  pressed: { opacity: 0.7 },
});

const v2 = StyleSheet.create({
  /** Still centred on the page's bottom edge with the taller chips. */
  bar: { bottom: -18 },
  chip: { minHeight: 32 },
  chipText: { fontSize: FontSize.label },
  count: { minWidth: 20, height: 20, borderRadius: 10 },
  countText: { fontSize: FontSize.label },
  /** The Mats disclosure row: 48 tall, the name on the left edge, tag and chevron trailing. */
  disclose: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 12, borderWidth: 1, borderColor: Palette.hairline, borderRadius: Radius.lg },
  discloseLabel: { flex: 1, fontSize: FontSize.body, color: Palette.ink },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.pill, backgroundColor: Palette.selectionSoft },
  tagText: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.ink2 },
  chevron: { fontSize: 20, lineHeight: 22, color: Palette.muted },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
});
