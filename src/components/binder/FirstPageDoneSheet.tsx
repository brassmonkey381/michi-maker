/**
 * THE WALKTHROUGH'S LAST WORD (owner, 2026-11-05: "upon completing the walkthrough ... a
 * celebration modal, with suggestions of what to do next ... There's also more to the site, feel
 * free to explore, and welcome!"). Shown once, the moment a seeded arrival's own card lands on
 * page two. Plain words (owner: "talk like a freaking human"): what each control does, the three
 * ways to search the card browser, and a link to the rest of the site.
 */
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { DialogCard } from '@/components/ui/DialogCard';
import { Field } from '@/components/ui/modal/ModalParts';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { ActionRows } from '@/components/ui/modal/parts/B';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { track } from '@/lib/analytics';
import { cardThumbUrl } from '@/lib/catalogConfig';
import { flag } from '@/lib/flags';

/** MIC-086 ('dev'): the celebration on the one modal shell, Keep building / Create account in the footer. */
const MODAL_SHELL = flag('modal-shell');

/** What to try next, in plain words. The two that name a control say where it is on this screen. */
function nextMoves(narrow: boolean): { title: string; body: string }[] {
  return [
    { title: 'Fill a page from one card', body: 'Tap any card, then Fill page.' },
    { title: 'Search card art by theme', body: 'Type theme: and a word, like theme:rain.' },
    { title: 'Search by look', body: 'Tap a card, then Similar.' },
    // Owner, 2026-11-06: on a phone Art is a tab in the card browser; Arrange gets a mention.
    {
      title: 'Add a picture, then Arrange',
      body: narrow ? 'Add, then Artwork, then Arrange.' : 'Open Art on the left, then Arrange.',
    },
    { title: narrow ? 'Swipe to turn pages' : 'Use the arrow keys to turn pages', body: 'A full page adds the next one.' },
  ];
}

