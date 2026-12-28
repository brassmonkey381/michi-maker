/**
 * PAGE ART (MIC-109, owner 2026-12-27): one press and Claude designs a picture from this page's own cards, with landmarks
 * from their backgrounds carrying on behind them across the page. It spends API credits, so it sits behind the art view's
 * tester list here and the function's own list on the server. Web only.
 *
 * It takes minutes, so the person can keep working, with this panel closed or not: the job lives in lib/pageArt/job.ts, and
 * components/binder/PageArtProgress.tsx shows it and puts the picture on the page it was made for. It arrives as an ordinary mat picture in the Whole page fit; every setting stays editable.
 */
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Palette, Radius } from '@/constants/theme';
import { cardFrame } from '@/data/artView';
import type { DemoSlot } from '@/data/binderTypes';
import { resolveCard, resolveCatalogCardWith } from '@/data/cardResolver';
import { useCatalog } from '@/hooks/use-catalog';
import { useFrames } from '@/hooks/use-frames';
import { usePageArtJob } from '@/hooks/use-page-art-job';
import { makePageArt, pageArtEstimate, type PageArtCard } from '@/lib/pageArt';
import { artClock, pageArtSays, startPageArt } from '@/lib/pageArt/job';
import { uploadArtImage } from '@/lib/uploadArt';

export interface PageArtPage {
  binderId: string;
  /** "Page 3 of Bugs": which page the progress is about. */
  where: string;
  pageId: string;
  rows: number;
  cols: number;
  slots: readonly DemoSlot[];
}

/** The page's cards in pocket order, one entry per pocket; null where there is no card. */
export function pageArtCards(page: PageArtPage): (PageArtCard | null)[] {
  return Array.from({ length: page.rows * page.cols }, (_, i) => {
    const slot = page.slots.find((s) => s.type === 'card' && s.cardId && s.row === Math.floor(i / page.cols) && s.col === i % page.cols);
    const card = slot ? resolveCard(slot.cardId) : undefined;
    return card?.imageUrl ? { name: card.name, url: card.imageUrl } : null;
  });
}

export function PageArtMaker({ page, testID }: { page: PageArtPage; testID?: string }) {
  const { catalog } = useCatalog(true);
  const frames = useFrames(true);
  const { job, busy, now } = usePageArtJob();
  const [usual, setUsual] = useState<string>('Takes a few minutes.');
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let on = true;
    void pageArtEstimate().then((e) => on && e && setUsual(`Usually about ${artClock(e.seconds)} and $${e.usd.toFixed(2)}.`), () => {});
    return () => {
      on = false;
    };
  }, []);

  if (Platform.OS !== 'web' || page.rows > 4 || page.cols > 4) return null;
  const { rows, cols } = page;
  const cards = pageArtCards(page);
  const mine = job?.pageId === page.pageId ? job : null;
  // Full-art cards keep their whole face, so a page of only those would hide the picture: say so before it costs anything.
  const windowed = page.slots.some((s) => s.type === 'card' && s.cardId && cardFrame(resolveCatalogCardWith(catalog, s.cardId), frames).kind !== 'full');
  const off = busy || !windowed;
  const make = () => startPageArt(
    { binderId: page.binderId, pageId: page.pageId, where: page.where },
    { draw: (onProgress) => makePageArt({ rows, cols, cards, onProgress }), save: (picture) => uploadArtImage(picture, 'page-art.png') },
  );
  const says = busy && job ? (mine ? pageArtSays(job, now) : 'Drawing another page') : 'Draw a picture from these cards';
  const note = busy && job
    ? mine
      ? 'You can close this and keep working. It lands on this page when it is ready.'
      : `${job.where}: ${pageArtSays(job, now)}. One picture at a time.`
    : !windowed
      ? 'Needs at least one card with an art window. Full-art cards cover the picture.'
      : mine?.state === 'done'
        ? `Made in ${artClock(mine.seconds ?? 0)} for $${(mine.usd ?? 0).toFixed(2)}.`
        : mine?.state === 'failed'
          ? mine.why
          : usual;
  return (
    <View style={local.wrap} testID={testID}>
      <Pressable onPress={make} disabled={off} accessibilityRole="button" testID={testID ? `${testID}-make` : undefined} style={({ pressed }) => [local.button, (off || pressed) && local.dim]}>
        <Text style={local.text}>{says}</Text>
      </Pressable>
      <Text style={local.note}>{note}</Text>
    </View>
  );
}

const local = StyleSheet.create({
  wrap: { gap: 4, paddingHorizontal: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: Palette.hairlineStrong },
  button: { minHeight: 44, borderRadius: Radius.control, backgroundColor: Palette.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  dim: { opacity: 0.6 },
  text: { fontSize: 14, fontWeight: '600', color: '#ffffff' },
  note: { fontSize: 12, color: Palette.muted },
});
