/**
 * The one-time, account-level rights attestation, offered where sharing starts mattering.
 *
 * WHY ACCOUNT-LEVEL. Binders default public for attested, signed-in accounts (guests never).
 * The old per-binder checkbox asked the same legal question on every share and recorded the
 * answer nowhere; this asks once, early, and persists the acceptance on the profile
 * (rights_attested_at, migration 20260826120000), which is also what makes it usable as
 * evidence that the user affirmed rights before anything of theirs went public.
 *
 * CADENCE, so it never becomes a nag: shown when the user opens an editable binder with no
 * attestation on file, at most once every 7 days, with the last showing persisted on the
 * profile (rights_prompt_at) so a second device does not re-ask what the first just asked.
 * The first binder a new account creates therefore triggers the first showing. Declining is
 * a real answer: binders stay private-by-default and Settings carries the same acceptance
 * for whenever they change their mind.
 *
 * ACCEPTING also makes the binder IN HAND public (when nothing in it is private art), because
 * the prompt rides on a binder the user is looking at, and "sharing is on, but the binder you
 * accepted it over stays hidden" reads as the switch not working. Existing OTHER binders are
 * untouched: acceptance changes the default going forward, never the past.
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { DialogCard } from '@/components/ui/DialogCard';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { CheckRows, FinePrint, Lede } from '@/components/ui/modal/parts/C';
import { Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { privateArtInBinder } from '@/data/artAttributionCheck';
import type { DemoBinder } from '@/data/binderTypes';
import { promptById, type PromptSurface } from '@/data/prompts';
import { trackPromptAnswered, trackPromptShown } from '@/lib/analytics';
import { flag } from '@/lib/flags';
import { endTurn, onTurnFree, takeTurn } from '@/lib/promptQueue';
import { useAuth } from '@/store/auth';
import { useBinders } from '@/store/binders';

/** MIC-086 ('dev'): the attestation on the one modal shell ("Not now" and "Turn on sharing" in the footer). */
const MODAL_SHELL = flag('modal-shell');

const ID = 'rights-attestation';

/**
 * `binder` is OPTIONAL, because this now also opens on My binders, where there is no binder in
 * hand. With one, accepting publishes it too; without one, accepting simply turns sharing on for
 * everything made afterwards.
 */
