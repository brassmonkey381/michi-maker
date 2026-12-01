/**
 * THE SHARE SHEET'S PICTURE CONTROLS (owner, 2026-09-15): a backdrop of the owner's choosing
 * behind the share image, and a quick look at the image itself.
 *
 * The backdrop is a hotlinked address kept on the binder (binders.share_backdrop); the share
 * image draws it edge to edge in place of the blurred page art. It is a share setting, not a page
 * setting, so it lives here and nowhere in the editor.
 *
 * The quick look is the same composition at 1x (api/og-image-quick.js), a few seconds to draw,
 * so nobody has to wait for the preview to warm or the poster to render to find out a backdrop
 * is not what they expected.
 */
import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { ImageLinkField, PillButton, Seg } from '@/components/binder/inspector/controls';
import { ArtistShelf } from '@/components/binder/ArtistShelf';
import { PresetPictureGrid } from '@/components/binder/PresetPictureGrid';
import { ThemedText } from '@/components/themed-text';
import { Palette, Radius, Spacing } from '@/constants/theme';
import type { DemoBinder } from '@/data/binderTypes';
import { DEFAULT_SHARE_IMAGE, SHARE_ART_VIEWS, SHARE_IMAGE_STYLES, binderQuickPreviewUrl, downloadBinderHiresImage, type ShareImageOptions } from '@/lib/appUrl';
import { sharePictureFailure, shareVisibility } from '@/data/shareVisibility';
import { useAuth } from '@/store/auth';
import { Dialog } from 'tcgscan-ui';
import { useBinders } from '@/store/binders';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Field, InlineButton, Segmented } from '@/components/ui/modal/ModalParts';
import { ErrorLine, Lede } from '@/components/ui/modal/parts/C';
import { flag } from '@/lib/flags';

/**
 * MIC-086 round 4 ('dev'): the picture chooser and the private-profile question on the one modal
 * shell; the quick look stays a lightbox (its own container) with a 44 pt × and a 44 pt download.
 */
const MODAL_SHELL = flag('modal-shell');

export function ShareBackdropField({ binder }: { binder: DemoBinder }) {
  const store = useBinders();
  const [open, setOpen] = useState(!!binder.shareBackdrop);
  return (
    <View style={styles.block}>
      <View style={styles.head}>
        <ThemedText type="smallBold">Picture behind the share image</ThemedText>
        {binder.shareBackdrop ? (
          <PillButton label="Remove" onPress={() => store.updateBinder(binder.id, { shareBackdrop: null })} testID="share-backdrop-remove" />
        ) : (
          <PillButton label={open ? 'Cancel' : 'Add a picture'} onPress={() => setOpen((v) => !v)} testID="share-backdrop-add" />
        )}
      </View>
      <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
        Shown edge to edge behind the page in link previews and the full-size download, in place of the blurred page art. It never prints.
      </ThemedText>
      {open || binder.shareBackdrop ? (
        <>
          {/* Twenty themes to tap (owner, 2026-10-13), then the link field for a picture of your own. */}
          <PresetPictureGrid
            kind="theme"
            value={binder.shareBackdrop}
            onPick={(shareBackdrop) => store.updateBinder(binder.id, { shareBackdrop })}
            testID="share-backdrop-presets"
          />
          <ArtistShelf
            surface="background"
            value={binder.shareBackdrop}
            onPick={(shareBackdrop) => store.updateBinder(binder.id, { shareBackdrop })}
            testID="share-backdrop-artists"
          />
          <ImageLinkField
            value={binder.shareBackdrop ?? undefined}
            onChange={(shareBackdrop) => store.updateBinder(binder.id, { shareBackdrop })}
            testID="share-backdrop-link"
          />
        </>
      ) : null}
    </View>
  );
}

/**
 * MIC-086 round 3 (owner review, 2026-12-01): the backdrop as ONE row on the share sheet,
 * [picture] Background · Change, which opens the same picker (themes, artists, a link) on its own card.
 */
