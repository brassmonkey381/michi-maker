/**
 * PAGE ART (MIC-109, owner 2026-12-27): one press and Claude designs a picture from this page's own cards, with landmarks
 * from their backgrounds carrying on behind them across the page. It spends API credits, so it sits behind the art view's
 * tester list here and the function's own list on the server. Web only.
 *
 * It takes minutes, so the person can keep working: the picture lands on the page it was made for, even if they have moved
 * on. It arrives as an ordinary mat picture in the Whole page fit; every setting stays editable.
 */
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Palette, Radius } from '@/constants/theme';
import { cardFrame } from '@/data/artView';
import type { DemoSlot } from '@/data/binderTypes';
import { resolveCard, resolveCatalogCardWith } from '@/data/cardResolver';
import type { MatStylePatch } from '@/data/matStyle';
import { useCatalog } from '@/hooks/use-catalog';
import { useFrames } from '@/hooks/use-frames';
import { makePageArt, pageArtEstimate, type PageArtCard } from '@/lib/pageArt';
import { uploadArtImage } from '@/lib/uploadArt';

export interface PageArtPage {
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

const stamp = () => Date.now();
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function PageArtMaker({ page, onChange, testID }: { page: PageArtPage; onChange: (patch: MatStylePatch) => void; testID?: string }) {
  const [since, setSince] = useState<number | null>(null);
  const { catalog } = useCatalog(true);
  const frames = useFrames(true);
  const [now, setNow] = useState(0);
  const [parts, setParts] = useState<{ done: number; total: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [usual, setUsual] = useState<string>('Takes a few minutes.');
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let on = true;
    void pageArtEstimate().then((e) => on && e && setUsual(`Usually about ${clock(e.seconds)} and $${e.usd.toFixed(2)}.`), () => {});
    return () => {
      on = false;
    };
  }, []);
  // The latest onChange, so settings changed while the picture was being made are kept.
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  }, [onChange]);
  useEffect(() => {
    if (since === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);

  if (Platform.OS !== 'web' || page.rows > 4 || page.cols > 4) return null;
  const cards = pageArtCards(page);
  const busy = since !== null;
  // Full-art cards keep their whole face, so a page of only those would hide the picture: say so before it costs anything.
  const windowed = page.slots.some((s) => s.type === 'card' && s.cardId && cardFrame(resolveCatalogCardWith(catalog, s.cardId), frames).kind !== 'full');
  const off = busy || !windowed;
  const make = async () => {
    setNote(null);
    setParts(null);
    const began = stamp();
    setNow(began);
    setSince(began);
    try {
      const art = await makePageArt({ rows: page.rows, cols: page.cols, cards, onProgress: (done, total) => setParts({ done, total }) });
      const picture = await uploadArtImage(art.picture, 'page-art.png');
      latest.current({ picture, pictureOff: null, spread: 'page', ink: art.ink, halo: 'wide', fields: [], scrim: null, autoInk: null, adapt: null });
      setNote(`Made in ${clock(art.seconds)} for $${art.usd.toFixed(2)}.`);
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'The picture did not finish. Try again.');
    } finally {
      setSince(null);
    }
  };
  const says = !busy ? 'Draw a picture from these cards' : `${parts ? `Drawing, ${parts.done} of ${parts.total} parts` : 'Looking at your cards'} \u00b7 ${clock(Math.max(0, (now - (since ?? now)) / 1000))}`;
  return (
    <View style={local.wrap} testID={testID}>
      <Pressable onPress={() => void make()} disabled={off} accessibilityRole="button" testID={testID ? `${testID}-make` : undefined} style={({ pressed }) => [local.button, (off || pressed) && local.dim]}>
        <Text style={local.text}>{says}</Text>
      </Pressable>
      <Text style={local.note}>{note ?? (busy ? 'You can keep working. It lands on this page when it is ready.' : windowed ? usual : 'Needs at least one card with an art window. Full-art cards cover the picture.')}</Text>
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
