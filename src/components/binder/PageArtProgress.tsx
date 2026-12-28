/**
 * PAGE ART IN PROGRESS (MIC-109, owner 2026-12-28): a small pill in the app frame while a page's picture is being drawn, on
 * every screen, tapped open for the steps. Top right under the header, the one corner with no controls on a phone or a desktop. It also puts the finished picture on the page it was made for, wherever the
 * person is by then, on top of that page's settings as they are now. Web only; null when there is nothing to show.
 */
import { usePathname, useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Breakpoints, FontSize, Palette, Radius, Shadows, Weight } from '@/constants/theme';
import { lookPatch, withMatStyle } from '@/data/matStyle';
import { usePageArtJob } from '@/hooks/use-page-art-job';
import { artClock, dismissPageArt, pageArtSays, pageArtShort, settlePageArt } from '@/lib/pageArt/job';
import { useBinders } from '@/store/binders';

export function PageArtProgress() {
  const { job, busy, now } = usePageArtJob();
  const { binders, canEdit, updatePage } = useBinders();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const phone = useWindowDimensions().width < Breakpoints.phone;
  const [open, setOpen] = useState(false);

  // Waits for the binder to be loaded and this tab to be the one that may edit, then puts it on once.
  useEffect(() => {
    if (job?.state !== 'ready' || !canEdit) return;
    const binder = binders.find((b) => b.id === job.binderId);
    if (!binder) return;
    const page = binder.pages.find((p) => p.id === job.pageId);
    if (!page) return settlePageArt(job.id, 'That page is no longer in the binder.');
    const now = page.mat ?? binder.pageStyle?.mat;
    // An extended picture (MIC-112) keeps the text look of a page that already tints one picture; any other page gets Daylight.
    const worn = !!now?.picture && !now.pictureOff && now.spread === 'page' && !!(now.scrim || now.adapt);
    const mat = withMatStyle(now, job.extended ? { ...(worn ? {} : lookPatch('daylight', { picture: job.picture })), picture: job.picture } : { picture: job.picture, pictureOff: null, spread: 'page', ink: job.ink, halo: 'wide', fields: [], scrim: null, autoInk: null, adapt: null, match: null });
    updatePage(job.binderId, job.pageId, { mat: mat ?? null });
    settlePageArt(job.id);
  }, [job, binders, canEdit, updatePage]);

  // A reload is the one thing that ends a drawing already being paid for: the browser asks first.
  useEffect(() => {
    if (!busy || Platform.OS !== 'web') return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [busy]);

  if (!job || Platform.OS !== 'web') return null;
  const says = pageArtSays(job, now);
  const share = job.state === 'drawing' ? (job.parts?.total ? job.parts.done / job.parts.total : 0) : 1;
  const more =
    job.state === 'done' ? `Made in ${artClock(job.seconds ?? 0)} for $${(job.usd ?? 0).toFixed(2)}. It is on the page.`
    : job.state === 'failed' ? (job.why ?? '')
    : job.state === 'ready' ? 'Drawn and saved. It goes on the page as soon as the binder can be edited here.'
    : 'You can close the settings, turn the page or open another binder. Keep this tab open.';
  const elsewhere = !pathname.startsWith(`/binder/${job.binderId}`);
  return (
    <View testID="page-art-progress" style={[local.wrap, { top: 56 + insets.top, right: 12 + insets.right }]}>
      <View style={local.pill}>
        <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" aria-expanded={open} accessibilityLabel={`Page picture: ${says}`} testID="page-art-progress-pill" style={local.pillMain}>
          <View style={[local.dot, job.state === 'failed' && local.dotBad, job.state === 'done' && local.dotGood]} />
          <Text style={local.pillText} numberOfLines={1}>{phone && busy ? pageArtShort(job, now) : says}</Text>
          <Text style={local.chevron}>{open ? '\u25b4' : '\u25be'}</Text>
        </Pressable>
        {busy ? null : (
          <Pressable onPress={() => { setOpen(false); dismissPageArt(); }} accessibilityRole="button" accessibilityLabel="Dismiss" testID="page-art-progress-close" style={local.close}>
            <Text style={local.chevron}>{'\u2715'}</Text>
          </Pressable>
        )}
      </View>
      {open ? (
        <View style={local.card} testID="page-art-progress-card">
          <Text style={local.title}>{job.where}</Text>
          <View style={local.track}><View style={[local.fill, { width: `${Math.round(share * 100)}%` }]} /></View>
          <Text style={local.more}>{more}</Text>
          {elsewhere ? (
            <Pressable onPress={() => router.push(`/binder/${job.binderId}?edit=1` as Href)} accessibilityRole="button" testID="page-art-progress-open" style={local.link}>
              <Text style={local.linkText}>Open the binder</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const local = StyleSheet.create({
  wrap: { position: 'fixed' as 'absolute', zIndex: 39, gap: 8, alignItems: 'flex-end', maxWidth: 280 },
  card: { width: 280, gap: 8, padding: 12, borderRadius: Radius.control, borderWidth: 1, borderColor: Palette.hairlineStrong, backgroundColor: Palette.surface, ...Shadows.page },
  title: { fontSize: FontSize.body, fontWeight: Weight.bold, color: Palette.ink },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: Palette.hairlineStrong },
  fill: { height: 6, borderRadius: 3, backgroundColor: Palette.accent },
  more: { fontSize: FontSize.label, lineHeight: 18, color: Palette.muted },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.accent },
  pill: { flexDirection: 'row', alignItems: 'center', borderRadius: Radius.pill, borderWidth: 1, borderColor: Palette.hairlineStrong, backgroundColor: Palette.surface, ...Shadows.page },
  pillMain: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  pillText: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.ink, fontVariant: ['tabular-nums'] },
  chevron: { fontSize: FontSize.label, color: Palette.muted },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Palette.accent },
  dotGood: { backgroundColor: '#2f9e44' },
  dotBad: { backgroundColor: '#d6336c' },
});
