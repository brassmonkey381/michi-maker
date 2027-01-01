/**
 * THE WALKTHROUGH'S CALLOUT: a card that says where to look, and an arrow that points there.
 *
 * This was a single line along the top of the card browser, and it was the easiest thing on the
 * screen to skip: exactly the failure it existed to fix (owner, 2026-09-10). It is a proper card
 * now — a numbered step, a heading, a sentence, and a large arrow on the edge facing the control
 * being described. The arrow is the part that does the work. Someone who has stalled needs to be
 * shown where to press, not told what pressing does.
 *
 * IT STILL COVERS NOTHING. Placed in the flow above the control it points at, never over it, so
 * the thing the reader is being sent to is never behind the thing telling them to go there. In the
 * card browser that means it sits in `CardPicker`'s body, directly above the search box, and
 * reaches the narrow bottom-sheet layout from the same insertion.
 *
 * The ✕ is a real target with a label, because one press ending this for good is the promise that
 * makes an in-your-face callout acceptable at all.
 */
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { WALKTHROUGH_TOTAL, type WalkthroughCopy } from '@/data/firstPocketWalkthrough';
import { FontSize, Palette, Radius, Shadows, Spacing, Weight } from '@/constants/theme';
import { flag } from '@/lib/flags';

/** MIC-126 (?dev=1): every guide card centred (owner, 2026-12-30). Live keeps the left-aligned card. */
const CENTRED = flag('starter-guide-v2');

/**
 * MIC-086 ('dev'): a floating callout stays its own container; under the flag its step pill reads
 * at the 13 pt floor and the ✕ is a 44 pt target.
 */
const MODAL_SHELL = flag('modal-shell');