export function FirstPageDoneSheet({
  visible,
  cardIds,
  guest,
  ownCard = true,
  onAccount,
  onClose,
  shell = MODAL_SHELL,
}: {
  visible: boolean;
  /** The binder's cards, a few of them, as the picture of what was built. */
  cardIds: readonly string[];
  /** A guest gets the account ask as the primary button; an account holder just keeps building. */
  guest: boolean;
  /** False for the wizard's three-card binder: the page was filled, no card of their own landed. */
  ownCard?: boolean;
  onAccount: () => void;
  onClose: () => void;
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
}) {
  const narrow = useWindowDimensions().width < 500;
  const router = useRouter();
  useEffect(() => {
    if (visible) track('walkthrough.celebration', { walkthrough: 'seeded', action: 'shown' });
  }, [visible]);
  if (!visible) return null;
  const NEXT = nextMoves(narrow);
  const keep = () => {
    track('walkthrough.celebration', { walkthrough: 'seeded', action: 'keep' });
    onClose();
  };
  const goHome = () => {
    track('walkthrough.celebration', { walkthrough: 'seeded', action: 'home' });
    onClose();
    router.push('/');
  };
  if (shell) {
    const keepAction = { label: 'Keep building', onPress: keep, testID: 'first-page-done-keep' };
    return (
      <ModalShell
        title="You built a page"
        subtitle={guest ? 'Create a free account to keep this binder.' : undefined}
        onClose={onClose}
        width={520}
        testID="first-page-done"
        secondary={guest ? keepAction : undefined}
        primary={
          guest
            ? {
                label: 'Create account',
                testID: 'first-page-done-account',
                onPress: () => {
                  track('walkthrough.celebration', { walkthrough: 'seeded', action: 'account' });
                  onAccount();
                },
              }
            : keepAction
        }>
        {cardIds.length ? (
          <View style={styles.strip}>
            {cardIds.map((id, i) => (
              <Image key={`${id}-${i}`} source={{ uri: cardThumbUrl(id, 'full') }} style={styles.thumb} contentFit="cover" transition={150} />
            ))}
          </View>
        ) : null}
        <Field label="Try these next">
          <View style={styles.list}>
            {NEXT.map((n, i) => (
              <View key={n.title} style={styles.row}>
                <Text style={[styles.num, styles.v2Num]}>{i + 1}</Text>
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle}>{n.title}</Text>
                  <Text style={styles.rowBody}>{n.body}</Text>
                </View>
              </View>
            ))}
          </View>
        </Field>
        {/* Round 6 (43): the welcome leads the sentence; the home page is a 48 pt row, not inline link text. */}
        <Text style={styles.welcome}>Welcome. There is more on the site: public binders to browse, every card, and the Michi Method.</Text>
        <ActionRows rows={[{ key: 'home', label: 'Go to the home page', glyph: '⌂', onPress: goHome, testID: 'first-page-done-home' }]} />
      </ModalShell>
    );
  }
  return (
    <DialogCard title="You built a page" onClose={onClose} maxWidth={520}>
      <View style={styles.body} testID="first-page-done">
        {cardIds.length ? (
          <View style={styles.strip}>
            {cardIds.map((id, i) => (
              <Image key={`${id}-${i}`} source={{ uri: cardThumbUrl(id, 'full') }} style={styles.thumb} contentFit="cover" transition={150} />
            ))}
          </View>
        ) : null}
        <Text style={styles.lead}>
          {'Try these next:'}
        </Text>
        <View style={styles.list}>
          {NEXT.map((n, i) => (
            <View key={n.title} style={styles.row}>
              <Text style={styles.num}>{i + 1}</Text>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{n.title}</Text>
                <Text style={styles.rowBody}>{n.body}</Text>
              </View>
            </View>
          ))}
        </View>
        <Text style={styles.welcome}>
          There is more on the site: public binders to browse, every card, and the Michi Method.{' '}
          <Text
            style={styles.link}
            accessibilityRole="link"
            onPress={() => {
              track('walkthrough.celebration', { walkthrough: 'seeded', action: 'home' });
              onClose();
              router.push('/');
            }}>
            Go to the home page
          </Text>
          . Welcome.
        </Text>
        <View style={styles.actions}>
          {guest ? (
            <Pressable
              onPress={() => {
                track('walkthrough.celebration', { walkthrough: 'seeded', action: 'account' });
                onAccount();
              }}
              accessibilityRole="button"
              testID="first-page-done-account"
              style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
              <Text style={styles.primaryText}>Create a free account to keep this binder</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => {
              track('walkthrough.celebration', { walkthrough: 'seeded', action: 'keep' });
              onClose();
            }}
            accessibilityRole="button"
            testID="first-page-done-keep"
            style={({ pressed }) => [guest ? styles.secondary : styles.primary, pressed && styles.pressed]}>
            <Text style={guest ? styles.secondaryText : styles.primaryText}>Keep building</Text>
          </Pressable>
        </View>
      </View>
    </DialogCard>
  );
}

const styles = StyleSheet.create({
  body: { gap: Spacing.three },
  strip: { flexDirection: 'row', gap: 6, justifyContent: 'center' },
  thumb: { flex: 1, maxWidth: 72, aspectRatio: 0.716, borderRadius: 4, backgroundColor: Palette.panel },
  lead: { fontSize: FontSize.body, lineHeight: 21, color: Palette.ink2 },
  list: { gap: Spacing.two },
  row: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
  num: { width: 22, height: 22, borderRadius: 11, textAlign: 'center', lineHeight: 22, fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.accentText, backgroundColor: Palette.accent, overflow: 'hidden' },
  rowText: { flex: 1, gap: 1 },
  rowTitle: { fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.ink },
  rowBody: { fontSize: FontSize.label, lineHeight: 18, color: Palette.ink3 },
  welcome: { fontSize: FontSize.label, lineHeight: 18, color: Palette.ink2, marginTop: 2 },
  link: { color: Palette.accent, fontWeight: Weight.bold },
  actions: { gap: Spacing.two, marginTop: 4 },
  primary: { paddingVertical: 11, paddingHorizontal: 18, borderRadius: Radius.pill, backgroundColor: Palette.accent, alignItems: 'center' },
  primaryText: { fontSize: FontSize.body, fontWeight: Weight.bold, color: Palette.accentText },
  secondary: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: Radius.pill, borderWidth: 1, borderColor: Palette.accent, alignItems: 'center' },
  secondaryText: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.accent },
  pressed: { opacity: 0.8 },
  v2Num: { width: 24, height: 24, borderRadius: 12, lineHeight: 24, fontSize: FontSize.label },
});
