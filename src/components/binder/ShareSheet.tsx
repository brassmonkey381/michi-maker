/**
 * Share a binder. Flips the binder's public flag (persisted via the store → `is_public`)
 * and surfaces the shareable `/binder/[id]` link. Web copies to the clipboard; native uses
 * the system share sheet. Only shown for the owner's own cloud binders.
 */
import { useEffect, useRef, useState } from 'react';
import { busyLook, useBusyAction } from '@/hooks/use-busy-action';
import { InstagramFormatsSheet, QrSheet } from '@/components/binder/ShareExtras';
import { flag } from '@/lib/flags';
import type { PageImageInput } from '@/lib/pageImage';

/** MIC-017 piece 9 ('dev'): Instagram formats, a QR code and the picture lead the sheet. */
const SHARE_MINIMAL = flag('share-minimal');
/** MIC-086 ('dev'): the sheet on the one modal shell. */
const MODAL_SHELL = flag('modal-shell');
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import { Seg } from '@/components/binder/inspector/controls';
import { ContestEntrySection } from '@/components/contest/ContestEntrySection';
import { QuickPreviewButton, ShareBackdropField, ShareBackdropRow } from '@/components/binder/SharePreview';
import { ThemedText } from '@/components/themed-text';
import { track } from '@/lib/analytics';
import { DialogCard } from '@/components/ui/DialogCard';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Checklist, ChoiceCards, CopyField, Field, Glyph, InlineButton, MoreOptions, PageToggles, Section, Segmented, ToggleRow } from '@/components/ui/modal/ModalParts';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { privateArtInBinder, type PrivateArtRef } from '@/data/artAttributionCheck';
import { COVER_SURFACE_LABELS } from '@/data/binderModels';
import { fetchShareKey } from '@/data/binderRepo';
import type { DemoBinder } from '@/data/binderTypes';
import { CONTEST } from '@/data/contest';
import { useTheme } from '@/hooks/use-theme';
import { previewDeepLinkPage } from '@/data/previewPages';
import { DEFAULT_SHARE_IMAGE, SHARE_ART_VIEWS, SHARE_IMAGE_STYLES, binderShareUrl, downloadBinderHiresImage, warmBinderPreview, type ShareImageOptions } from '@/lib/appUrl';
import { shareVisibility, visibilityChip, visibilityDetail } from '@/data/shareVisibility';
import { useAuth } from '@/store/auth';
import { useBinders } from '@/store/binders';
import { AuthSheet } from '@/components/auth/AuthSheet';

