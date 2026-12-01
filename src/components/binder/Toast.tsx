/**
 * A lightweight auto-dismissing toast for the binder editor: brief confirmation of an action,
 * with an optional inline action (e.g. "Undo"). Re-arms its dismiss timer whenever the message
 * changes (keyed by the caller). Positioned by the parent.
 *
 * TWO TONES. The default is the quiet pill: an action succeeded, here is a word about it. The
 * `limit` tone is for a cap the user just hit, which is a different kind of message — it is the
 * only thing standing between them and the thing they were trying to do, and it carries a route
 * out. That one renders as a card rather than a pill, states the limit on its own line, offers a
 * real button instead of a bare word, and lives long enough to read and press (a 3.5s pill is not
 * long enough to notice, parse and hit a target). It also gets an explicit dismiss, because
 * anything that lingers needs a way to go away.
 *
 * The button's destination differs by tier and comes from `limitCta`: paid-capable accounts get
 * the plans page, guests get the auth sheet. The sheet is owned HERE rather than by each caller,
 * and deliberately outlives the toast — the toast is dismissed the moment the button is pressed,
 * so a sheet mounted inside the `spec` branch would unmount with it and never open.
 */

import { useEffect, useState, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Image } from 'expo-image';
import { Toast as KitToast } from 'tcgscan-ui';

import { AuthSheet } from '@/components/auth/AuthSheet';
import { TopLayer } from '@/components/binder/TopLayer';
import { ThemedText } from '@/components/themed-text';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import type { LimitCta } from '@/data/limitMessages';
import { flag } from '@/lib/flags';
import { UndoToast } from '@/components/ui/modal/ModalParts';
import { ActionToast } from '@/components/ui/modal/parts/C';

/** MIC-045 M6: every toast in the binder screens on the kit toast (one shell, four tones). */
const KIT_TOASTS = flag('ui-overlays');
/** MIC-086 ('dev'): an Undo toast is the shell's UndoToast, its Undo a full 44 pt. */
const MODAL_SHELL = flag('modal-shell');

export interface ToastSpec {
  /** Bumped on every show so repeated identical messages still re-trigger. */
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** 'limit' = the prominent card described above. Anything else is the quiet pill. */
  tone?: 'default' | 'limit';
  cta?: LimitCta;
  /**
   * A word INSIDE the message that goes somewhere — the binder a card just landed in. The thing
   * the message names is the thing you want to reach, so it is the thing you press; a separate
   * "Open" button makes you read the name and then aim somewhere else for it.
   *
   * `text` must appear in `message` verbatim; if it does not, the message renders plainly and
   * nothing is lost.
   */
  link?: { text: string; onPress: () => void };
  /**
   * The kit toast's mark (MIC-045, `ui-overlays`): what kind of news this is. Without one the
   * message reads as information, or as an error when it says something failed.
   */
  kind?: 'info' | 'success' | 'error';
  /** A small picture before the message: the card that was just added (MIC-045 M5). */
  thumbUri?: string;
}

/** Messages that report a failure get the error mark without each caller saying so. */
const FAILED = /(could ?n[’']?t|can[’']?t|cannot|could not|failed|does not fit|doesn[’']?t fit|won[’']?t fit|no room)/i;

export function toastKind(spec: Pick<ToastSpec, 'kind' | 'message' | 'tone'>): 'info' | 'success' | 'limit' | 'error' {
  if (spec.tone === 'limit') return 'limit';
  if (spec.kind) return spec.kind;
  return FAILED.test(spec.message) ? 'error' : 'info';
}

// 3.5s was not long enough to notice a confirmation, read the binder's name in it, and decide
// whether to follow it — and now that the name is a target, the toast has to outlive the reading.
const DISMISS_MS = { default: 5000, limit: 9000 } as const;
const PLANS: Href = '/plans';

