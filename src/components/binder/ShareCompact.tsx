/**
 * MIC-097 (Brian, 2026-12-22: "even more compact. Maybe less text and reducing button sprawl"):
 * the Share panel's lower half, after Triage's mock-up. Three blocks, each a heading with its help
 * behind a small (i):
 *  - Pages: ONE grid for both page settings, and a switch for what a tap does (Show / hide or
 *    Featured). Hidden pages grey with the number struck, featured pages solid with a star. One
 *    status line in place of two paragraphs.
 *  - Picture: the two picture switches, then Copy / Quick look / Download in one row.
 *  - Backdrop: one strip of picks, "+ N" for every other picture and the artists, a link button
 *    for a picture of your own. All three open the same picker as before.
 * Every control the panel had is still here; only the words and the rows went.
 */
import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ArtistShelf } from '@/components/binder/ArtistShelf';
import { PresetPictureGrid } from '@/components/binder/PresetPictureGrid';
import { QuickPreviewModal } from '@/components/binder/SharePreview';
import { ImageLinkField, Seg } from '@/components/binder/inspector/controls';
import { ThemedText } from '@/components/themed-text';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import type { DemoBinder } from '@/data/binderTypes';
import { presetFor, presetsOf } from '@/data/presetBackdrops';
import { SHARE_ART_VIEWS, SHARE_IMAGE_STYLES, type ShareImageOptions } from '@/lib/appUrl';
import { useBinders } from '@/store/binders';

/** A heading with its help one tap away. */
export function InfoHeading({ title, help, right, testID }: { title: string; help: string; right?: ReactNode; testID?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.headBlock}>
      <View style={styles.head}>
        <View style={styles.headTitle}>
          <ThemedText type="smallBold">{title}</ThemedText>
          <Pressable
            onPress={() => setOpen((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={`About ${title}`}
            accessibilityState={{ expanded: open }}
            hitSlop={12}
            style={styles.info}
            testID={testID ? `${testID}-info` : undefined}>
            <Text style={styles.infoText}>i</Text>
          </Pressable>
        </View>
        {right}
      </View>
      {open ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.help} testID={testID ? `${testID}-help` : undefined}>
          {help}
        </ThemedText>
      ) : null}
    </View>
  );
}

export interface PageChip {
  id: string;
  no: number;
  isPublic: boolean;
  held: boolean;
}

/** "23 public · 1 hidden · preview shows 4, 5" */
export function pageStatus(pages: PageChip[], featuredNos: number[]): string {
  const held = pages.filter((p) => p.held).length;
  const hidden = pages.filter((p) => !p.isPublic && !p.held).length;
  const shown = pages.length - hidden - held;
  return [
    `${shown} public`,
    hidden ? `${hidden} hidden` : null,
    held ? `${held} held for review` : null,
    featuredNos.length ? `preview shows ${featuredNos.join(', ')}` : 'preview picks your fullest',
  ].filter(Boolean).join(' · ');
}

export type PageTap = 'show' | 'feature';
const TAPS = [
  { id: 'show' as const, label: 'Show / hide' },
  { id: 'feature' as const, label: '★ Featured' },
];

