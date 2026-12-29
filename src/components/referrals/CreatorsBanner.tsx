/**
 * MIC-121 (owner, 2026-12-29): a prominent way from Invite Friends to the creators program, near
 * the bottom of the page. "Enrollment gets their own custom url and can earn $10 per referral" and
 * "free pro membership extensions": the three things, in plain words, and one button to /creators.
 *
 * /creators is a static page of this site, not an app route, so the button is a plain link (a full
 * page load), as in the footer (MIC-111). Web only: the phone app does not link it.
 */
import { Platform, StyleSheet, Text, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { track } from '@/lib/analytics';

const POINTS = ['Your own custom link', 'Earn up to $10 for every member you refer', 'Free PRO membership extensions'] as const;

export function CreatorsBanner() {
  if (Platform.OS !== 'web') return null;
  return (
    <View style={styles.banner} testID="invite-creators-banner">
      <ThemedText type="smallBold" style={styles.eyebrow}>
        For Creators
      </ThemedText>
      <ThemedText style={styles.headline}>Make binders for an audience? Get paid to bring them.</ThemedText>
      <View style={styles.points}>
        {POINTS.map((p) => (
          <View key={p} style={styles.point}>
            <Text style={styles.tick}>✓</Text>
            <ThemedText style={styles.pointText}>{p}</ThemedText>
          </View>
        ))}
      </View>
      <Text
        style={styles.btn}
        accessibilityRole="link"
        testID="invite-creators-link"
        onPress={() => track('referral.creators_open', {})}
        {...({ href: '/creators' } as object)}>
        See the creators program
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    gap: Spacing.two,
    padding: Spacing.four,
    borderWidth: 2,
    borderColor: Palette.accent,
    borderRadius: Radius.lg,
    backgroundColor: Palette.panelAlt,
  },
  eyebrow: { textTransform: 'uppercase', letterSpacing: 0.5, color: Palette.accent },
  headline: { fontSize: FontSize.h2, lineHeight: 26, fontWeight: Weight.bold, color: Palette.ink },
  points: { gap: Spacing.one },
  point: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  tick: { fontSize: FontSize.body, lineHeight: 22, fontWeight: Weight.bold, color: Palette.accent },
  pointText: { flex: 1, minWidth: 0, fontSize: FontSize.body, lineHeight: 22, color: Palette.ink },
  btn: {
    alignSelf: 'flex-start',
    minHeight: 44,
    lineHeight: 44,
    marginTop: Spacing.one,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.control,
    backgroundColor: Palette.accent,
    color: Palette.accentText,
    fontSize: FontSize.md,
    fontWeight: Weight.bold,
    textAlign: 'center',
    textDecorationLine: 'none',
  },
});