export function Toast({ spec, onDismiss, bottomInset = 0 }: { spec: ToastSpec | null; onDismiss: () => void; /** Chrome pinned under the toast (the phone tool bar). */ bottomInset?: number }) {
  const dismissRef = useRef(onDismiss);
  useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);
  const router = useRouter();
  const [authOpen, setAuthOpen] = useState(false);
  const id = spec?.id;
  const tone = spec?.tone ?? 'default';

  useEffect(() => {
    if (id == null) return;
    const handle = setTimeout(() => dismissRef.current(), DISMISS_MS[tone]);
    return () => clearTimeout(handle);
    // The id and the tone re-arm it; the callback does not. `onDismiss` is a fresh function on
    // every render of the host, and a timer that restarted with each of them never fired on a
    // screen that re-renders (QA, 2026-11-05: the limit card outlived the whole walkthrough).
    }, [id, tone]);

  const runCta = (cta: LimitCta) => {
    onDismiss();
    if (cta.kind === 'plans') router.push(PLANS);
    else setAuthOpen(true);
  };

  if (KIT_TOASTS) {
    const kind = spec ? toastKind(spec) : 'info';
    const actions: { label: string; onPress: () => void }[] = [];
    if (spec?.link) {
      const link = spec.link;
      actions.push({ label: 'Open', onPress: () => { link.onPress(); onDismiss(); } });
    }
    if (spec?.actionLabel && spec.onAction) {
      const run = spec.onAction;
      actions.push({ label: spec.actionLabel, onPress: () => { run(); onDismiss(); } });
    }
    if (spec?.cta) {
      const cta = spec.cta;
      actions.push({ label: cta.label, onPress: () => runCta(cta) });
    }
    return (
      <>
        {spec ? (
          <TopLayer>
            <View pointerEvents="box-none" style={[styles.wrap, bottomInset ? { bottom: 28 + bottomInset } : null]}>
              <View style={styles.kitSlot}>
                {MODAL_SHELL && spec.actionLabel === 'Undo' && spec.onAction && !spec.cta && !spec.link ? (
                  <UndoToast key={spec.id} message={spec.message} onUndo={spec.onAction} onClose={onDismiss} duration={DISMISS_MS[tone]} />
                ) : MODAL_SHELL ? (
                  // MIC-086 round 4: a toast stays a toast, but every action in it is a 44 pt tap.
                  // Same actions, same order and the same dismiss clock (the effect above).
                  <ActionToast
                    key={spec.id}
                    message={spec.message}
                    kind={kind}
                    actions={actions.slice(-2)}
                    thumb={spec.thumbUri ? <Image source={{ uri: spec.thumbUri }} style={styles.kitThumb} contentFit="cover" /> : undefined}
                    onClose={onDismiss}
                  />
                ) : (
                <KitToast
                  key={spec.id}
                  message={spec.message}
                  tone={kind}
                  lines={3}
                  actions={actions.slice(-2)}
                  thumb={spec.thumbUri ? <Image source={{ uri: spec.thumbUri }} style={styles.kitThumb} contentFit="cover" /> : undefined}
                  onClose={onDismiss}
                  duration={DISMISS_MS[tone]}
                />
                )}
              </View>
            </View>
          </TopLayer>
        ) : null}
        {authOpen ? <AuthSheet visible onClose={() => setAuthOpen(false)} /> : null}
      </>
    );
  }

  return (
    <>
      {/* ON A LAYER ABOVE EVERY MODAL. A cap message explains why the thing you just tried did
          not happen, so it must not be the thing that gets covered — and it was: the multi-select
          sheet, the confirm dialog and the docked picker are all modals, which react-native-web
          portals out of the app entirely, over anything still inside it (see TopLayer). The
          AuthSheet below stays put; it is a modal itself and belongs on the app's own layer. */}
      {spec && tone === 'limit' ? (
        <TopLayer>
          <View pointerEvents="box-none" style={[styles.wrap, bottomInset ? { bottom: 28 + bottomInset } : null]}>
            <View style={styles.card}>
              {/* The dismiss sits OUTSIDE the flow rather than beside the message: in a row it
                  stole width from one side only, so a centred message was centred against the
                  text's box and visibly off-centre in the card. */}
              <Pressable
                onPress={onDismiss}
                hitSlop={10}
                accessibilityLabel="Dismiss"
                style={styles.close}>
                <ThemedText type="small" style={styles.closeGlyph}>
                  ✕
                </ThemedText>
              </Pressable>
              <ThemedText type="default" style={styles.cardMessage} numberOfLines={3}>
                {spec.message}
              </ThemedText>
              {spec.cta ? (
                <Pressable
                  onPress={() => runCta(spec.cta!)}
                  style={({ pressed }) => [styles.ctaBtn, pressed && styles.dim]}>
                  <ThemedText type="smallBold" style={styles.ctaText}>
                    {spec.cta.label}
                  </ThemedText>
                </Pressable>
              ) : null}
            </View>
          </View>
        </TopLayer>
      ) : null}

      {spec && tone !== 'limit' ? (
        <TopLayer>
          <View pointerEvents="box-none" style={[styles.wrap, bottomInset ? { bottom: 28 + bottomInset } : null]}>
            <View style={styles.toast}>
              {/* Three lines, not two: the catalogue-art notes ride the END of already-long
                  messages (binder titles are uncapped), and a two-line clamp ate exactly the new
                  information on narrow screens. */}
              <ThemedText type="small" style={styles.message} numberOfLines={3}>
                {/* Split around the linked word so the rest of the sentence stays plain text — one
                    Text, so it wraps as a sentence rather than as three boxes in a row. */}
                {(() => {
                  const link = spec.link;
                  const at = link ? spec.message.indexOf(link.text) : -1;
                  if (!link || at < 0) return spec.message;
                  return (
                    <>
                      {spec.message.slice(0, at)}
                      <ThemedText
                        type="smallBold"
                        style={styles.link}
                        accessibilityRole="link"
                        onPress={() => {
                          link.onPress();
                          onDismiss();
                        }}>
                        {link.text}
                      </ThemedText>
                      {spec.message.slice(at + link.text.length)}
                    </>
                  );
                })()}
              </ThemedText>
              {spec.actionLabel && spec.onAction ? (
                <Pressable
                  onPress={() => {
                    spec.onAction?.();
                    onDismiss();
                  }}
                  hitSlop={8}>
                  <ThemedText type="smallBold" style={styles.action}>
                    {spec.actionLabel}
                  </ThemedText>
                </Pressable>
              ) : null}
            </View>
          </View>
        </TopLayer>
      ) : null}

      {/* Mounted only while open: the toast that launched it is already gone by then, and an
          always-mounted Modal in every screen that renders a Toast earns nothing. */}
      {authOpen ? <AuthSheet visible onClose={() => setAuthOpen(false)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  kitSlot: { width: '92%', maxWidth: 520 },
  kitThumb: { width: 26, height: 36, borderRadius: 3 },
  link: { color: Palette.accent, textDecorationLine: 'underline' },
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 28,
    alignItems: 'center',
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    maxWidth: 420,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: Radius.pill,
    backgroundColor: Palette.toast,
    shadowColor: Palette.black,
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  message: { color: Palette.white, flexShrink: 1, textAlign: 'center' },
  /**
   * WHITE, NOT A TINT. `accentSoft` is a chip background, and it flips with the scheme: pale
   * #E7EEFD in light, near-black #17233C in dark. The pill it sat on is `Palette.toast`, fixed dark
   * chrome in both schemes. So in dark mode Undo was #17233C on #222228, 1.005:1, invisible, on the
   * one control that takes back a delete (the dark-mode audit, 2026-09-12). Dark Vault pins dark, so
   * its users never saw it at all. White does not flip: 15.8:1 on this pill in every variant, the
   * same ink the message beside it already uses. It still reads as the action by being bold and set
   * apart by the pill's gap, rather than by a colour that only worked on half the schemes.
   */
  action: { color: Palette.white },

  // --- the `limit` tone ---------------------------------------------------------------------
  card: {
    gap: Spacing.two,
    width: '92%',
    maxWidth: 460,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.accent,
    backgroundColor: Palette.toast,
    shadowColor: Palette.black,
    shadowOpacity: 0.34,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  cardMessage: {
    color: Palette.white,
    lineHeight: 21,
    fontWeight: Weight.semibold,
    textAlign: 'center',
    // Clear of the pinned dismiss, on BOTH sides, so the centre line stays the card's centre.
    paddingHorizontal: Spacing.four,
  },
  close: { position: 'absolute', top: Spacing.two, right: Spacing.three, zIndex: 1 },
  closeGlyph: { color: Palette.white, opacity: 0.7 },
  ctaBtn: {
    alignSelf: 'center',
    backgroundColor: Palette.accent,
    borderRadius: Radius.pill,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: { color: Palette.accentText, fontSize: FontSize.md, fontWeight: Weight.semibold },
  dim: { opacity: 0.6 },
});