export function ShareBackdropRow({ binder }: { binder: DemoBinder }) {
  const store = useBinders();
  const [open, setOpen] = useState(false);
  const pick = (shareBackdrop: string | null) => store.updateBinder(binder.id, { shareBackdrop });
  return (
    <>
      <View style={styles.bgRow} testID="share-backdrop-row">
        {binder.shareBackdrop ? (
          <Image source={{ uri: binder.shareBackdrop }} style={styles.bgThumb} contentFit="cover" />
        ) : (
          <View style={[styles.bgThumb, styles.bgNone]} />
        )}
        <View style={styles.bgText}>
          <ThemedText type="smallBold">Background</ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {binder.shareBackdrop ? 'Your picture' : 'Blurred page art'}
          </ThemedText>
        </View>
        <InlineButton label="Change" onPress={() => setOpen(true)} testID="share-backdrop-change" />
      </View>
      <ModalShell
        visible={open}
        onClose={() => setOpen(false)}
        title="Share background"
        subtitle="Behind the page in link previews and the full-size image. Never printed."
        testID="share-backdrop-v2"
        secondary={binder.shareBackdrop ? { label: 'Remove', onPress: () => pick(null), testID: 'share-backdrop-remove' } : undefined}
        primary={{ label: 'Done', onPress: () => setOpen(false), testID: 'share-backdrop-done' }}>
        <PresetPictureGrid kind="theme" value={binder.shareBackdrop} onPick={pick} testID="share-backdrop-presets" />
        <ArtistShelf surface="background" value={binder.shareBackdrop} onPick={(url) => pick(url)} testID="share-backdrop-artists" />
        <ImageLinkField value={binder.shareBackdrop ?? undefined} onChange={(url) => pick(url ?? null)} testID="share-backdrop-link" />
      </ModalShell>
    </>
  );
}

