/**
 * THE HAND (MIC-017 editor-hand, owner's pick 2026-11-10). The binder's tray as a hand of cards
 * under the page, centred and as big as the tray allows (handLayout picks rows and size from the
 * tray's real width and height; every card keeps a strip to grab, and lifts on hover or pick). Same cards and same handling as the tray (CardTray: DemoBinder.tray) —
 * drag one up into any pocket, or tap it then a pocket; drag a card off the page onto the hand to
 * put it back. The header fills it fast: Suggest (cards that fit this page: similar, palette, theme,
 * the Complete-page fills sent here instead of into pockets), Search (the card browser, each pick
 * lands in the hand), and Clear.
 *
 * PAGES ON A PHONE (owner 2026-11-28, pick A of four mock-ups): 24 overlapped cards were too small
 * to read, so a phone shows 4 cards at a time at about twice the size, the edge of the 5th showing,
 * and turns pages with ‹ › or a sideways swipe; a card is picked up by dragging it UP. If the swipe
 * fights the drag, the owner's fallback is buttons only (drop the GestureDetector below).
 *
 * ON A PHONE (owner 2026-11-10, iPhone): the hand is part of the page, not a band under it: no
 * divider, no panel colour, and its controls (Hand · N, Suggest, Search, Clear) fold behind a
 * chevron at its bottom-right. They fold away by themselves when cards arrive (a search or a
 * Suggest finishing), and start open while the hand is empty so Suggest can be found.
 *
 * DESKTOP BAR (part 2): one-tap deals beside Suggest (Type, Artist, Lines: free, no sheet, see
 * data/handDeal), and Suggest keeps the full sheet with the PRO fills and the palette.
 *
 * Behind the 'editor-hand' dev flag; BinderScreen decides where it sits and owns every store call.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';

/**
 * Phone: are the hand's controls showing? Folds when cards arrive; opens when the hand empties.
 * Owned by the editor (not the hand) since 2026-11-11, because the button that toggles it now
 * rides the tool bar (HandCorner), outside the hand.
 */
export function useHandTools(n: number): [boolean, (v: boolean | ((t: boolean) => boolean)) => void] {
  const [tools, setTools] = useState(n === 0);
  const [seenN, setSeenN] = useState(n);
  if (n !== seenN) {
    setSeenN(n);
    if (n > seenN) setTools(false);
    else if (n === 0) setTools(true);
  }
  return [tools, setTools];
}
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS, type SharedValue } from 'react-native-reanimated';

import { TrayChip } from '@/components/binder/CardTray';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import type { DemoSlot } from '@/data/binderTypes';
import { handLayout } from '@/data/handLayout';

/** Height the cards may use: a little taller than the old tray on desktop, as before on phones. */
const CARDS_H_DESKTOP = 200;
/** Desktop: the most the hand's cards may grow to when the window has free room below the page. */
const CARDS_H_DESKTOP_MAX = 640;
const CARDS_H_PHONE = 150;
/** The phone hand's pages: cards per page, the gap, how much of the next card shows, the tallest card. */
const PER_PAGE = 4;
const PAGE_GAP = 8;
const PEEK = 22;
const PAGED_MAX_H = 112;
/** How far a hovered or picked card rises out of the hand. */
const LIFT = 14;
/**
 * What the page budgets for the hand on desktop: header + the base card height + lift + padding.
 * The hand may grow past this into room the page is not using, but the page never shrinks for it
 * (that would feed back: a bigger hand, a smaller page, more room, a bigger hand).
 */
export const HAND_RESERVE_DESKTOP = 48 + CARDS_H_DESKTOP + LIFT + 8;

/** A small, stable tilt per card, so the hand looks held rather than gridded (-3..3 degrees). */
function tilt(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) | 0;
  return ((Math.abs(h) % 7) - 3) * 1;
}