export function RightsPrompt({ binder, surface, shell = MODAL_SHELL, hold = false }: { binder?: DemoBinder; surface: PromptSurface; /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */ shell?: boolean; /** MIC-126: not yet (the starter guide or its fill sheet is up). Holds a showing that has not started; never closes one that has. */ hold?: boolean }) {
  const auth = useAuth();
  const store = useBinders();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // Re-check when another prompt hands the turn back. Losing the turn is no longer losing the
  // visit, but a component that lost it has no reason to re-render on its own.
  const [, recheck] = useState(0);
  useEffect(() => onTurnFree(() => recheck((n) => n + 1)), []);
  // One showing per mount, whatever the profile row does afterwards: writing rights_prompt_at
  // re-renders the profile, and without this the effect would immediately re-evaluate a state
  // it just changed.
  const shownRef = useRef(false);

  /* eslint-disable react-hooks/set-state-in-effect -- open-once-on-conditions, same as u/[id] */
  useEffect(() => {
    if (shownRef.current || open) return;
    if (hold) return;
    if (!auth.ready || !auth.isSignedIn) return; // guests are never asked
    if (binder?.isDemo || binder?.isExample) return;
    const def = promptById(ID);
    if (!def.surfaces.includes(surface)) return;
    if (!def.due({ profile: auth.profile, isGuest: !!auth.isGuest })) return;
    // One uninvited dialog ON SCREEN at a time: iOS presents a single modal per view controller,
    // and two legal-ish dialogs at once is an obstacle course. Losing here no longer costs the
    // visit — nothing is recorded, and onTurnFree brings us back when the other one closes.
    if (!takeTurn(ID)) return;
    shownRef.current = true;
    setOpen(true);
    // Record the showing whether or not they accept, so every surface honours the 7-day gap.
    void auth.updateProfile({ rights_prompt_at: new Date().toISOString() });
    trackPromptShown(ID, surface);
  }, [auth, binder?.isDemo, binder?.isExample, surface, open, hold]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Whether an answer has already been reported, so the unmount below cannot file a second one.
  // The profile stamp cannot serve here: it is written on SHOWING, not on answering.
  const answeredRef = useRef(false);
  const answer = (response: 'accepted' | 'dismissed') => {
    if (answeredRef.current) return;
    answeredRef.current = true;
    trackPromptAnswered(ID, surface, response);
  };

  // Hand the turn back on unmount too: navigating away mid-dialog would otherwise strand it and
  // silence the avatar offer for the rest of the session. A dialog still open at that moment was
  // abandoned — they left rather than answered, and the two must not be counted together.
  const surfaceRef = useRef(surface);
  useEffect(() => {
    surfaceRef.current = surface;
  }, [surface]);
  useEffect(
    () => () => {
      endTurn(ID);
      if (shownRef.current && !answeredRef.current) {
        answeredRef.current = true;
        trackPromptAnswered(ID, surfaceRef.current, 'abandoned');
      }
    },
    [],
  );

  const close = () => {
    // "Not now" and the X are the same answer here: both leave the attestation outstanding and
    // both come back after the seven-day gap. Only leaving the screen is a different thing.
    answer('dismissed');
    endTurn(ID);
    setOpen(false);
  };

  if (!open) return null;

  // The view only calls this with the box ticked.
  const accept = () => {
    if (busy) return;
    setBusy(true);
    void auth
      .updateProfile({ rights_attested_at: new Date().toISOString() })
      .then((r) => {
        if (r.error) return;
        // The binder they accepted over goes public too, unless something in it is still private
        // art (a hotlink we do not host yet; Share offers to convert those). New binders default
        // public from here on.
        // Only when a binder is in hand (the editor). From My binders there is nothing to flip,
        // and acceptance simply governs what gets made next.
        if (binder && !binder.isPublic && privateArtInBinder(binder).length === 0) {
          store.updateBinder(binder.id, { isPublic: true });
        }
        answer('accepted'); // before close(), which would otherwise file this as a dismissal
        close();
      })
      .finally(() => setBusy(false));
  };

  const includesThis = !!binder && !binder.isPublic && privateArtInBinder(binder).length === 0;
  return <RightsPromptView shell={shell} includesThis={includesThis} busy={busy} onAccept={accept} onClose={close} />;
}

/**
 * The dialog alone, no profile reads or writes: RightsPrompt above decides when it opens and what
 * accepting writes; the lab (modalLabC 'c-rights') draws it for a phone shot. The tick is its own.
 */
export function RightsPromptView({
  shell,
  includesThis,
  busy,
  onAccept,
  onClose,
}: {
  shell: boolean;
  /** Accepting also publishes the binder in hand. */
  includesThis: boolean;
  busy: boolean;
  onAccept: () => void;
  onClose: () => void;
}) {
  const [checked, setChecked] = useState(false);
  const accept = () => {
    if (checked && !busy) onAccept();
  };
  const close = onClose;

  if (shell) {
    return (
      <ModalShell
        title="Share your binders"
        onClose={close}
        width={420}
        testID="rights-v2"
        secondary={{ label: 'Not now', onPress: close, testID: 'rights-v2-later' }}
        primary={{ label: busy ? 'Turning on…' : 'Turn on sharing', onPress: accept, disabled: !checked, busy, testID: 'rights-v2-go' }}>
        <Lede>
          Turn sharing on and new binders start out public
          {includesThis ? ', this one included' : ''}. You can make any binder private from Share.
        </Lede>
        <CheckRows
          testID="rights-v2-attest"
          onToggle={() => setChecked((v) => !v)}
          rows={[
            {
              key: 'attest',
              checked,
              multiline: true,
              label:
                'I own, created, or have the rights to the art I put in binders I share, and I agree to the Terms of Service. I understand I am responsible for what I share.',
            },
          ]}
        />
        <FinePrint>Not now keeps binders private; you can turn this on in Account settings.</FinePrint>
      </ModalShell>
    );
  }

  return (
    <DialogCard visible title="Share your binders" onClose={close} maxWidth={420}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.body}>
        michi-maker is better when binders are shared: they can be discovered, liked, and entered
        in contests. Turn sharing on and new binders start out public
        {includesThis ? ', this one included' : ''}.
        You can make any binder private from Share, any time.
      </ThemedText>
      <Pressable
        onPress={() => setChecked((v) => !v)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        style={styles.attestRow}
        hitSlop={4}>
        <View style={[styles.checkbox, checked && styles.checkboxOn]}>
          {checked ? <Text style={styles.checkTick}>✓</Text> : null}
        </View>
        <ThemedText type="small" themeColor="textSecondary" style={styles.attestText}>
          I own, created, or have the rights to the art I put in binders I share, and I agree to
          the Terms of Service. I understand I am responsible for what I share.
        </ThemedText>
      </Pressable>
      <Pressable
        onPress={accept}
        disabled={!checked || busy}
        style={({ pressed }) => [styles.acceptBtn, (!checked || busy || pressed) && styles.dim]}>
        <ThemedText type="smallBold" style={styles.acceptText}>
          {busy ? 'Turning on…' : 'Turn on sharing'}
        </ThemedText>
      </Pressable>
      <Pressable onPress={close} hitSlop={6} style={styles.later}>
        <ThemedText type="small" themeColor="textSecondary">
          Not now. Binders stay private; you can turn this on in Account settings.
        </ThemedText>
      </Pressable>
    </DialogCard>
  );
}

const styles = StyleSheet.create({
  body: { lineHeight: 20 },
  attestRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    marginTop: Spacing.three,
  },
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
  acceptBtn: {
    backgroundColor: Palette.accent,
    borderRadius: Radius.pill,
    paddingVertical: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
    marginTop: Spacing.three,
  },
  acceptText: { color: Palette.accentText },
  dim: { opacity: 0.5 },
  later: { alignSelf: 'center', marginTop: Spacing.two },
});