export function WalkthroughBanner({
  copy,
  onDismiss,
  onShown,
  onPress,
  onAction,
  later = false,
  arrowX,
  slim = false,
  slimBody,
}: {
  copy: WalkthroughCopy;
  /** Where the arrow sits, in px from the card's left edge. Centred when not given. */
  arrowX?: number;
  onDismiss: () => void;
  /** Called once, when this has laid out with a real height. */
  onShown?: () => void;
  /**
   * The whole card is a button when set (owner, 2026-10-30: "can clicking on the 2 of 2 pop up
   * take the user to account creation?"). The cross still dismisses on its own.
   */
  onPress?: () => void;
  /** The step's own button (copy.action), e.g. "Fill this page" opening the fill styles (MIC-126 G1). */
  onAction?: () => void;
  /** The dismiss reads "Later" rather than ✕: it hides the guide for this visit, not for good. */
  later?: boolean;
  /**
   * ONE LINE (MIC-126 phone QA, 2026-12-31: the full card covered the pocket tray and the very
   * Similar button it named, and a third of the page). The step, the title and Later; a tap on the
   * line does what the card's button or press would.
   */
  slim?: boolean;
  /**
   * MIC-126 (QA 2026-12-31): the slim strip's second line, the step's own sentence. The look-alike
   * step named its goal but never how; with the sentence it says tap a card, then Similar.
   */
  slimBody?: string;
}) {
  const pointsDown = copy.arrow === 'down' && !copy.noArrow;
  const pointsUp = copy.arrow === 'up' && !copy.noArrow;
  // ON A PHONE THE CARD IS ITS TITLE (owner, 2026-10-29): in the bottom sheet the full card
  // and its arrow took a third of the screen above the search box. The step, the title and the
  // arrow still say where to look; the sentence is the part a phone can spare.
  const narrow = useWindowDimensions().width < 500;
  if (slim) {
    const tap = onAction ?? onPress;
    return (
      <View style={[styles.card, styles.slimCard]} testID="walkthrough-banner" accessibilityRole="alert">
        <Pressable
          style={({ pressed }) => [styles.slimPress, tap && pressed && styles.pressed]}
          onPress={tap}
          disabled={!tap}
          accessibilityRole={tap ? 'button' : undefined}
          accessibilityLabel={tap ? copy.title : undefined}
          testID="walkthrough-slim">
          <View style={styles.step}>
            <Text style={[styles.stepText, styles.v2StepText]}>
              {copy.index} of {copy.total ?? WALKTHROUGH_TOTAL}
            </Text>
          </View>
          <View style={styles.slimText}>
            <Text style={styles.slimTitle} numberOfLines={1}>
              {copy.title}
            </Text>
            {slimBody ? (
              <Text style={styles.slimBody} numberOfLines={2} testID="walkthrough-slim-body">
                {slimBody}
              </Text>
            ) : null}
          </View>
        </Pressable>
        <Pressable
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel={later ? 'Later' : 'Skip this walkthrough'}
          testID="walkthrough-dismiss"
          style={({ pressed }) => [later ? styles.later : styles.slimClose, pressed && styles.pressed]}>
          {later ? <Text style={styles.laterText}>Later</Text> : <Text style={styles.closeGlyph}>✕</Text>}
        </Pressable>
      </View>
    );
  }
  return (
    <View
      style={styles.wrap}
      testID="walkthrough-banner"
      accessibilityRole="alert"
      onLayout={(e) => {
        if (e.nativeEvent.layout.height > 0) onShown?.();
      }}>
      {/* Above the card when it points up, so card and arrow read as one object either way. */}
      {!pointsUp ? null : (
        <View style={[styles.arrowRow, arrowX != null && { alignItems: 'flex-start', paddingLeft: Math.max(0, arrowX - 13) }]}>
          <Text style={[styles.arrow, styles.arrowUp]}>▲</Text>
        </View>
      )}
      {/* THE CARD IS A VIEW and the BUTTON IS INSIDE IT, beside the cross: a button cannot hold
          another button (the HTML rule React enforces with a console warning), so the pressable
          part is the pill, the title and the sentence, and the dismiss stays a sibling. */}
      <View style={styles.card}>
        <View style={CENTRED ? [styles.head, later ? styles.headLater : styles.headClose] : styles.headLive}>
          <Pressable
            style={({ pressed }) => [CENTRED ? styles.pressArea : styles.pressAreaLive, onPress && pressed && styles.pressed]}
            onPress={onPress}
            disabled={!onPress}
            accessibilityRole={onPress ? 'button' : undefined}
            accessibilityLabel={onPress ? copy.title : undefined}>
            <View style={styles.step}>
              <Text style={[styles.stepText, (CENTRED || MODAL_SHELL) && styles.v2StepText]}>
                {copy.index} of {copy.total ?? WALKTHROUGH_TOTAL}
              </Text>
            </View>
            <Text style={CENTRED ? styles.title : styles.titleLive}>
              {/* The highlighted phrase leads the title in the accent colour; the rest stays plain. */}
              {copy.highlight && copy.title.startsWith(copy.highlight) ? (
                <>
                  <Text style={styles.highlight}>{copy.highlight}</Text>
                  {copy.title.slice(copy.highlight.length)}
                </>
              ) : (
                copy.title
              )}
            </Text>
          </Pressable>
          <Pressable
            onPress={onDismiss}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={later ? 'Later' : 'Skip this walkthrough'}
            testID="walkthrough-dismiss"
            style={({ pressed }) => [CENTRED && styles.dismissAt, later ? styles.later : styles.close, !later && (CENTRED || MODAL_SHELL) && styles.v2Close, pressed && styles.pressed]}>
            {later ? <Text style={styles.laterText}>Later</Text> : <Text style={styles.closeGlyph}>✕</Text>}
          </Pressable>
        </View>
        {/* A step with no arrow has nothing to point at, so on a phone its sentence is the instruction. */}
        {narrow && !copy.noArrow ? null : (
          <Text style={[styles.body, CENTRED && styles.centred]} onPress={onPress}>
            {copy.body}
          </Text>
        )}
        {copy.action && onAction ? (
          <Pressable
            onPress={onAction}
            accessibilityRole="button"
            testID="walkthrough-action"
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
            <Text style={styles.actionText}>✦ {copy.action}</Text>
          </Pressable>
        ) : null}
      </View>
      {/* A phone keeps the down arrow only when it has somewhere exact to point. */}
      {pointsDown && (!narrow || arrowX != null) ? (
        <View style={[styles.arrowRow, arrowX != null && { alignItems: 'flex-start', paddingLeft: Math.max(0, arrowX - 13) }]}>
          <Text style={[styles.arrow, styles.arrowDown]}>▼</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  slimCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: 0, paddingHorizontal: Spacing.two, minHeight: 48 },
  slimPress: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  slimText: { flex: 1, minWidth: 0, paddingVertical: 4 },
  // The strip's ✕ is a whole 44 pt box, not a glyph with a slop (it measured 17 x 18; Triage QA 2027-01-01).
  slimClose: { width: 44, height: 44, marginRight: -Spacing.one, alignItems: 'center', justifyContent: 'center' },
  slimTitle: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink },
  slimBody: { fontSize: FontSize.label, lineHeight: 18, color: Palette.ink2 },
  wrap: { alignItems: 'center', marginBottom: Spacing.two },
  arrowRow: { alignSelf: 'stretch', alignItems: 'center' },
  card: {
    alignSelf: 'stretch',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.panel,
    borderWidth: 2,
    borderColor: Palette.accent,
    backgroundColor: Palette.accentSoft,
    ...Shadows.page,
  },
  // CENTRED (owner, 2026-12-30: "these pop-ups should all be center aligned"): the step pill and
  // title sit in the middle, the dismiss is pinned to the right, and the head is padded on both
  // sides by the dismiss's width so the middle is the card's middle.
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  headClose: { paddingHorizontal: 44 },
  headLater: { paddingHorizontal: 64 },
  dismissAt: { position: 'absolute', right: 0, top: 0, bottom: 0, justifyContent: 'center' },
  // The live card (no ?dev): step pill and title from the left, the cross at the end.
  headLive: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  pressAreaLive: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  titleLive: { flex: 1, minWidth: 0, fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.ink },
  pressArea: { flexShrink: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: Spacing.two },
  step: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
    borderRadius: Radius.pill,
    backgroundColor: Palette.accent,
  },
  stepText: { fontSize: FontSize.sm, fontWeight: Weight.bold, color: Palette.accentText, letterSpacing: 0.4 },
  title: { flexShrink: 1, minWidth: 0, textAlign: 'center', fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.ink },
  close: { paddingHorizontal: 2 },
  closeGlyph: { fontSize: FontSize.md, color: Palette.ink2, lineHeight: 18 },
  body: { fontSize: FontSize.body, lineHeight: 20, color: Palette.ink2 },
  centred: { textAlign: 'center' },
  /** Large on purpose: at a glance the arrow is the whole message. */
  arrow: { fontSize: 26, color: Palette.accent, lineHeight: 26 },
  arrowDown: { marginTop: -2 },
  arrowUp: { marginBottom: -2 },
  pressed: { opacity: 0.6 },
  // 44 pt targets and the 13 pt floor (the standing redesign rules).
  action: {
    alignSelf: 'center',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.pill,
    backgroundColor: Palette.accent,
  },
  actionText: { fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.accentText },
  later: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: Spacing.two },
  laterText: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink2 },
  highlight: { color: Palette.accent, fontWeight: Weight.bold },
  v2StepText: { fontSize: FontSize.label },
  v2Close: { width: 44, height: 44, marginVertical: -Spacing.two, marginRight: -Spacing.two, alignItems: 'center', justifyContent: 'center' },
});