export function HandTray({
  slots,
  armedId,
  markedIds,
  onArm,
  onDragStart,
  onDrop,
  onRemove,
  onClear,
  onSuggest,
  onSearch,
  onSpread,
  ghostOn,
  ghostX,
  ghostY,
  trayRef,
  onHeight,
  quick,
  onQuick,
  dealing,
  note,
  tools: toolsProp,
  dropCue = false,
}: {
  /** Phone: the controls' fold state, from useHandTools in the editor (HandCorner toggles it). */
  tools?: boolean;
  /** A page card is being dragged: the hand says it takes cards (owner, 2026-11-11). */
  dropCue?: boolean;
  /** What the last deal did ("12 dealt: same type"), beside the title. */
  note?: string | null;
  /** Desktop: one-tap deals shown beside Suggest (members only; BinderScreen decides). */
  quick?: readonly { key: string; label: string; hint: string }[];
  onQuick?: (key: string) => void;
  /** The deal running now, if any: its button shows it, and every deal button waits. */
  dealing?: string | null;
  slots: readonly DemoSlot[];
  armedId: string | null;
  /** Cards picked with Ctrl/Cmd/Shift-click (desktop multi-select): ringed like an armed card. */
  markedIds?: ReadonlySet<string>;
  onArm: (slotId: string | null) => void;
  onDragStart: (slot: DemoSlot) => void;
  onDrop: (slot: DemoSlot, windowX: number, windowY: number) => void;
  onRemove: (slot: DemoSlot) => void;
  onClear: () => void;
  onSuggest: () => void;
  onSearch: () => void;
  /** Phones: spread the hand across the screen (HandSpread). */
  onSpread?: () => void;
  ghostOn: SharedValue<number>;
  ghostX: SharedValue<number>;
  ghostY: SharedValue<number>;
  trayRef: RefObject<View | null>;
  /** The hand's measured height, so the page leaves room for it. */
  onHeight: (h: number) => void;
}) {
  const [open, setOpen] = useState(true);
  const ordered = useMemo(() => [...slots].sort((a, b) => a.col - b.col), [slots]);
  const win = useWindowDimensions();
  const phone = win.width < 600;
  // Desktop: where the cards start on screen, so they can use the free room down to the window's
  // bottom. Re-read a few times a second: the page above resizes (card browser, page turns) without
  // telling this view, and web onLayout only reports size changes.
  const areaRef = useRef<View>(null);
  const [areaTop, setAreaTop] = useState(0);
  useEffect(() => {
    if (phone || Platform.OS !== 'web') return;
    const read = () =>
      areaRef.current?.measureInWindow((_x, y) => {
        setAreaTop((t) => (Math.abs(t - y) > 4 ? Math.round(y) : t));
      });
    read();
    const t = setInterval(read, 400);
    return () => clearInterval(t);
  }, [phone]);
  const cardsH = phone
    ? CARDS_H_PHONE
    : areaTop > 0
      ? Math.max(CARDS_H_DESKTOP, Math.min(CARDS_H_DESKTOP_MAX, win.height - areaTop - LIFT - 12))
      : CARDS_H_DESKTOP;
  const [areaW, setAreaW] = useState(0);
  const [hovered, setHovered] = useState<string | null>(null);
  // Phone: are the hand's controls showing? Folds when cards arrive; opens when the hand empties.
  const n = ordered.length;
  const [ownTools] = useHandTools(n);
  const tools = toolsProp ?? ownTools;
  const showHeader = !phone || tools;
  // Phone, folded and empty: the hand takes no height at all; only its chevron shows, over the
  // page's bottom-right corner (owner, 2026-11-10).
  const bare = phone && !tools && n === 0;
  const showCards = phone ? true : open;
  const L = useMemo(() => handLayout(ordered.length, areaW, cardsH), [ordered.length, areaW, cardsH]);
  // The phone's pages. The page index is clamped, not reset, as cards come and go.
  const [handPage, setHandPage] = useState(0);
  const pages = Math.max(1, Math.ceil(n / PER_PAGE));
  const pageNow = Math.min(handPage, pages - 1);
  const peek = pages > 1 && pageNow < pages - 1;
  const pagedW = areaW > 0 ? Math.floor((areaW - (PER_PAGE - 1) * PAGE_GAP - (pages > 1 ? PEEK : 0)) / PER_PAGE) : 0;
  const pagedH = Math.min(PAGED_MAX_H, Math.round((pagedW * 78) / 56));
  const pagedCardW = Math.round((pagedH * 56) / 78);
  const shown = ordered.slice(pageNow * PER_PAGE, pageNow * PER_PAGE + PER_PAGE);
  const rowW = shown.length * pagedCardW + Math.max(0, shown.length - 1) * PAGE_GAP;
  const rowLeft = pages > 1 ? 0 : Math.max(0, Math.floor((areaW - rowW) / 2));
  const turn = (d: number) => setHandPage(Math.max(0, Math.min(pages - 1, pageNow + d)));
  const swipe = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-20, 20])
        .failOffsetY([-14, 14])
        .onEnd((e) => {
          if (e.translationX <= -40) runOnJS(turn)(1);
          else if (e.translationX >= 40) runOnJS(turn)(-1);
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pageNow, pages],
  );
  // THE FREE PATH (owner, 2026-11-11): Deal (type, artist, lines) is how a free account fills the
  // hand; Suggest is theme, similarity and palette. Desktop: beside Suggest. Phone: its own row.
  const dealRow = quick?.length ? (
    <View style={styles.quick} testID="hand-quick">
      <Text style={styles.quickLabel}>Deal</Text>
      {quick.map((q) => (
        <Pressable
          key={q.key}
          disabled={!!dealing}
          onPress={() => onQuick?.(q.key)}
          accessibilityRole="button"
          accessibilityLabel={`Deal: ${q.hint}`}
          testID={`hand-deal-${q.key}`}
          style={[styles.btn, styles.quickBtn, dealing === q.key && styles.quickBtnBusy, !!dealing && dealing !== q.key && styles.quickBtnWait]}>
          <Text style={styles.btnText}>{dealing === q.key ? `${q.label}…` : q.label}</Text>
        </Pressable>
      ))}
    </View>
  ) : null;
  return (
    <View
      ref={trayRef}
      collapsable={false}
      style={[styles.hand, phone && styles.handPhone, bare && styles.handBare, dropCue && styles.handCue]}
      testID="editor-hand"
      onLayout={(e) => onHeight(Math.round(e.nativeEvent.layout.height))}>
      {showHeader ? (
      <View style={[styles.header, phone && styles.headerPhone]}>
        {phone ? (
          <Text style={styles.title}>Hand{ordered.length ? ` · ${ordered.length}` : ''}</Text>
        ) : (
        <Pressable onPress={() => setOpen((o) => !o)} hitSlop={6} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.titleBtn}>
          <Text style={styles.title}>Hand{ordered.length ? ` · ${ordered.length}` : ''}</Text>
          <Text style={styles.chevron}>{open ? '▾' : '▸'}</Text>
          {note ? <Text style={styles.note} numberOfLines={1} testID="hand-note">{note}</Text> : null}
        </Pressable>
        )}
        <View style={styles.actions}>
          {!phone ? dealRow : null}
          <Pressable onPress={onSuggest} style={[styles.btn, styles.btnPrimary]} accessibilityRole="button" testID="hand-suggest">
            <Text style={[styles.btnText, styles.btnPrimaryText]}>✦ Suggest</Text>
          </Pressable>
          <Pressable onPress={onSearch} style={styles.btn} accessibilityRole="button" testID="hand-search">
            <Text style={styles.btnText}>Search</Text>
          </Pressable>
          {ordered.length ? (
            <Pressable onPress={onClear} style={styles.btn} accessibilityRole="button" accessibilityLabel="Clear the hand">
              <Text style={styles.btnText}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      ) : null}
      {phone && showHeader && dealRow ? (
        <View style={styles.dealRowPhone}>
          {dealRow}
          {note ? <Text style={styles.notePhone} numberOfLines={1} testID="hand-note">{note}</Text> : null}
        </View>
      ) : null}
      {showCards ? (
        ordered.length === 0 ? (
          phone && !tools ? null :
          <Text style={styles.empty}>
            Tap Suggest to deal cards, then drag them into pockets.
          </Text>
        ) : phone ? (
          <GestureDetector gesture={swipe}>
            <View ref={areaRef} style={styles.area} onLayout={(e) => setAreaW(Math.floor(e.nativeEvent.layout.width) - 2 * Spacing.three)} testID="hand-cards">
              <View style={{ height: LIFT + pagedH, overflow: 'hidden' }}>
                {pagedCardW > 0
                  ? shown.map((slot, k) => {
                      const marked = !!markedIds?.has(slot.id);
                      const up = slot.id === armedId || marked;
                      return (
                        <View key={slot.id} style={[styles.card, { left: rowLeft + k * (pagedCardW + PAGE_GAP), top: LIFT, zIndex: up ? 100 : k, transform: [{ translateY: up ? -LIFT : 0 }] }]}>
                          <TrayChip
                            slot={slot}
                            large={false}
                            size={{ w: pagedCardW, h: pagedH }}
                            removeOnlyArmed
                            upOnly
                            armed={slot.id === armedId || marked}
                            onArm={onArm}
                            onDragStart={onDragStart}
                            onDrop={onDrop}
                            onRemove={onRemove}
                            ghostOn={ghostOn}
                            ghostX={ghostX}
                            ghostY={ghostY}
                          />
                        </View>
                      );
                    })
                  : null}
                {peek && pagedCardW > 0 ? (
                  <View pointerEvents="none" style={[styles.card, styles.peek, { left: PER_PAGE * (pagedCardW + PAGE_GAP), top: LIFT }]}>
                    <TrayChip
                      slot={ordered[(pageNow + 1) * PER_PAGE]}
                      large={false}
                      size={{ w: pagedCardW, h: pagedH }}
                      removeOnlyArmed
                      armed={false}
                      onArm={onArm}
                      onDragStart={onDragStart}
                      onDrop={onDrop}
                      onRemove={onRemove}
                      ghostOn={ghostOn}
                      ghostX={ghostX}
                      ghostY={ghostY}
                    />
                  </View>
                ) : null}
              </View>
              {/* Owner, 2026-11-28 (iPhone): the arrows float over the cards' edges, centred on them, so the
                  hand loses the pager row and nothing collides with the corner buttons. Only the dots stay below. */}
              {pages > 1 && pageNow > 0 ? (
                <Pressable onPress={() => turn(-1)} accessibilityRole="button" accessibilityLabel="Previous cards" style={[styles.pagerBtn, styles.pagerLeft, { top: LIFT + pagedH / 2 - 18 }]} hitSlop={4} testID="hand-prev">
                  <Text style={styles.pagerArrow}>‹</Text>
                </Pressable>
              ) : null}
              {pages > 1 && pageNow < pages - 1 ? (
                <Pressable onPress={() => turn(1)} accessibilityRole="button" accessibilityLabel="Next cards" style={[styles.pagerBtn, styles.pagerRight, { top: LIFT + pagedH / 2 - 18 }]} hitSlop={4} testID="hand-next">
                  <Text style={styles.pagerArrow}>›</Text>
                </Pressable>
              ) : null}
              {pages > 1 ? (
                <View style={styles.dots} testID="hand-pager" accessibilityLabel={`Cards ${pageNow * PER_PAGE + 1} to ${pageNow * PER_PAGE + shown.length} of ${n}`}>
                  {pages <= 12
                    ? Array.from({ length: pages }, (_, i) => <View key={i} style={[styles.dot, i === pageNow && styles.dotOn]} />)
                    : null}
                </View>
              ) : null}
            </View>
          </GestureDetector>
        ) : (
          <View ref={areaRef} style={styles.area} onLayout={(e) => setAreaW(Math.floor(e.nativeEvent.layout.width) - 2 * Spacing.three)} testID="hand-cards">
            <View style={{ width: L.width, height: L.height + LIFT, alignSelf: 'center' }}>
              {L.rows.map((row, r) =>
                row.map((i, k) => {
                    const slot = ordered[i];
                    const marked = !!markedIds?.has(slot.id);
                    const up = slot.id === hovered || slot.id === armedId || marked;
                    return (
                      <View
                        key={slot.id}
                        onPointerEnter={() => setHovered(slot.id)}
                        onPointerLeave={() => setHovered((h) => (h === slot.id ? null : h))}
                        style={[
                          styles.card,
                          {
                            left: (r % 2 === 1 ? L.offset : 0) + k * L.stride,
                            top: LIFT + r * L.rowStep,
                            zIndex: up ? 100 : r * 30 + k,
                            transform: [{ translateY: up ? -LIFT : 0 }, { rotate: up ? '0deg' : `${tilt(slot.id)}deg` }],
                          },
                        ]}>
                        <TrayChip
                          slot={slot}
                          large={false}
                          size={{ w: L.cardW, h: L.cardH }}
                          removeOnlyArmed
                          armed={slot.id === armedId || marked}
                          onArm={onArm}
                          onDragStart={onDragStart}
                          onDrop={onDrop}
                          onRemove={onRemove}
                          ghostOn={ghostOn}
                          ghostX={ghostX}
                          ghostY={ghostY}
                        />
                      </View>
                    );
                })
              )}
            </View>
          </View>
        )
      ) : null}
      {dropCue && phone ? (
        <View style={styles.cueTag} pointerEvents="none" testID="hand-drop-cue">
          <Text style={styles.cueTagText}>Drop here to put it in your hand</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * THE HAND'S CORNER (phones): spread and the controls' chevron, riding the tool bar's top-right
 * edge (owner, 2026-11-11: "the chevron should be lower in the bottom right ... in line with the
 * bottom edge toolbar"). They were position: fixed inside the scrolling page, which iOS Safari
 * placed mid-page, over the last pocket. PhoneToolBar hangs this off its own top edge instead.
 */
export function HandCorner({ tools, onToggle, onSpread, n }: { tools: boolean; onToggle: () => void; onSpread?: () => void; n: number }) {
  return (
    <View style={styles.corner} pointerEvents="box-none">
      {onSpread && n > 0 ? (
        <Pressable onPress={onSpread} hitSlop={8} accessibilityRole="button" accessibilityLabel="Spread the hand across the screen" testID="hand-spread-open" style={[styles.toolsBtn, styles.spreadBtn]}>
          <Text style={styles.spreadBtnText}>⤢</Text>
        </Pressable>
      ) : null}
      <Pressable
        onPress={onToggle}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityState={{ expanded: tools }}
        accessibilityLabel={tools ? 'Hide the hand controls' : 'Show the hand controls: Deal, Suggest, Search, Clear'}
        testID="hand-tools"
        style={styles.toolsBtn}>
        <Text style={styles.toolsBtnText}>{tools ? '▾' : '▴'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  corner: { flexDirection: 'row', gap: 8 },
  handCue: { borderRadius: Radius.panel, borderWidth: 2, borderStyle: 'dashed', borderColor: Palette.accent, backgroundColor: Palette.accentSoft },
  cueTag: { alignSelf: 'center', marginTop: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill, backgroundColor: Palette.accent },
  cueTagText: { color: Palette.accentText, fontSize: FontSize.sm, fontWeight: Weight.bold },
  hand: {
    borderTopWidth: 1,
    borderTopColor: Palette.hairline,
    backgroundColor: Palette.surface,
    paddingBottom: Spacing.two,
  },
  // Phone: the hand sits on the page's own ground, close under it (owner 2026-11-10).
  handPhone: { borderTopWidth: 0, backgroundColor: 'transparent', paddingBottom: Spacing.one, minHeight: 40 },
  handBare: { minHeight: 0, height: 0, paddingBottom: 0, overflow: 'visible' },
  headerPhone: { paddingTop: 0 },
  toolsBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.panel,
    borderWidth: 1,
    borderColor: Palette.hairline,
    zIndex: 200,
  },
  spreadBtn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  spreadBtnText: { fontSize: FontSize.md, color: Palette.accentText, fontWeight: Weight.bold },
  toolsBtnText: { fontSize: FontSize.md, color: Palette.ink, fontWeight: Weight.bold },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, gap: Spacing.two },
  titleBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.ink },
  chevron: { fontSize: FontSize.md, color: Palette.muted },
  actions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  btn: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 12, borderRadius: Radius.pill, backgroundColor: Palette.panel },
  btnText: { fontSize: FontSize.sm, fontWeight: Weight.semibold, color: Palette.ink },
  btnPrimary: { backgroundColor: Palette.accent },
  btnPrimaryText: { color: Palette.accentText },
  empty: { fontSize: FontSize.sm, color: Palette.muted, lineHeight: 17, paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  area: { paddingHorizontal: Spacing.three },
  card: { position: 'absolute' },
  peek: { opacity: 0.55 },
  pagerBtn: {
    position: 'absolute',
    zIndex: 200,
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    // Owner, 2026-11-28: transparent blue, a little smaller. hitSlop keeps the 44px tap.
    backgroundColor: 'rgba(59, 123, 234, 0.72)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.85)',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
  },
  pagerLeft: { left: 4 },
  pagerRight: { right: 4 },
  pagerArrow: { fontSize: 22, lineHeight: 24, color: '#ffffff', fontWeight: Weight.bold, marginTop: -2 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingTop: 6, paddingBottom: 2 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Palette.hairlineStrong },
  dotOn: { backgroundColor: Palette.accent },
  dealRowPhone: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.two, gap: 4 },
  notePhone: { fontSize: FontSize.sm, color: Palette.muted },
  quick: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: Spacing.two, marginRight: Spacing.one, borderRightWidth: 1, borderRightColor: Palette.hairline },
  note: { fontSize: FontSize.sm, color: Palette.muted, marginLeft: Spacing.two, flexShrink: 1 },
  quickLabel: { fontSize: FontSize.sm, color: Palette.muted, fontWeight: Weight.semibold },
  quickBtn: { borderWidth: 1, borderColor: Palette.hairline },
  quickBtnBusy: { borderColor: Palette.accent },
  quickBtnWait: { opacity: 0.5 },
});
