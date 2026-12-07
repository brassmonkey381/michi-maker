/**
 * Owner-only "who liked this binder" list. Opened from the likes badge on the owner's own binder;
 * RLS lets the owner read every like row on their binder. A liker whose profile is private shows
 * as "Someone" (their name is withheld). Public viewers never see this — they only see the count.
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { DialogCard } from '@/components/ui/DialogCard';
import { PickerList } from '@/components/ui/modal/ModalParts';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Lede } from '@/components/ui/modal/parts/C';
import { Palette, Spacing } from '@/constants/theme';
import { fetchLikers, type Liker } from '@/data/binderRepo';
import { flag } from '@/lib/flags';

/** MIC-086 ('dev'): the likers list on the one modal shell, newest first, the rest behind "Show all". */
const MODAL_SHELL = flag('modal-shell');
/** Rows shown before "Show all (N)". */
const FIRST_LIKERS = 10;

/** "3 days ago" / "2 hours ago" / "just now" from an ISO timestamp. */
function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  const secs = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (secs < 60) return 'just now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins} min${mins === 1 ? '' : 's'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  return `${months} month${months === 1 ? '' : 's'} ago`;
}

export function LikersSheet({
  visible,
  binderId,
  onClose,
  shell = MODAL_SHELL,
}: {
  visible: boolean;
  binderId: string;
  onClose: () => void;
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
}) {
  const [likers, setLikers] = useState<Liker[] | null>(null);

  /* eslint-disable react-hooks/set-state-in-effect -- reset to the loading state on open, then resolve */
  useEffect(() => {
    if (!visible) return;
    let active = true;
    setLikers(null);
    fetchLikers(binderId)
      .then((rows) => {
        if (active) setLikers(rows);
      })
      .catch(() => {
        if (active) setLikers([]);
      });
    return () => {
      active = false;
    };
  }, [visible, binderId]);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (shell) {
    // fetchLikers orders newest first, so the first rows are the recent ones. Round 6 (42): read-only
    // PickerList rows, with its one "Show all (N)" last row. The list remounts on each open (the
    // spinner replaces it while loading), so it opens cut again.
    return (
      <ModalShell
        visible={visible}
        onClose={onClose}
        width={400}
        testID="likers-v2"
        title={likers ? `${likers.length} ${likers.length === 1 ? 'like' : 'likes'}` : 'Likes'}>
        {likers === null ? (
          <View style={styles.center}>
            <ActivityIndicator />
          </View>
        ) : likers.length === 0 ? (
          <Lede>No likes yet. Share your binder to start collecting them.</Lede>
        ) : (
          <PickerList
            rows={likers.map((l) => ({ key: l.userId, title: l.username ? `@${l.username}` : 'Someone', detail: timeAgo(l.createdAt) }))}
            limit={FIRST_LIKERS}
            testID="likers-v2-list"
          />
        )}
      </ModalShell>
    );
  }

  return (
    <DialogCard
      visible={visible}
      onClose={onClose}
      maxWidth={400}
      title={likers ? `${likers.length} ${likers.length === 1 ? 'like' : 'likes'}` : 'Likes'}>
      {likers === null ? (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      ) : likers.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
          No likes yet. Share your binder to start collecting them.
        </ThemedText>
      ) : (
        <View style={styles.list}>
          {likers.map((l) => (
            <View key={l.userId} style={styles.row}>
              <ThemedText type="smallBold" numberOfLines={1} style={styles.name}>
                {l.username ? `@${l.username}` : 'Someone'}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {timeAgo(l.createdAt)}
              </ThemedText>
            </View>
          ))}
        </View>
      )}
    </DialogCard>
  );
}

const styles = StyleSheet.create({
  center: { paddingVertical: Spacing.five, alignItems: 'center' },
  empty: { lineHeight: 20 },
  list: { gap: Spacing.one },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Palette.hairline,
  },
  name: { flex: 1 },
});