export function SharePageGrid({
  pages,
  featured,
  canFeature,
  onTogglePublic,
  onToggleFeatured,
  onAuto,
}: {
  pages: PageChip[];
  /** The featured page ids, in the order they were picked. */
  featured: string[];
  /** Featuring needs two or more public pages, as before. */
  canFeature: boolean;
  onTogglePublic: (id: string, next: boolean) => void;
  onToggleFeatured: (id: string) => void;
  onAuto: () => void;
}) {
  const [tap, setTap] = useState<PageTap>('show');
  const mode = canFeature ? tap : 'show';
  const featuredNos = pages.filter((p) => featured.includes(p.id)).map((p) => p.no);
  return (
    <View style={styles.block} testID="share-pages">
      <InfoHeading
        title="Pages"
        testID="share-pages"
        help="Show / hide: tap a page to hide it from visitors. Hidden pages stay in your binder for you. Featured: tap up to 2 public pages for the picture a shared link shows; with none, it uses your fullest pages. ⚑ marks a page held private while an image on it is reviewed."
        right={canFeature ? <Seg options={TAPS} value={tap} onChange={setTap} tall /> : null}
      />
      <View style={styles.chips} testID="share-page-chips">
        {pages.map((p) => {
          if (p.held) {
            return (
              <View key={p.id} accessibilityLabel={`Page ${p.no}, held private: an image on it was flagged for review`} style={[styles.chip, styles.chipHidden]}>
                <Text style={[styles.chipText, styles.chipTextHidden]}>{`⚑${p.no}`}</Text>
              </View>
            );
          }
          const isFeatured = featured.includes(p.id);
          const feature = mode === 'feature';
          const disabled = feature && !p.isPublic;
          return (
            <Pressable
              key={p.id}
              onPress={() => (feature ? onToggleFeatured(p.id) : onTogglePublic(p.id, !p.isPublic))}
              disabled={disabled}
              accessibilityRole={feature ? 'checkbox' : 'switch'}
              accessibilityState={feature ? { checked: isFeatured, disabled } : { checked: p.isPublic }}
              accessibilityLabel={
                feature
                  ? `Feature page ${p.no} in the link preview${disabled ? ' (hidden pages cannot be featured)' : ''}`
                  : `Page ${p.no}, ${p.isPublic ? 'public' : 'hidden from public'}`
              }
              hitSlop={4}
              style={({ pressed }) => [styles.chip, !p.isPublic && styles.chipHidden, isFeatured && styles.chipFeatured, pressed && styles.dim]}
              testID={`share-page-${p.no}`}>
              <Text style={[styles.chipText, !p.isPublic && styles.chipTextHidden, isFeatured && styles.chipTextFeatured]}>{p.no}</Text>
              {isFeatured ? <Text style={styles.star}>★</Text> : null}
            </Pressable>
          );
        })}
      </View>
      <View style={styles.statusRow}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.status} testID="share-pages-status">
          {pageStatus(pages, featuredNos)}
        </ThemedText>
        {featured.length ? (
          <Pressable onPress={onAuto} accessibilityRole="button" hitSlop={10} style={styles.link} testID="share-pages-auto">
            <ThemedText type="smallBold" style={styles.linkText}>Auto-pick</ThemedText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** The short picture-button word: a phone shares the page, a desktop copies it. */
export function pictureShort(label: string): string {
  return /^copy/i.test(label.trim()) ? 'Copy' : 'Share';
}
const SHORT_VIEWS: Record<string, string> = { look: 'As shown', cards: 'Full cards' };

export function SharePictureBlock({
  binder,
  opts,
  onOpts,
  onPicture,
  pictureLabel,
  hires,
  onDownload,
}: {
  binder: DemoBinder;
  opts: ShareImageOptions;
  onOpts: (o: ShareImageOptions) => void;
  onPicture?: () => void;
  pictureLabel: string;
  hires: 'idle' | 'busy' | 'failed';
  onDownload: () => void;
}) {
  const [quick, setQuick] = useState(false);
  const styleBlurb = SHARE_IMAGE_STYLES.find((s) => s.id === opts.style)?.blurb ?? '';
  const viewBlurb = SHARE_ART_VIEWS.find((v) => v.id === opts.artView)?.blurb ?? '';
  return (
    <View style={styles.block} testID="share-picture-block">
      <InfoHeading
        title="Picture"
        testID="share-picture"
        right={(
          <View style={styles.segs}>
            <View testID="share-image-style">
              <Seg options={SHARE_IMAGE_STYLES} value={opts.style} onChange={(style) => onOpts({ ...opts, style })} tall />
            </View>
            <View testID="share-image-cards">
              <Seg
                options={SHARE_ART_VIEWS.map((v) => ({ ...v, label: SHORT_VIEWS[v.id] ?? v.label }))}
                value={opts.artView}
                onChange={(artView) => onOpts({ ...opts, artView })}
                labelOf={(o) => SHARE_ART_VIEWS.find((v) => v.id === o.id)?.label ?? o.label}
                tall
              />
            </View>
          </View>
        )}
        help={`${styleBlurb} ${viewBlurb} ${onPicture ? `${pictureShort(pictureLabel)} draws the open page on this device. ` : ''}Quick look draws the share picture in seconds; Download is the poster-size file, about half a minute.`}
      />
      <View style={styles.btnRow}>
        {onPicture ? (
          <Pressable onPress={onPicture} accessibilityRole="button" accessibilityLabel={pictureLabel} testID="share-page-picture" style={({ pressed }) => [styles.btn, pressed && styles.dim]}>
            <Text style={styles.btnText}>{pictureShort(pictureLabel)}</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={() => setQuick(true)} accessibilityRole="button" accessibilityLabel="Quick look at the share image" testID="share-quick-look" style={({ pressed }) => [styles.btn, pressed && styles.dim]}>
          <Text style={styles.btnText}>Quick look</Text>
        </Pressable>
        <Pressable
          onPress={onDownload}
          disabled={hires === 'busy'}
          accessibilityRole="button"
          accessibilityLabel="Download the full-size image"
          testID="share-hires"
          style={({ pressed }) => [styles.btn, (pressed || hires === 'busy') && styles.dim]}>
          {hires === 'busy' ? <ActivityIndicator size="small" color={Palette.accent} /> : null}
          <Text style={styles.btnText}>{hires === 'busy' ? 'Rendering' : 'Download'}</Text>
        </Pressable>
      </View>
      {hires === 'busy' ? <ThemedText type="small" themeColor="textSecondary">Drawing the full-size image, about half a minute.</ThemedText> : null}
      {hires === 'failed' ? <ThemedText type="small" style={styles.warn}>That render did not finish. Try again in a moment.</ThemedText> : null}
      {quick ? <QuickPreviewModal binder={binder} options={opts} onClose={() => setQuick(false)} /> : null}
    </View>
  );
}

const STRIP = 4; // 4 picks + more + link = 6 tiles of 48 at 6 apart: 318 px, inside a 390 phone's panel
const PROVIDERS: Record<string, string> = { pexels: 'Pexels', pixabay: 'Pixabay', unsplash: 'Unsplash' };

/** "Water · photo by jplenio on Pixabay", "Your picture", or what shows with none. */
export function backdropCaption(url: string | null | undefined): string {
  if (!url) return 'None: the page art, blurred';
  const p = presetFor(url);
  if (!p) return 'Your picture';
  const where = PROVIDERS[(p as { provider?: string }).provider ?? ''];
  const who = (p as { author?: string }).author?.trim();
  return [p.label, who ? `photo by ${who}${where ? ` on ${where}` : ''}` : null].filter(Boolean).join(' · ');
}

export function ShareBackdropStrip({ binder }: { binder: DemoBinder }) {
  const store = useBinders();
  const [open, setOpen] = useState(false);
  const pick = (shareBackdrop: string | null) => store.updateBinder(binder.id, { shareBackdrop });
  const themes = presetsOf('theme');
  const current = binder.shareBackdrop ?? null;
  const chosen = presetFor(current);
  // The picture in use first (a pasted one too), then the first themes.
  const strip = [
    ...(current ? [{ id: chosen?.id ?? 'own', thumb: chosen?.thumb ?? current, url: current, label: chosen?.label ?? 'Your picture' }] : []),
    ...themes.filter((t) => t.url !== current).map((t) => ({ id: t.id, thumb: t.thumb, url: t.url, label: t.label })),
  ].slice(0, STRIP);
  const rest = themes.length - strip.filter((s) => s.id !== 'own').length;
  return (
    <View style={styles.block} testID="share-backdrop-strip">
      <InfoHeading
        title="Backdrop"
        testID="share-backdrop"
        help="Shown edge to edge behind the page in link previews and the full-size download, in place of the blurred page art. It never prints."
        right={current ? (
          <Pressable onPress={() => pick(null)} accessibilityRole="button" hitSlop={10} style={styles.link} testID="share-backdrop-remove">
            <ThemedText type="smallBold" themeColor="textSecondary">Remove</ThemedText>
          </Pressable>
        ) : null}
      />
      <View style={styles.tiles}>
        {strip.map((t) => {
          const on = t.url === current;
          return (
            <Pressable key={t.id} onPress={() => pick(t.url)} accessibilityRole="button" accessibilityLabel={`Backdrop: ${t.label}`} accessibilityState={{ selected: on }} style={[styles.tile, on && styles.tileOn]} testID={`share-backdrop-${t.id}`}>
              <Image source={{ uri: t.thumb }} style={styles.tileImg} contentFit="cover" />
            </Pressable>
          );
        })}
        <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`More backdrops: ${rest} pictures and the artists`} style={[styles.tile, styles.tileMore]} testID="share-backdrop-more">
          <Text style={styles.moreText}>{`+ ${rest}`}</Text>
        </Pressable>
        <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Use a link to your own picture" style={[styles.tile, styles.tileMore]} testID="share-backdrop-link-btn">
          <Text style={styles.moreText}>🔗</Text>
        </Pressable>
      </View>
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} testID="share-backdrop-caption">
        {backdropCaption(current)}
      </ThemedText>
      <ModalShell
        visible={open}
        onClose={() => setOpen(false)}
        title="Share backdrop"
        subtitle="Behind the page in link previews and the full-size image. Never printed."
        testID="share-backdrop-picker"
        secondary={current ? { label: 'Remove', onPress: () => pick(null), testID: 'share-backdrop-picker-remove' } : undefined}
        primary={{ label: 'Done', onPress: () => setOpen(false), testID: 'share-backdrop-done' }}>
        <PresetPictureGrid kind="theme" value={current} onPick={pick} testID="share-backdrop-presets" />
        <ArtistShelf surface="background" value={current} onPick={(url) => pick(url)} testID="share-backdrop-artists" />
        <ImageLinkField value={current ?? undefined} onChange={(url) => pick(url || null)} large testID="share-backdrop-link" />
      </ModalShell>
    </View>
  );
}

const CHIP = 36;
const styles = StyleSheet.create({
  block: { gap: Spacing.two, paddingTop: Spacing.three, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Palette.hairlineStrong },
  headBlock: { gap: Spacing.one },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: Spacing.two, minHeight: 44 },
  headTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  info: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: Palette.muted, alignItems: 'center', justifyContent: 'center' },
  infoText: { fontSize: FontSize.label, lineHeight: 15, color: Palette.muted, fontWeight: Weight.semibold, fontStyle: 'italic' },
  help: { lineHeight: 18 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  chip: { width: CHIP, height: CHIP, borderRadius: Radius.sm, borderWidth: 1, borderColor: Palette.accent, backgroundColor: Palette.surface, alignItems: 'center', justifyContent: 'center' },
  chipHidden: { borderColor: Palette.hairlineStrong, backgroundColor: Palette.panel },
  chipFeatured: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  chipText: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.accent },
  chipTextHidden: { color: Palette.muted, textDecorationLine: 'line-through' },
  chipTextFeatured: { color: Palette.accentText },
  star: { position: 'absolute', top: -7, right: -5, fontSize: FontSize.label, color: Palette.warning },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  status: { flex: 1, minWidth: 0 },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { color: Palette.accent },
  segs: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  btnRow: { flexDirection: 'row', gap: Spacing.two },
  btn: { flex: 1, minHeight: 44, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.control, borderWidth: 1, borderColor: Palette.hairlineStrong, backgroundColor: Palette.surface, paddingHorizontal: Spacing.two },
  btnText: { fontSize: FontSize.control, fontWeight: Weight.semibold, color: Palette.accent },
  warn: { color: Palette.warning },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tile: { width: 48, height: 44, borderRadius: Radius.sm, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent' },
  tileOn: { borderColor: Palette.accent },
  tileImg: { width: '100%', height: '100%' },
  tileMore: { borderStyle: 'dashed', borderColor: Palette.hairlineStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: Palette.surface },
  moreText: { fontSize: FontSize.label, color: Palette.muted, fontWeight: Weight.semibold },
  dim: { opacity: 0.6 },
});
