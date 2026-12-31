/**
 * THE DEV BADGE (MIC-017). A small "DEV" pill pinned top-centre while this browser is in dev mode
 * (lib/devMode), so the owner always knows he is looking at the dev version. Tapping it leaves dev
 * mode and reloads the page as everyone sees it. On a phone it is a thin line along the top edge
 * instead. Renders nothing otherwise, and never on native.
 */
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DEV_MODE, leaveDevMode } from '@/lib/devMode';

export function DevBadge() {
  const insets = useSafeAreaInsets();
  const phone = useWindowDimensions().width < 600;
  if (!DEV_MODE || Platform.OS !== 'web') return null;
  // ON A PHONE, A LINE (Triage phone QA, 2026-12-31: the pill sat on the editor's top bar and
  // covered undo and settings). A 4 px orange line along the top edge, which covers nothing and
  // takes no taps; ?dev=0 turns dev mode off there.
  if (phone) return <View pointerEvents="none" testID="dev-badge" accessibilityLabel="Dev mode is on" style={styles.line} />;
  return (
    <Pressable
      onPress={leaveDevMode}
      accessibilityRole="button"
      accessibilityLabel="Dev mode is on. Tap to turn it off."
      testID="dev-badge"
      style={[styles.pill, { top: insets.top + 6 }]}>
      <Text style={styles.text}>DEV</Text>
      <Text style={styles.off}>tap to turn off</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  line: {
    position: Platform.OS === 'web' ? ('fixed' as 'absolute') : 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
    zIndex: 10000,
    backgroundColor: '#E8590C',
  },
  pill: {
    // fixed on web keeps it on screen while the page scrolls
    position: Platform.OS === 'web' ? ('fixed' as 'absolute') : 'absolute',
    alignSelf: 'center',
    left: '50%',
    transform: [{ translateX: '-50%' }],
    zIndex: 10000,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#E8590C',
    boxShadow: '0 1px 4px rgba(0,0,0,0.25)',
  },
  text: { color: '#fff', fontWeight: '800', fontSize: 12, letterSpacing: 1 },
  off: { color: '#fff', opacity: 0.85, fontSize: 10 },
});
