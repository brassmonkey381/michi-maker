/**
 * MIC-102: the Sets tab of /coverage. One panel per game: its latest released set and what comes
 * next, with dates from tcgscan-data's published calendar (lib/setsCalendar for the rules).
 * Panels stack on a phone and sit two to a row from the phone breakpoint up, equal widths.
 */
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Breakpoints, FontSize, Palette, Spacing, Weight } from '@/constants/theme';
import { useSetsCalendar } from '@/hooks/use-sets-calendar';
import { CALENDAR_GAMES, pickSets, setDateText, type CalendarSet } from '@/lib/setsCalendar';

function fmtUpdated(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  // The reader's own day: the run stamps UTC, which is already tomorrow for an evening in America.
  return new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

function SetLine({ s, upcoming }: { s: CalendarSet; upcoming: boolean }) {
  return (
    <View style={styles.setLine}>
      <View style={styles.setMain}>
        <ThemedText style={styles.setName}>{s.name}</ThemedText>
        {upcoming && s.revealed ? (
          <View style={styles.tag}>
            <ThemedText style={styles.tagText}>Some cards revealed</ThemedText>
          </View>
        ) : null}
      </View>
      <ThemedText style={styles.setDate}>{setDateText(s)}</ThemedText>
    </View>
  );
}

export function SetsTab() {
  const { width } = useWindowDimensions();
  const wide = width >= Breakpoints.phone;
  const cal = useSetsCalendar(true);

  if (cal.status === 'loading') {
    return (
      <View style={styles.state} testID="sets-loading">
        <ActivityIndicator color={Palette.accent} />
      </View>
    );
  }
  if (cal.status === 'error') {
    return (
      <View style={styles.state} testID="sets-error">
        <ThemedText type="smallBold">Couldn’t load the set dates.</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Check your connection, then try again.
        </ThemedText>
        <Pressable onPress={cal.retry} style={({ pressed }) => [styles.retry, pressed && styles.pressed]} testID="sets-retry">
          <ThemedText style={styles.retryText}>Try again</ThemedText>
        </Pressable>
      </View>
    );
  }

  const { calendar, today } = cal;
  const updated = fmtUpdated(calendar.asOf);
  return (
    <View testID="sets-tab">
      <ThemedText type="small" themeColor="textSecondary" style={styles.eyebrow}>
        LATEST AND UPCOMING SETS{updated ? ` · UPDATED ${updated.toUpperCase()}` : ''}
      </ThemedText>
      <View style={[styles.grid, wide && styles.gridWide]}>
        {CALENDAR_GAMES.map((g) => {
          const { latest, upcoming } = pickSets(calendar.games[g.key] ?? [], today);
          return (
            <View key={g.key} style={[styles.card, wide && styles.cardWide]} testID={`sets-${g.key}`}>
              <ThemedText type="smallBold" style={styles.game}>
                {g.label}
              </ThemedText>
              <ThemedText style={styles.label}>LATEST</ThemedText>
              {latest ? (
                <SetLine s={latest} upcoming={false} />
              ) : (
                <ThemedText style={styles.none}>No recent set listed.</ThemedText>
              )}
              <ThemedText style={[styles.label, styles.labelGap]}>COMING NEXT</ThemedText>
              {upcoming.length ? (
                upcoming.map((s) => <SetLine key={s.id} s={s} upcoming />)
              ) : (
                <ThemedText style={styles.none}>Nothing listed yet.</ThemedText>
              )}
            </View>
          );
        })}
      </View>
      <ThemedText type="small" themeColor="textSecondary" style={styles.foot}>
        Release dates are the English release unless the game says Japanese. When a maker has named only a season, we
        show the season, and “Date not set” means no day has been given yet.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  eyebrow: { letterSpacing: 1.2, fontWeight: Weight.semibold, color: Palette.accent },
  grid: { marginTop: Spacing.four, gap: Spacing.three },
  gridWide: { flexDirection: 'row', flexWrap: 'wrap' },
  card: { borderWidth: 1, borderColor: Palette.hairline, borderRadius: 14, padding: Spacing.three, gap: Spacing.one },
  // Two equal columns: (100% - one gap) / 2.
  cardWide: { flexBasis: '48%', flexGrow: 1, maxWidth: '50%' },
  game: { fontSize: FontSize.md, marginBottom: Spacing.one },
  label: { fontSize: FontSize.label, fontWeight: Weight.semibold, letterSpacing: 1, color: Palette.muted },
  labelGap: { marginTop: Spacing.two },
  setLine: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two, paddingVertical: 4 },
  setMain: { flex: 1, gap: 4 },
  setName: { fontSize: FontSize.body, lineHeight: 20 },
  setDate: { fontSize: FontSize.body, lineHeight: 20, fontWeight: Weight.semibold, textAlign: 'right' },
  tag: { alignSelf: 'flex-start', backgroundColor: `${Palette.success}22`, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  tagText: { fontSize: FontSize.label, fontWeight: Weight.semibold, lineHeight: 18 },
  none: { fontSize: FontSize.label, color: Palette.muted, paddingVertical: 4 },
  foot: { marginTop: Spacing.four, lineHeight: 20 },
  state: { marginTop: Spacing.five, alignItems: 'center', gap: Spacing.two, minHeight: 120, justifyContent: 'center' },
  retry: { marginTop: Spacing.two, minHeight: 44, paddingHorizontal: Spacing.four, borderRadius: 999, backgroundColor: Palette.accent, justifyContent: 'center' },
  retryText: { color: '#fff', fontWeight: Weight.semibold, fontSize: FontSize.control },
  pressed: { opacity: 0.7 },
});