export function ShareSheet({
  visible,
  binder,
  isPublic,
  onClose,
  onSetPublic,
  onSetPagePublic,
  onSetSharePages,
  onToast,
  onPicture,
  pictureLabel = 'Share this page as a picture',
  pictureInput,
  shell = MODAL_SHELL,
}: {
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag; /lab/modals sets it). */
  shell?: boolean;
  /** The open page, for the Instagram formats (MIC-017 piece 9). */
  pictureInput?: () => PageImageInput;
  visible: boolean;
  binder: DemoBinder;
  isPublic: boolean;
  onClose: () => void;
  onSetPublic: (v: boolean) => void;
  /** Toggle a single page's visibility to public viewers (only meaningful when the binder is public). */
  onSetPagePublic: (pageId: string, isPublic: boolean) => void;
  /** Set the up-to-2 pages featured in the shared-link preview ([] = auto, the fullest pages). */
  onSetSharePages: (pageIds: string[]) => void;
  /** Surface a blocked action (e.g. the contest public-page cap) as a toast in the host screen. */
  onToast?: (message: string) => void;
  /** Draw the open page as a picture and hand it to the share sheet (lib/pageImage). Web only. */
  onPicture?: () => void;
  /** What the picture button says: a phone shares, a desktop copies (owner, 2026-11-06). */
  pictureLabel?: string;
}) {
  const theme = useTheme();
  // The up-to-2 pages featured in the link preview ([] = auto), as a comparable string. It is also
  // the input the server keys share_key on, so it drives the link refresh below as well as the
  // chips further down and the preview warmth at the bottom.
  const featured = (binder.sharePageIds ?? []).join(',');

  // THE LINK'S ?v=, kept current for as long as the sheet is open.
  //
  // share_key is written SERVER-SIDE by a trigger, so the store's copy goes stale the moment the
  // preview changes — and featuring a different page changes it. Re-reading it only when the sheet
  // OPENED was why "Copy link" kept handing over the previous link right through the re-render that
  // followed, until the sheet was closed and reopened. So it is re-read on every featured-page
  // change too: the tap that starts the preview rendering starts this.
  //
  // Held AGAINST the selection it was read for, so a key belonging to the old selection can never
  // be shown as the current one. The retries are not decoration: the featured-page write is
  // optimistic, so for a round trip the row still holds the previous share_page_ids and answers
  // with the key we already have. That answer means "not written yet", and asking again is the
  // whole fix — the last attempt takes whatever it gets rather than waiting for ever.
  const [liveKey, setLiveKey] = useState<{ featured: string; value: string } | null>(null);
  const lastRead = useRef<{ featured: string; value: string } | null>(null);
  useEffect(() => {
    if (!visible || binder.isExample) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    // Only a CHANGED selection has a key to out-wait; a sheet's first read takes what it gets.
    const stale =
      lastRead.current && lastRead.current.featured !== featured ? lastRead.current.value : null;
    const GAPS = [0, 400, 1200, 3000];
    const read = () => {
      timer = setTimeout(() => {
        void fetchShareKey(binder.id).then((value) => {
          if (!live) return;
          const last = attempt >= GAPS.length - 1;
          if (value != null && (value !== stale || last)) {
            lastRead.current = { featured, value };
            setLiveKey({ featured, value });
            return;
          }
          if (last) return; // the read itself failed; the store's key still opens the binder
          attempt += 1;
          read();
        });
      }, GAPS[attempt]);
    };
    read();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [visible, binder.id, binder.isExample, featured]);
  // While the new key is in flight the link on show still points at the previous preview — the box
  // dims and copying is held for the moment it takes, rather than putting a link at the old preview
  // on the clipboard. It resolves itself; nothing here needs the user to do anything.
  const linkStale = liveKey != null && liveKey.featured !== featured;
  // The link carries the page its preview image shows, so the unfurled picture and the page the
  // binder opens on are the same thing. Recomputed with the binder because featuring a page in this
  // very sheet changes both the picture and the link.
  const [igOpen, setIgOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const url = binderShareUrl(binder.id, liveKey?.value ?? binder.shareKey, previewDeepLinkPage(binder));
  const [copied, setCopied] = useState(false);

  // Park the link box at its FAR RIGHT, where ?v= lives. The tail is the only part that ever
  // changes, so keeping it in view is what makes a refreshed link visible at a glance.
  const linkScroll = useRef<ScrollView>(null);
  useEffect(() => {
    // A new key is the same LENGTH as the old one, so the content never resizes and
    // onContentSizeChange (which handles first layout) does not fire for it — this does.
    linkScroll.current?.scrollToEnd({ animated: true });
  }, [url]);
  // Whether this binder is a contest entry (reported up by ContestEntrySection, which loads it).
  // An ENTERED binder may show at most CONTEST.pageCap public pages, so flipping one more page
  // public past the cap is blocked here with a toast.
  const [entered, setEntered] = useState(false);
  const publicPageCount = binder.pages.filter((p) => p.isPublic ?? true).length;
  const setPagePublic = (pageId: string, next: boolean) => {
    if (next && entered && publicPageCount >= CONTEST.pageCap) {
      onToast?.(
        `Contest entries can show at most ${CONTEST.pageCap} public pages. Hide another page first.`,
      );
      return;
    }
    onSetPagePublic(pageId, next);
  };
  // Up-to-2 pages featured in the shared-link preview ([] = auto). Tap to add/remove.
  const sharePageIds = binder.sharePageIds ?? [];
  const toggleFeatured = (pageId: string) => {
    if (sharePageIds.includes(pageId)) onSetSharePages(sharePageIds.filter((x) => x !== pageId));
    else if (sharePageIds.length < 2) onSetSharePages([...sharePageIds, pageId]);
    else onToast?.('You can feature up to 2 pages. Tap one to remove it first.');
  };
  // Sharing gate. Two blockers before a binder can go public:
  //  1. PRIVATE art (copied from another binder, or a legacy unhosted hotlink): remove first.
  //  2. The rights attestation, ONCE PER ACCOUNT (profiles.rights_attested_at) rather than per
  //     binder. An account that accepted it (here, in the RightsPrompt, or in Settings) flips
  //     public with no further ceremony; accepting here records it for every future share too.
  const auth = useAuth();
  const store = useBinders();
  const accountAttested = !!auth.profile?.rights_attested_at;
  const [privateArt, setPrivateArt] = useState<PrivateArtRef[] | null>(null);
  const [awaitingAttest, setAwaitingAttest] = useState(false);
  // SHARING NEEDS AN ACCOUNT (owner, 2026-10-16). A guest (anonymous session) can build, but a
  // binder credited to nobody is not published: the policy refuses the flip (migration
  // 20261017000000), and here the toggle opens the account sheet instead. Upgrading keeps the
  // same user id, so the binder is theirs to share the moment they are signed up.
  const [awaitingAccount, setAwaitingAccount] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [attested, setAttested] = useState(false);
  const [attestBusy, setAttestBusy] = useState(false);
  // Converting hotlink art into copies we host. Since the only thing that still blocks sharing
  // is an image we do not serve, the blocker box offers to FIX itself: fetch each off-site
  // image, save it to the user's bucket, keep the credit. What converts is public-eligible;
  // what a site refuses to hand over stays private until uploaded by hand.
  const [converting, setConverting] = useState(false);
  const [convertNote, setConvertNote] = useState<string | null>(null);
  const rehost = () => {
    if (converting) return;
    setConverting(true);
    setConvertNote(null);
    void store
      .rehostBinderArt(binder.id)
      .then(({ fixed, failed, binder: updated }) => {
        const left = updated ? privateArtInBinder(updated) : privateArtInBinder(binder);
        if (left.length === 0) {
          // Everything converted: pick the flow up exactly where the toggle would have.
          setPrivateArt(null);
          if (accountAttested) onSetPublic(true);
          else setAwaitingAttest(true);
          if (fixed) onToast?.(`Saved ${fixed} ${fixed === 1 ? 'copy' : 'copies'} to your account.`);
        } else {
          setPrivateArt(left);
          setConvertNote(
            `Saved ${fixed} ${fixed === 1 ? 'copy' : 'copies'}. ${failed} couldn’t be fetched, ` +
              'download those images and use Upload in Slice Studio instead.',
          );
        }
      })
      .catch(() => setConvertNote('Couldn’t save copies just now. Try again in a moment.'))
      .finally(() => setConverting(false));
  };

  const handleToggle = (next: boolean) => {
    if (!next) {
      setPrivateArt(null);
      setAwaitingAttest(false);
      setAwaitingAccount(false);
      onSetPublic(false); // going private is always allowed
      return;
    }
    if (auth.isGuest) {
      setAwaitingAccount(true);
      return;
    }
    const priv = privateArtInBinder(binder);
    if (priv.length > 0) {
      setPrivateArt(priv); // block: copied art / unhosted legacy art
      setAwaitingAttest(false);
      return;
    }
    setPrivateArt(null);
    if (accountAttested) {
      onSetPublic(true); // the account already answered the rights question
      return;
    }
    setAwaitingAttest(true);
  };

  const confirmPublic = () => {
    if (!attested || attestBusy) return;
    setAttestBusy(true);
    // Persist the acceptance on the account, then flip. If the write fails the binder still goes
    // public (the user did just attest, on this device, with the box checked); the next share
    // will simply ask again, which is the safe direction to fail in.
    void auth
      .updateProfile({ rights_attested_at: new Date().toISOString() })
      .finally(() => {
        setAttestBusy(false);
        setAwaitingAttest(false);
        onSetPublic(true);
      });
  };

  // PREVIEW WARMTH. Composing the link-preview image takes ten seconds or more, and no link
  // scraper waits that long — so it is rendered here, up front, the moment this sheet opens.
  //
  // The result is stored AGAINST WHAT WAS WARMED rather than as a bare flag, because featuring a
  // different page changes the preview and must put the indicator honestly back to "preparing".
  // Deriving the state from that key means any change re-arms it with no reset to remember
  // (`featured` is declared at the top, with the link refresh the same input drives).
  // shareKey is the server's own "the preview changed" signal — a trigger rewrites it whenever the
  // image would differ — so it belongs in the key next to the featured pages. Without it, an edit
  // made while this sheet is open could leave a stale tick claiming a preview the link no longer
  // points at.
  const warmKey = `${binder.id}:${featured}:${binder.shareKey ?? ''}`;
  const [warmed, setWarmed] = useState<{ key: string; state: 'ready' | 'failed' } | null>(null);
  const warmth = !isPublic ? 'idle' : warmed?.key === warmKey ? warmed.state : 'warming';

  // THE POSTER-SCALE DOWNLOAD (owner decision 2026-09-08, manual only). The same picture as the
  // link preview at twice the scale, rendered when pressed: for posting the image itself where
  // people zoom in, rather than the link. It takes half a minute the first time, so the button
  // says so and stays busy until the file lands.
  const [hires, setHires] = useState<'idle' | 'busy' | 'failed'>('idle');
  // THE PICTURE'S STYLE (owner, 2026-10-25): soft (the original) or clean. Picks the download and
  // the quick look; the link preview the scrapers fetch stays soft.
  const [imageOpts, setImageOpts] = useState<ShareImageOptions>(DEFAULT_SHARE_IMAGE);
  const downloadHires = async () => {
    if (hires === 'busy') return;
    setHires('busy');
    try {
      await downloadBinderHiresImage(binder.id, binder.updatedAt, imageOpts);
      track('share.hires', { surface: 'share_sheet', binder_id: binder.id, style: imageOpts.style, cards: imageOpts.artView });
      setHires('idle');
    } catch {
      setHires('failed');
    }
  };

  /* eslint-disable react-hooks/set-state-in-effect -- see the stale-failure note below. */
  useEffect(() => {
    if (!visible || !isPublic) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;

    // A failure recorded during a PREVIOUS opening of this sheet is stale — the preview has very
    // likely finished since. Drop it so this opening starts by re-checking rather than by showing
    // a red line about a picture that is now sitting in the CDN. Only ever clears a failure; a
    // "ready" is still true and is kept so the tick does not flicker on reopen.
    setWarmed((prev) => (prev?.state === 'failed' ? null : prev));

    // RETRIES — and the first gap is not merely a debounce for a burst of featured-page taps.
    //
    // Flipping a binder public is OPTIMISTIC: the store updates local state immediately and writes
    // to the database in the background, so `isPublic` is true here a round trip before the server
    // agrees. A warm sent inside that window asks about a binder the server still reads as private
    // and is answered "not public" — and with a single attempt that raced answer was FINAL. The
    // indicator then sat on "isn't ready" for a preview that was fine a moment later, because
    // nothing in the deps ever changed to make it look again.
    //
    // So a failure is not believed until the attempts run out. Anything transient — the publish
    // race, a network blip, a cold render that timed out — corrects itself, and the spinner goes
    // on saying "preparing", which is the honest thing to show while the answer isn't known yet.
    const GAPS = [400, 1500, 4000];
    const attemptWarm = () => {
      timer = setTimeout(() => {
        void warmBinderPreview(binder.id).then((state) => {
          if (!live) return;
          if (state === 'ready' || attempt >= GAPS.length - 1) {
            setWarmed({ key: warmKey, state });
            return;
          }
          attempt += 1;
          attemptWarm();
        });
      }, GAPS[attempt]);
    };
    attemptWarm();

    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [visible, isPublic, binder.id, warmKey]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const shareAction = useBusyAction();
  const onShare = async () => {
    if (linkStale) return; // a re-read away from the current link; do not hand over the old one
    // A last attempt if the preview isn't already warm — this is the final moment before the link
    // is actually somewhere. Skipped when it's ready, since that call would only cost a CDN hit.
    if (warmth !== 'ready') {
      void warmBinderPreview(binder.id).then((state) => setWarmed({ key: warmKey, state }));
    }
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        track('share.link', { how: 'copy', binder_id: binder.id });
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      } else {
        await Share.share({ message: url, url });
        track('share.link', { how: 'native', binder_id: binder.id });
      }
    } catch {
      // user cancelled the share sheet, or clipboard denied — no-op
    }
  };

  // MIC-086 ('dev', ?dev=1): the same sheet on the one modal shell. Every hook and handler above
  // is shared; only the layout differs, so the two can be compared side by side.
  if (shell) {
    const cards = binder.pages.reduce((t, p) => t + p.slots.filter((sl) => sl.cardId).length, 0);
    const publicPages = binder.pages.filter((p) => (p.isPublic ?? true) && !p.moderationHold);
    const gate = (privateArt?.length ?? 0) > 0 || awaitingAccount || awaitingAttest;
    const copyLink = () => shareAction.run(onShare);
    const styleName = SHARE_IMAGE_STYLES.find((x) => x.id === imageOpts.style)?.label ?? '';
    // Round 6 (33): pages · cards; the visibility words only when they warn (set public, but the
    // profile hides it). The Segmented already says Only me / Anyone with the link.
    const visibility = shareVisibility(isPublic, auth.profile?.is_public);
    return (
      <>
        <ModalShell
          visible={visible}
          onClose={onClose}
          title={`Share "${binder.title}"`}
          subtitle={`${binder.pages.length} ${binder.pages.length === 1 ? 'page' : 'pages'} · ${cards} ${cards === 1 ? 'card' : 'cards'}${visibility === 'hidden' ? ` · ${visibilityChip('hidden').tip}` : ''}`}
          testID="share-v2"
          secondary={{ label: 'Done', onPress: onClose, testID: 'share-v2-done' }}
          primary={
            isPublic
              ? { label: linkStale ? 'Updating link' : copied ? 'Copied ✓' : Platform.OS === 'web' ? 'Copy link' : 'Share link', onPress: copyLink, busy: shareAction.busy, disabled: linkStale, testID: 'share-v2-primary' }
              : gate
                ? undefined
                : { label: 'Turn on sharing', onPress: () => handleToggle(true), testID: 'share-v2-primary' }
          }>
          {/* 1. THE PICTURES FIRST (owner, 2026-11-30): they work with sharing off, drawn on this
              device from the open page, so they lead. */}
          <Section title="Share as">
            <ChoiceCards
              choices={[
                ...(pictureInput ? [{ key: 'ig', label: 'Instagram', icon: <Glyph>◎</Glyph>, testID: 'share-v2-instagram', onPress: () => { setIgOpen(true); return false as const; } }] : []),
                { key: 'qr', label: 'QR code', icon: <Glyph>▦</Glyph>, testID: 'share-v2-qr', onPress: () => { setQrOpen(true); return false as const; } },
                ...(onPicture ? [{ key: 'pic', label: 'Picture', icon: <Glyph>▣</Glyph>, testID: 'share-v2-picture', onPress: () => { onPicture(); return 'Picture made'; } }] : []),
              ]}
            />
          </Section>

          {/* 2. SHARING, THEN THE LINK. */}
          <Section title="Who can see it">
            <Segmented
              value={isPublic ? 'link' : 'me'}
              options={[
                { value: 'me', label: 'Only me' },
                { value: 'link', label: 'Anyone with the link' },
              ]}
              onChange={(v) => handleToggle(v === 'link')}
              testID="share-v2-who"
            />

            {privateArt && privateArt.length > 0 ? (
              <View style={v2.gate}>
                <Checklist items={[{ tone: 'warn', text: `${privateArt.length} art ${privateArt.length === 1 ? 'piece links to an image' : 'pieces link to images'} we don’t host, so this binder can’t be shared yet.` }]} />
                <Text style={v2.hint}>Save copies to your account and sharing unlocks, with the original credited.</Text>
                <InlineButton label={converting ? 'Saving copies…' : 'Save copies to my account'} onPress={rehost} busy={converting} />
                {convertNote ? <Text style={v2.hint}>{convertNote}</Text> : null}
                {privateArt.slice(0, 6).map((u) => (
                  <Text key={u.slotId} style={v2.hint}>
                    {u.surface ? `• Cover, ${COVER_SURFACE_LABELS[u.surface]}` : `• Page ${u.page}, row ${u.row} col ${u.col}`}
                  </Text>
                ))}
              </View>
            ) : null}

            {awaitingAccount ? (
              <View style={v2.gate} testID="share-v2-account">
                <Text style={v2.gateTitle}>Sign up to share</Text>
                <Text style={v2.hint}>Public binders carry their maker’s name, and you are building as a guest. An account keeps everything you made.</Text>
                <InlineButton label="Create an account" onPress={() => setAuthOpen(true)} />
                <AuthSheet visible={authOpen} onClose={() => setAuthOpen(false)} />
              </View>
            ) : null}

            {awaitingAttest ? (
              <View style={v2.gate}>
                <ToggleRow
                  label="I have the rights to this art"
                  detail="I own, created or have the rights to the art in binders I share, and I agree to the Terms of Service. This applies to binders I share from now on."
                  value={attested}
                  onChange={setAttested}
                  testID="share-v2-attest"
                />
                <InlineButton label={busyLook(attestBusy) ? 'Making it public…' : 'Make public'} onPress={confirmPublic} disabled={!attested} busy={busyLook(attestBusy)} />
              </View>
            ) : null}

            {isPublic ? (
              <>
                {/* Round 6 (33): the footer's primary copies, so the link box is the link alone. */}
                <CopyField value={url} stale={linkStale} button={false} testID="share-v2-link" />
                {/* Round 3: one short line, and none once the preview picture is ready. */}
                {warmth !== 'ready' ? (
                  <Text style={[v2.hint, warmth === 'failed' && v2.warn]} numberOfLines={1}>
                    {warmth === 'warming' ? 'Preview picture on its way. The link works now.' : 'No preview picture yet. The link still works.'}
                  </Text>
                ) : null}
              </>
            ) : (
              <Text style={v2.hint}>Turn on sharing for a link anyone can open. The pictures above work either way.</Text>
            )}
          </Section>

          {isPublic ? (
            <>
              {/* 3. WHAT VISITORS GET, outside the fold: copies and which pages they see. */}
              <Section title="Visitors">
                <ToggleRow
                  label="Let people duplicate it"
                  detail={binder.allowCopies ? 'Your art stays credited.' : undefined}
                  value={!!binder.allowCopies}
                  onChange={(on) => store.updateBinder(binder.id, { allowCopies: on })}
                  testID="share-v2-copies"
                />
                {binder.pages.length > 1 ? (
                  <Field label="Pages visitors see · tap to hide">
                    <PageToggles
                      pages={binder.pages.map((p, i) => ({ id: p.id, no: i + 1, on: p.isPublic ?? true, held: !!p.moderationHold }))}
                      onToggle={(id, on) => setPagePublic(id, on)}
                      testID="share-v2-pages"
                    />
                  </Field>
                ) : null}
              </Section>

              {/* 4. MORE OPTIONS: only the picture that gets drawn (owner, 2026-11-30). */}
              <MoreOptions
                title="Share picture options"
                testID="share-v2-more"
                summary={`${styleName} picture · ${sharePageIds.length ? `link shows page ${binder.pages.map((p, i) => (sharePageIds.includes(p.id) ? i + 1 : 0)).filter(Boolean).join(' and ')}` : 'link shows your fullest pages'}${binder.shareBackdrop ? ' · own background' : ''}`}>
                <Field label="Picture style">
                  <Segmented value={imageOpts.style} options={SHARE_IMAGE_STYLES.map((o) => ({ value: o.id, label: o.label }))} onChange={(style) => setImageOpts((o) => ({ ...o, style }))} testID="share-v2-style" />
                </Field>
                <Field label="Cards in the picture">
                  <Segmented value={imageOpts.artView} options={SHARE_ART_VIEWS.map((o) => ({ value: o.id, label: o.label }))} onChange={(artView) => setImageOpts((o) => ({ ...o, artView }))} testID="share-v2-artview" />
                </Field>
                <ShareBackdropRow binder={binder} />
                {publicPages.length > 1 ? (
                  <Field
                    label={sharePageIds.length ? 'Link preview pages · up to 2' : 'Link preview pages · auto'}
                    action={sharePageIds.length ? <InlineButton label="Back to automatic" onPress={() => onSetSharePages([])} /> : null}>
                    <PageToggles
                      pages={binder.pages.filter((p) => p.isPublic ?? true).map((p) => ({ id: p.id, no: binder.pages.indexOf(p) + 1, on: sharePageIds.includes(p.id), held: false }))}
                      onToggle={(id) => toggleFeatured(id)}
                      testID="share-v2-featured"
                    />
                  </Field>
                ) : null}
                <View style={v2.row}>
                  <QuickPreviewButton binder={binder} options={imageOpts} label="Quick look" />
                  <InlineButton label={hires === 'busy' ? 'Rendering, about half a minute…' : 'Full-size image'} onPress={() => void downloadHires()} busy={hires === 'busy'} testID="share-v2-hires" />
                </View>
                {hires === 'failed' ? <Text style={[v2.hint, v2.warn]}>That render did not finish. Try again in a moment.</Text> : null}
              </MoreOptions>
              <ContestEntrySection binder={binder} onEntryChange={(c) => setEntered(c != null)} />
            </>
          ) : null}
        </ModalShell>
        <InstagramFormatsSheet visible={igOpen} input={igOpen && pictureInput ? pictureInput() : null} link={url} onClose={() => setIgOpen(false)} onToast={onToast} />
        <QrSheet visible={qrOpen} link={url} title={binder.title} onClose={() => setQrOpen(false)} onToast={onToast} />
      </>
    );
  }

  return (
    <>
    <DialogCard visible={visible} onClose={onClose} maxWidth={420} title="Share binder">
            {SHARE_MINIMAL ? (
              <View style={styles.bigRow} testID="share-big-row">
                {pictureInput ? (
                  <Pressable onPress={() => setIgOpen(true)} accessibilityRole="button" testID="share-instagram" style={({ pressed }) => [styles.bigBtn, pressed && styles.dim]}>
                    <Text style={styles.bigGlyph}>◎</Text>
                    <ThemedText type="smallBold">Instagram</ThemedText>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => setQrOpen(true)} accessibilityRole="button" testID="share-qr" style={({ pressed }) => [styles.bigBtn, pressed && styles.dim]}>
                  <Text style={styles.bigGlyph}>▦</Text>
                  <ThemedText type="smallBold">QR code</ThemedText>
                </Pressable>
                {onPicture ? (
                  <Pressable onPress={onPicture} accessibilityRole="button" testID="share-picture" style={({ pressed }) => [styles.bigBtn, pressed && styles.dim]}>
                    <Text style={styles.bigGlyph}>▣</Text>
                    <ThemedText type="smallBold">Picture</ThemedText>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            <View style={styles.toggleRow}>
              <View style={styles.toggleText}>
                <ThemedText type="smallBold">Anyone with the link</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {/* Both switches decide who can see it (MIC-025): set public but with a private
                      profile, it is hidden from everyone but the owner. */}
                  {visibilityDetail(shareVisibility(isPublic, auth.profile?.is_public))}
                </ThemedText>
              </View>
              <Switch value={isPublic} onValueChange={handleToggle} trackColor={{ true: Palette.accent, false: theme.backgroundSelected }} />
            </View>

            {/* LET PEOPLE DUPLICATE IT (owner, 2026-09-16). Off by default. A visitor then gets a
                Duplicate button and a private copy of their own, with this binder's custom art
                credited as borrowed rather than theirs to re-share. Only meaningful while public. */}
            {isPublic ? (
              <View style={styles.toggleRow}>
                <View style={styles.toggleText}>
                  <ThemedText type="smallBold">Let people duplicate it</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {binder.allowCopies
                      ? 'Visitors can copy this binder into their own account to edit. Your art stays credited to you.'
                      : 'Visitors can look, not copy.'}
                  </ThemedText>
                </View>
                <Switch
                  value={!!binder.allowCopies}
                  onValueChange={(on) => store.updateBinder(binder.id, { allowCopies: on })}
                  trackColor={{ true: Palette.accent, false: theme.backgroundSelected }}
                  testID="share-allow-copies"
                />
              </View>
            ) : null}

            {/* Per-page visibility, a public binder can still keep individual pages private. Only
                meaningful once the binder itself is public, so it lives here rather than the editor. */}
            {isPublic && binder.pages.length > 0 ? (
              <View style={styles.pagesBlock}>
                <ThemedText type="smallBold">Pages shown publicly</ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.pagesHint}>
                  Tap a page to hide it from public viewers. Hidden pages stay in your binder, only
                  you see them.
                </ThemedText>
                <View style={styles.pageChips}>
                  {binder.pages.map((p, i) => {
                    const pub = p.isPublic ?? true;
                    // MIC-029: a page the image check holds stays private whatever its switch says.
                    if (p.moderationHold) {
                      return (
                        <View
                          key={p.id}
                          accessibilityLabel={`Page ${i + 1}, held private: an image on it was flagged for review`}
                          style={[styles.pageChip, styles.pageChipHidden]}>
                          <Text style={[styles.pageChipText, styles.pageChipTextHidden]}>{`⚑ ${i + 1}`}</Text>
                        </View>
                      );
                    }
                    return (
                      <Pressable
                        key={p.id}
                        onPress={() => setPagePublic(p.id, !pub)}
                        accessibilityRole="switch"
                        accessibilityState={{ checked: pub }}
                        accessibilityLabel={`Page ${i + 1}, ${pub ? 'public' : 'hidden from public'}`}
                        style={[styles.pageChip, !pub && styles.pageChipHidden]}
                        hitSlop={4}>
                        <Text style={[styles.pageChipText, !pub && styles.pageChipTextHidden]}>
                          {pub ? `${i + 1}` : `⊘ ${i + 1}`}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {binder.pages.some((p) => p.moderationHold) ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    ⚑ An image on this page was flagged for review, so the page stays private until it is reviewed. You still see it.
                  </ThemedText>
                ) : null}
              </View>
            ) : null}

            {/* Which page(s) show in the link preview (og:image). Up to 2; blank = auto. Only public
                pages are offered — a hidden page can't be featured (and the OG endpoint skips it). */}
            {isPublic && binder.pages.filter((p) => p.isPublic ?? true).length > 1 ? (
              <View style={styles.pagesBlock}>
                <ThemedText type="smallBold">Featured in the link preview</ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.pagesHint}>
                  Pick up to 2 pages to show in the image when you share the link. Leave blank to
                  auto-pick your fullest pages.
                </ThemedText>
                <View style={styles.pageChips}>
                  {binder.pages.map((p, i) =>
                    (p.isPublic ?? true) ? (
                      <Pressable
                        key={p.id}
                        onPress={() => toggleFeatured(p.id)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: sharePageIds.includes(p.id) }}
                        accessibilityLabel={`Feature page ${i + 1} in the link preview`}
                        style={[styles.pageChip, !sharePageIds.includes(p.id) && styles.featOff]}
                        hitSlop={4}>
                        <Text
                          style={[
                            styles.pageChipText,
                            !sharePageIds.includes(p.id) && styles.featOffText,
                          ]}>
                          {i + 1}
                        </Text>
                      </Pressable>
                    ) : null,
                  )}
                </View>
                {sharePageIds.length > 0 ? (
                  <Pressable onPress={() => onSetSharePages([])} hitSlop={6}>
                    <ThemedText type="small" style={styles.autoReset}>
                      Reset to auto
                    </ThemedText>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {privateArt && privateArt.length > 0 ? (
              <View style={styles.gateBox}>
                <ThemedText type="smallBold">Some art isn’t saved to your account yet</ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.gateText}>
                  {privateArt.length} art {privateArt.length === 1 ? 'piece links' : 'pieces link'}{' '}
                  to {privateArt.length === 1 ? 'an image' : 'images'} we don’t host, so{' '}
                  {privateArt.length === 1 ? 'it stays' : 'they stay'} private and this binder
                  can’t be shared yet. Save {privateArt.length === 1 ? 'a copy' : 'copies'} to
                  your account and sharing unlocks, with the original credited.
                </ThemedText>
                <Pressable
                  onPress={rehost}
                  disabled={converting}
                  style={({ pressed }) => [styles.publicBtn, (converting || pressed) && styles.dim]}>
                  <ThemedText type="smallBold" style={styles.publicBtnText}>
                    {converting ? 'Saving copies…' : 'Save copies to your account'}
                  </ThemedText>
                </Pressable>
                {convertNote ? (
                  <ThemedText type="small" themeColor="textSecondary" style={styles.gateText}>
                    {convertNote}
                  </ThemedText>
                ) : null}
                <ScrollView style={styles.gateList} contentContainerStyle={styles.gateListInner}>
                  {privateArt.map((u) => (
                    <ThemedText key={u.slotId} type="small" themeColor="textSecondary">
                      {u.surface ? `• Cover — ${COVER_SURFACE_LABELS[u.surface]}` : `• Page ${u.page}, row ${u.row} col ${u.col}`}
                    </ThemedText>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {awaitingAccount ? (
              <View style={styles.gateBox} testID="share-account-gate">
                <ThemedText type="smallBold">Sign up to share</ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.gateText}>
                  Public binders carry their maker’s name, and you are building as a guest. Create
                  an account and this binder, and everything else you have made, comes with you.
                </ThemedText>
                <Pressable onPress={() => setAuthOpen(true)} style={({ pressed }) => [styles.publicBtn, pressed && styles.dim]}>
                  <ThemedText type="smallBold" style={styles.publicBtnText}>
                    Create an account
                  </ThemedText>
                </Pressable>
                <AuthSheet visible={authOpen} onClose={() => setAuthOpen(false)} />
              </View>
            ) : null}

            {awaitingAttest ? (
              <View style={styles.gateBox}>
                <ThemedText type="smallBold">Confirm you have the rights</ThemedText>
                <Pressable
                  onPress={() => setAttested((v) => !v)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: attested }}
                  style={styles.attestRow}
                  hitSlop={4}>
                  <View style={[styles.checkbox, attested && styles.checkboxOn]}>
                    {attested ? <Text style={styles.checkTick}>✓</Text> : null}
                  </View>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.attestText}>
                    I own, created, or have the rights to the art I put in binders I share, and I
                    agree to the Terms of Service. I understand I am responsible for what I share.
                    This applies to binders I share from now on.
                    {auth.profile && !auth.isGuest
                      ? ' New binders will start out public.'
                      : ''}
                  </ThemedText>
                </Pressable>
                <Pressable
                  onPress={confirmPublic}
                  disabled={!attested || busyLook(attestBusy)}
                  style={({ pressed }) => [styles.publicBtn, (!attested || busyLook(attestBusy) || pressed) && styles.dim]}>
                  <ThemedText type="smallBold" style={styles.publicBtnText}>
                    {busyLook(attestBusy) ? 'Making it public…' : 'Make public'}
                  </ThemedText>
                </Pressable>
              </View>
            ) : null}

            {/* Contest entry — entering requires a public binder, so it lives with sharing. */}
            {isPublic ? (
              <ContestEntrySection binder={binder} onEntryChange={(c) => setEntered(c != null)} />
            ) : null}

            {isPublic ? (
              <>
                <View style={styles.linkArea}>
                  <ScrollView
                    ref={linkScroll}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    onContentSizeChange={() => linkScroll.current?.scrollToEnd({ animated: false })}
                    style={[styles.linkBox, { borderColor: theme.backgroundSelected }]}
                    contentContainerStyle={styles.linkInner}>
                    <ThemedText
                      type="small"
                      numberOfLines={1}
                      style={[styles.linkText, linkStale && styles.dim]}>
                      {url}
                    </ThemedText>
                  </ScrollView>
                  <Pressable
                    onPress={() => shareAction.run(onShare)}
                    disabled={linkStale || shareAction.busy}
                    style={({ pressed }) => [styles.copyBtn, (linkStale || shareAction.busy || pressed) && styles.dim]}
                    hitSlop={6}>
                    <ThemedText type="smallBold" style={styles.copyText}>
                      {linkStale
                        ? 'Updating…'
                        : shareAction.busy
                          ? Platform.OS === 'web'
                            ? 'Copying…'
                            : 'Sharing…'
                          : copied
                          ? 'Copied ✓'
                          : Platform.OS === 'web'
                            ? 'Copy link'
                            : 'Share'}
                    </ThemedText>
                  </Pressable>
                </View>
                {/* Says whether a link posted RIGHT NOW would carry a picture. Deliberately not a
                    blocker: the link works the moment it exists, and the only cost of posting
                    early is a preview without its image. */}
                <View style={styles.previewRow}>
                  {warmth === 'warming' ? (
                    <ActivityIndicator size="small" color={Palette.accent} />
                  ) : (
                    <ThemedText
                      type="small"
                      style={[
                        styles.previewMark,
                        { color: warmth === 'ready' ? Palette.success : Palette.warning },
                      ]}>
                      {warmth === 'ready' ? '✓' : '!'}
                    </ThemedText>
                  )}
                  <ThemedText type="small" themeColor="textSecondary" style={styles.previewText}>
                    {warmth === 'warming'
                      ? 'Building the preview image… you can share the link now, but it may post without a picture until this finishes.'
                      : warmth === 'ready'
                        ? 'Preview image ready. Shared links will show the page.'
                        : 'The preview image isn’t ready. The link works, but it may post without a picture.'}
                  </ThemedText>
                </View>
                {/* THE SHARE PICTURE (owner, 2026-10-26: one place, not two). Its style, then the
                    quick look and the full-size download side by side, then one line about them.
                    The quick look used to sit at the foot of the sheet under the backdrop field,
                    a screen away from the download it previews. */}
                <View style={styles.hiresRow}>
                  <ThemedText type="smallBold">The share picture</ThemedText>
                  <View style={styles.styleRow} testID="share-image-style">
                    <Seg options={SHARE_IMAGE_STYLES} value={imageOpts.style} onChange={(style) => setImageOpts((o) => ({ ...o, style }))} />
                    <ThemedText type="small" themeColor="textSecondary" style={styles.previewText}>
                      {SHARE_IMAGE_STYLES.find((s) => s.id === imageOpts.style)?.blurb}
                    </ThemedText>
                  </View>
                  <View style={styles.styleRow} testID="share-image-cards">
                    <Seg options={SHARE_ART_VIEWS} value={imageOpts.artView} onChange={(artView) => setImageOpts((o) => ({ ...o, artView }))} />
                    <ThemedText type="small" themeColor="textSecondary" style={styles.previewText}>
                      {SHARE_ART_VIEWS.find((v) => v.id === imageOpts.artView)?.blurb}
                    </ThemedText>
                  </View>
                  <View style={styles.pictureBtns}>
                    {onPicture ? (
                      <Pressable onPress={onPicture} accessibilityRole="button" testID="share-page-picture" style={({ pressed }) => [styles.hiresBtn, { borderColor: theme.backgroundSelected }, pressed && styles.dim]}>
                        <ThemedText type="smallBold" style={styles.hiresText}>{pictureLabel}</ThemedText>
                      </Pressable>
                    ) : null}
                    <QuickPreviewButton binder={binder} options={imageOpts} label="Quick look" />
                    <Pressable
                      onPress={() => void downloadHires()}
                      disabled={hires === 'busy'}
                      accessibilityRole="button"
                      style={({ pressed }) => [styles.hiresBtn, { borderColor: theme.backgroundSelected }, (pressed || hires === 'busy') && styles.dim]}>
                      {hires === 'busy' ? <ActivityIndicator size="small" color={Palette.accent} /> : null}
                      <ThemedText type="smallBold" style={styles.hiresText}>
                        {hires === 'busy' ? 'Rendering, about half a minute…' : 'Download full-size image'}
                      </ThemedText>
                    </Pressable>
                  </View>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.previewText}>
                    {hires === 'failed'
                      ? 'That render did not finish. Try again in a moment.'
                      : 'The quick look draws in seconds. The download is the poster-size file, for posting the picture itself.'}
                  </ThemedText>
                </View>
                {/* A picture of the owner's choosing behind the share image. */}
                <ShareBackdropField binder={binder} />
              </>
            ) : (
              <>
                <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
                  Turn on public sharing to get a link you can send to anyone.
                </ThemedText>
                {/* A PRIVATE binder can still hand out a picture of the open page (owner, 2026-11-05):
                    it is drawn on this device and nothing is published. */}
                {onPicture ? (
                  <View style={styles.pictureBtns}>
                    <Pressable onPress={onPicture} accessibilityRole="button" testID="share-page-picture" style={({ pressed }) => [styles.hiresBtn, { borderColor: theme.backgroundSelected }, pressed && styles.dim]}>
                      <ThemedText type="smallBold" style={styles.hiresText}>{pictureLabel}</ThemedText>
                    </Pressable>
                  </View>
                ) : null}
              </>
            )}
    </DialogCard>
    {SHARE_MINIMAL ? (
      <>
        <InstagramFormatsSheet visible={igOpen} input={igOpen && pictureInput ? pictureInput() : null} link={url} onClose={() => setIgOpen(false)} onToast={onToast} />
        <QrSheet visible={qrOpen} link={url} title={binder.title} onClose={() => setQrOpen(false)} onToast={onToast} />
      </>
    ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  // MIC-017 piece 9: the three big share buttons.
  bigRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  bigBtn: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 14, borderRadius: 14, borderWidth: 1, borderColor: Palette.hairlineStrong, backgroundColor: Palette.panel },
  bigGlyph: { fontSize: 26, color: Palette.accent },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.three },
  toggleText: { flex: 1, gap: 2 },
  pagesBlock: { gap: Spacing.two },
  pagesHint: { lineHeight: 18 },
  pageChips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginTop: Spacing.one },
  pageChip: {
    minWidth: 34,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Radius.control,
    borderWidth: 1,
    borderColor: Palette.accent,
    backgroundColor: Palette.selectionSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageChipHidden: { borderColor: Palette.hairlineStrong, backgroundColor: Palette.panel },
  pageChipText: { fontSize: 13, fontWeight: Weight.semibold, color: Palette.accent },
  pageChipTextHidden: { color: Palette.muted2, textDecorationLine: 'line-through' },
  // Featured-page picker: selected reuses pageChip (accent); unselected is a plain grey chip (no
  // strikethrough — it's an unpicked option, not a hidden page).
  featOff: { borderColor: Palette.hairlineStrong, backgroundColor: Palette.panel },
  featOffText: { color: Palette.muted2 },
  autoReset: { color: Palette.accent, fontWeight: Weight.semibold, marginTop: Spacing.one },
  linkArea: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  // A horizontal scroller rather than a box that ellipsises: the interesting end of a share link is
  // the right-hand one, and it is kept in view (see linkScroll). The padding lives on the content
  // container, since a ScrollView's own padding would scroll away with the text.
  linkBox: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Radius.control,
  },
  linkInner: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    alignItems: 'center',
  },
  linkText: { color: Palette.accent },
  previewRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two, minHeight: 20 },
  previewMark: { width: 14, textAlign: 'center' },
  previewText: { flex: 1, lineHeight: 18 },
  copyBtn: {
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.control,
    backgroundColor: Palette.accent,
  },
  copyText: { color: Palette.accentText },
  hiresRow: { gap: Spacing.two, marginTop: Spacing.two },
  styleRow: { gap: Spacing.one, alignItems: 'flex-start' },
  pictureBtns: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two },
  hiresBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.control,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  hiresText: { color: Palette.accent },
  hint: { lineHeight: 20 },
  gateBox: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    backgroundColor: Palette.panel,
  },
  gateText: { lineHeight: 18 },
  gateList: { maxHeight: 96 },
  gateListInner: { gap: 2 },
  attestRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: Radius.xs,
    borderWidth: 1.5,
    borderColor: Palette.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  checkTick: { color: Palette.accentText, fontSize: 12, fontWeight: Weight.bold, lineHeight: 14 },
  attestText: { flex: 1, lineHeight: 18 },
  publicBtn: {
    backgroundColor: Palette.accent,
    borderRadius: Radius.pill,
    paddingVertical: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
    marginTop: Spacing.one,
  },
  publicBtnText: { color: Palette.accentText },
  dim: { opacity: 0.5 },
});

/** MIC-086: the remade sheet's own few styles (the parts bring the rest). */
const v2 = StyleSheet.create({
  hero: { flexDirection: 'row', gap: Spacing.three, alignItems: 'center', backgroundColor: Palette.panelAlt, borderRadius: Radius.lg, padding: Spacing.three },
  heroPage: { width: 78 },
  heroMeta: { flex: 1, minWidth: 0, gap: 2 },
  heroTitle: { fontSize: FontSize.md, fontWeight: Weight.semibold, color: Palette.ink },
  heroLine: { fontSize: FontSize.label, lineHeight: 18, color: Palette.muted },
  gate: { gap: Spacing.two, padding: Spacing.three, borderRadius: Radius.lg, borderWidth: 1, borderColor: Palette.hairlineStrong, backgroundColor: Palette.panelAlt },
  gateTitle: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink },
  hint: { fontSize: FontSize.label, lineHeight: 18, color: Palette.muted },
  warn: { color: Palette.danger },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, alignItems: 'center' },
});