export function QuickPreviewButton({ binder, options = DEFAULT_SHARE_IMAGE, label = 'Quick look at the share image' }: { binder: DemoBinder; options?: ShareImageOptions; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <PillButton label={label} onPress={() => setOpen(true)} testID="share-quick-look" />
      {open ? <QuickPreviewModal binder={binder} options={options} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/**
 * THE EXTRA STEP (owner, 2026-10-27: the share preview and full-size hotkeys "need an extra step
 * (clean, soft, with art view, etc)"). Q and F open this first: the picture's style and which
 * cards it draws, then the quick look or the download. `intent` puts the key's own action first.
 */
export function SharePictureChooser({
  intent,
  onClose,
  onQuick,
  onDownload,
  shell = MODAL_SHELL,
}: {
  intent: 'quick' | 'download';
  onClose: () => void;
  onQuick: (opts: ShareImageOptions) => void;
  onDownload: (opts: ShareImageOptions) => void;
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
}) {
  const [opts, setOpts] = useState<ShareImageOptions>(DEFAULT_SHARE_IMAGE);
  const styleBlurb = SHARE_IMAGE_STYLES.find((s) => s.id === opts.style)?.blurb;
  const viewBlurb = SHARE_ART_VIEWS.find((v) => v.id === opts.artView)?.blurb;
  const quick = (
    <Pressable
      key="quick"
      onPress={() => onQuick(opts)}
      accessibilityRole="button"
      testID="picture-step-quick"
      style={({ pressed }) => [intent === 'quick' ? styles.dlBtn : styles.altBtn, pressed && styles.dim]}>
      <ThemedText type="smallBold" style={intent === 'quick' ? styles.dlText : undefined}>Quick look</ThemedText>
    </Pressable>
  );
  const download = (
    <Pressable
      key="download"
      onPress={() => onDownload(opts)}
      accessibilityRole="button"
      testID="picture-step-download"
      style={({ pressed }) => [intent === 'download' ? styles.dlBtn : styles.altBtn, pressed && styles.dim]}>
      <ThemedText type="smallBold" style={intent === 'download' ? styles.dlText : undefined}>Download full-size image</ThemedText>
    </Pressable>
  );
  if (shell) {
    // The key's own action is the primary; the other is the secondary. Same handlers, same options.
    const quickAction = { label: 'Quick look', onPress: () => onQuick(opts), testID: 'picture-step-quick' };
    const downloadAction = { label: 'Download full-size', onPress: () => onDownload(opts), testID: 'picture-step-download' };
    // Round 6 (36): each blurb sits behind an (i) on its label instead of a line under the control.
    return (
      <ModalShell
        title="The share picture"
        subtitle="Quick look: a few seconds. Full-size: about half a minute."
        onClose={onClose}
        width={520}
        testID="picture-step"
        primary={intent === 'quick' ? quickAction : downloadAction}
        secondary={intent === 'quick' ? downloadAction : quickAction}>
        <Field label="Style" info={styleBlurb} testID="picture-step-style-field">
          <Segmented value={opts.style} options={SHARE_IMAGE_STYLES.map((s) => ({ value: s.id, label: s.label }))} onChange={(style) => setOpts((o) => ({ ...o, style }))} testID="picture-step-style" />
        </Field>
        <Field label="Cards" info={viewBlurb} testID="picture-step-cards-field">
          <Segmented value={opts.artView} options={SHARE_ART_VIEWS.map((v) => ({ value: v.id, label: v.label }))} onChange={(artView) => setOpts((o) => ({ ...o, artView }))} testID="picture-step-cards" />
        </Field>
      </ModalShell>
    );
  }
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" testID="picture-step">
        <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
          <ThemedText type="smallBold">The share picture</ThemedText>
          <View style={styles.block}>
            <ThemedText type="small" themeColor="textSecondary">Style</ThemedText>
            <Seg options={SHARE_IMAGE_STYLES} value={opts.style} onChange={(style) => setOpts((o) => ({ ...o, style }))} />
            <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>{styleBlurb}</ThemedText>
          </View>
          <View style={styles.block}>
            <ThemedText type="small" themeColor="textSecondary">Cards</ThemedText>
            <Seg options={SHARE_ART_VIEWS} value={opts.artView} onChange={(artView) => setOpts((o) => ({ ...o, artView }))} />
            <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>{viewBlurb}</ThemedText>
          </View>
          <View style={styles.row}>{intent === 'quick' ? [quick, download] : [download, quick]}</View>
          <ThemedText type="small" themeColor="textSecondary" style={styles.caption}>
            The quick look takes a few seconds; the download about half a minute. Esc closes.
          </ThemedText>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** The quick share image in a modal: the Share sheet's button opens it, and so does Q (owner, 2026-09-16). */
export function QuickPreviewModal({ binder, options = DEFAULT_SHARE_IMAGE, onClose, shell = MODAL_SHELL }: { binder: DemoBinder; options?: ShareImageOptions; onClose: () => void; /** MIC-086: the shell's private-profile dialog and the lightbox's 44 pt controls (default: the 'modal-shell' flag). */ shell?: boolean }) {
  const auth = useAuth();
  // WHO CAN SEE IT DECIDES WHETHER THERE IS A PICTURE (MIC-025). A public binder of a private
  // profile is hidden from the renderer like from everyone else, so instead of a request that can
  // only fail, the owner gets a pop-up that turns Public profile on and then draws the picture.
  const visibility = shareVisibility(!!binder.isPublic, auth.profile?.is_public);
  const [attempt, setAttempt] = useState(0);
  const src = useMemo(
    () => binderQuickPreviewUrl(binder.id, binder.updatedAt, options) + (attempt ? `&retry=${attempt}` : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [binder.id, attempt],
  );
  const [state, setState] = useState<'loading' | 'ok' | 'failed'>('loading');
  const [fixing, setFixing] = useState<'idle' | 'busy' | 'failed'>('idle');
  const makeProfilePublic = async () => {
    setFixing('busy');
    const r = await auth.updateProfile({ is_public: true });
    if (r.error) {
      setFixing('failed');
      return;
    }
    setFixing('idle');
    setState('loading');
    setAttempt((n) => n + 1); // a fresh request, past any cached refusal
  };
  // THE DOWNLOAD FROM THE PREVIEW (owner, 2026-10-26): what you are looking at is what the
  // full-size file will be, so the button to get it belongs right here, in the same style.
  const [hires, setHires] = useState<'idle' | 'busy' | 'failed'>('idle');
  const downloadHires = async () => {
    if (hires === 'busy') return;
    setHires('busy');
    try {
      await downloadBinderHiresImage(binder.id, binder.updatedAt, options);
      setHires('idle');
    } catch {
      setHires('failed');
    }
  };
  const { width, height } = useWindowDimensions();
  // THE PRIVATE-PROFILE QUESTION, ON ITS OWN (MIC-025, owner 2026-11-09: "fix the styling … we
  // should have a centralized pop up utility"). The kit's Dialog, alone: the preview window and
  // its download button are not drawn underneath it, so nothing can sit on top of its text. Once
  // the profile is public, visibility flips and the preview window below draws the picture.
  if (visibility === 'hidden' && shell) {
    return (
      <ModalShell
        title="Your profile is private"
        subtitle="This binder and its picture are hidden from everyone but you."
        onClose={onClose}
        width={400}
        testID="profile-private-v2"
        secondary={{ label: 'Cancel', onPress: onClose, testID: 'profile-private-cancel' }}
        primary={{ label: fixing === 'busy' ? 'Turning on…' : 'Turn on Public profile', onPress: () => void makeProfilePublic(), busy: fixing === 'busy', testID: 'profile-private-go' }}>
        <Lede>Turn on Public profile to share it. Your other public binders will show too.</Lede>
        {fixing === 'failed' ? <ErrorLine>That did not save. Check your connection and try again.</ErrorLine> : null}
      </ModalShell>
    );
  }
  if (visibility === 'hidden') {
    return (
      <Dialog
        visible
        title="Your profile is private"
        body="So this binder and its picture are hidden from everyone but you. Turn on Public profile to share it. Your other public binders will show too."
        cancel={{ label: 'Cancel', onPress: onClose }}
        confirm={{
          label: fixing === 'busy' ? 'Turning on…' : 'Turn on Public profile',
          onPress: () => void makeProfilePublic(),
          disabled: fixing === 'busy',
        }}
        onClose={onClose}>
        {fixing === 'failed' ? (
          <ThemedText type="small" style={styles.popupError} testID="profile-private-error">
            That did not save. Check your connection and try again.
          </ThemedText>
        ) : null}
      </Dialog>
    );
  }
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close the preview" testID="quick-preview">
        <View style={[styles.frame, { width: Math.min(width - 32, 1100), height: Math.min(height - 120, ((Math.min(width - 32, 1100)) * 1512) / 2568 + 48) }]}>
          {shell ? (
            // MIC-086: a lightbox keeps its container, but gets a visible 44 pt × (tap outside was the only way out).
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close the preview" testID="quick-preview-close" style={({ pressed }) => [styles.v2X, pressed && styles.dim]}>
              <Text style={styles.v2XGlyph}>×</Text>
            </Pressable>
          ) : null}
          {state === 'loading' ? (
            <View style={styles.center}>
              <ActivityIndicator color={Palette.accent} />
              <ThemedText type="small" themeColor="textSecondary">Drawing a quick version, a few seconds…</ThemedText>
            </View>
          ) : null}
          {state === 'failed' ? (
            <View style={styles.center}>
              <ThemedText type="small" themeColor="textSecondary" style={shell ? styles.caption : undefined}>
                {sharePictureFailure(visibility)}
              </ThemedText>
              {/* Round 6 (37): a retry only where one can help. A private or hidden binder's text
                  already names the switch to change. */}
              {shell && visibility === 'public' ? (
                <InlineButton
                  label="Try again"
                  onPress={(e?: { stopPropagation?: () => void }) => {
                    e?.stopPropagation?.();
                    setState('loading');
                    setAttempt((n) => n + 1);
                  }}
                  testID="quick-preview-retry"
                />
              ) : null}
            </View>
          ) : null}
          <Image
            key={src}
            source={{ uri: src }}
            style={[styles.img, state !== 'ok' && styles.hidden]}
            contentFit="contain"
            cachePolicy="none"
            onLoad={() => setState('ok')}
            onError={() => setState('failed')}
          />
          {/* Round 6 (37): on the shell the download and its caption show only over a drawn picture. */}
          {shell && state !== 'ok' ? null : (
            <View style={styles.actions}>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  void downloadHires();
                }}
                disabled={hires === 'busy' || state !== 'ok'}
                accessibilityRole="button"
                testID="quick-preview-download"
                style={({ pressed }) => [styles.dlBtn, shell && styles.v2Btn, (pressed || hires === 'busy' || state !== 'ok') && styles.dim]}>
                {hires === 'busy' ? <ActivityIndicator size="small" color={Palette.accentText} /> : null}
                <ThemedText type="smallBold" style={styles.dlText}>
                  {hires === 'busy' ? 'Rendering, about half a minute…' : 'Download full-size image'}
                </ThemedText>
              </Pressable>
              <ThemedText type="small" themeColor="textSecondary" style={styles.caption}>
                {hires === 'failed' ? 'That render did not finish. Try again in a moment.' : 'A low-resolution look. The download is the full version.'}
              </ThemedText>
            </View>
          )}
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.two, marginTop: Spacing.two },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  hint: { lineHeight: 18 },
  bgRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 44 },
  bgThumb: { width: 44, height: 44, borderRadius: Radius.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: Palette.hairlineStrong },
  bgNone: { backgroundColor: Palette.panel },
  bgText: { flex: 1, minWidth: 0 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  frame: { backgroundColor: Palette.surface, borderRadius: Radius.panel, padding: 12, gap: 8, alignItems: 'center', justifyContent: 'center' },
  center: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  img: { width: '100%', flex: 1 },
  hidden: { opacity: 0 },
  caption: { textAlign: 'center' },
  actions: { alignItems: 'center', gap: 6 },
  dlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.control,
    backgroundColor: Palette.accent,
  },
  dlText: { color: Palette.accentText },
  // The private-profile Dialog's save error (MIC-025).
  popupError: { color: Palette.danger },
  dim: { opacity: 0.6 },
  v2Btn: { minHeight: 44, borderRadius: Radius.pill },
  v2X: { position: 'absolute', top: 4, right: 4, zIndex: 2, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: Palette.surface },
  v2XGlyph: { fontSize: 26, lineHeight: 28, color: Palette.muted },
  card: { backgroundColor: Palette.surface, borderRadius: Radius.panel, padding: Spacing.four, gap: Spacing.three, width: '100%', maxWidth: 520 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, alignItems: 'center' },
  altBtn: {
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.control,
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
  },
});
