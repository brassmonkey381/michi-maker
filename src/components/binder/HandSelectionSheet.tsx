/**
 * THE HAND'S MULTI-SELECT, ON THE ONE MODAL SHELL (MIC-086, behind ?dev=1). The hand tray's
 * selection opens this: the picked cards go onto this page's empty pockets (reading order, hand
 * order), or come out of the hand. BinderScreen owns both handlers; this only draws them, so the
 * old DialogCard path and this one run the same code.
 */
import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Checklist } from '@/components/ui/modal/ModalParts';
import { Palette, Radius, Spacing } from '@/constants/theme';
import { cardThumbUrl } from '@/lib/catalogConfig';

export function HandSelectionSheet({
  cardIds,
  count,
  pageRoom,
  onAddToPage,
  onRemove,
  onClose,
}: {
  /** The picked cards' catalogue ids, for the preview (art pieces have none and are left out). */
  cardIds: readonly string[];
  /** How many hand places are picked (cards and pictures). */
  count: number;
  /** Empty pockets on this page. */
  pageRoom: number;
  onAddToPage: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const fit = pageRoom <= 0 ? 'This page has no empty pockets' : count <= pageRoom ? `All ${count} fit on this page` : `${pageRoom} of ${count} fit; the rest stay in your hand`;
  return (
    <ModalShell
      title={`${count} card${count === 1 ? '' : 's'} from your hand`}
      onClose={onClose}
      width={380}
      testID="hand-multi-sheet"
      secondary={{ label: 'Remove from hand', onPress: onRemove, testID: 'hand-multi-remove' }}
      primary={{ label: 'Add to this page', onPress: onAddToPage, disabled: pageRoom <= 0, testID: 'hand-multi-page' }}>
      {cardIds.length ? (
        <View style={styles.strip}>
          {cardIds.slice(0, 12).map((id, i) => (
            <Image key={`${id}-${i}`} source={{ uri: cardThumbUrl(id, 245) }} style={styles.thumb} contentFit="cover" transition={0} />
          ))}
        </View>
      ) : null}
      <Checklist items={[{ tone: pageRoom <= 0 ? 'warn' : count <= pageRoom ? 'ok' : 'info', text: fit }]} />
    </ModalShell>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  thumb: { width: 44, height: 44 * (88 / 63), borderRadius: Radius.xs, backgroundColor: Palette.panel },
});
