/**
 * The dialog a cap wall opens on its first hit of the day (see src/lib/capPromptPacing.ts for the
 * pacing, and CapGateOffer for what it offers).
 *
 * WHY A DIALOG AT ALL. A toast that fades in nine seconds was the entire response to the highest
 * intent moment the product has: the user asked for something and the plan refused. The offer they
 * needed was on a page they had to go and find. So the first refusal each day stops and says what
 * the wall is and what opens it; every refusal after that is the toast, which still carries its
 * button. Once a day, per wall.
 *
 * INVITED, so it does NOT take a turn from promptQueue. This opens because the user tapped
 * something and it is the answer to that tap, which is exactly the case the queue's own header
 * excludes. It cannot collide with the uninvited prompts in practice either: those are modal, so
 * there is no "+ New" to press behind them.
 */
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BinderGrid } from '@/components/binder/BinderGrid';
import type { DemoPage } from '@/data/binderTypes';

import { AuthSheet } from '@/components/auth/AuthSheet';
import { SignInPerk } from '@/components/auth/SignInPerk';
import { CapGateOffer } from '@/components/monetization/CapGateOffer';
import { ThemedText } from '@/components/themed-text';
import { useTrialStart } from '@/components/monetization/TrialCta';
import { DialogCard } from '@/components/ui/DialogCard';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { ErrorLine, FinePrint, Lede } from '@/components/ui/modal/parts/C';
import { Palette, Spacing } from '@/constants/theme';
import { TRIAL_CTA_LABEL } from '@/data/subscriptions';
import { TRIAL_DAYS_ADJ, TRIAL_DAYS_TEXT } from '@/data/trialLength';
import { useTrial } from '@/hooks/use-trial';
import { track, type CapSurface } from '@/lib/analytics';
import { flag } from '@/lib/flags';
import { useAuth } from '@/store/auth';

/** MIC-086 ('dev'): the cap wall on the one modal shell, its one offer as the footer's primary. */
const MODAL_SHELL = flag('modal-shell');

/**
 * The two ways a user can close a cap dialog on purpose. `navigate` (they left the screen with it
 * open) is not one of these: nobody chose it, and it is raised by useCapGate's unmount cleanup.
 */
export type CapDismissal = 'not_now' | 'close';

/** Everything a wall needs to describe and answer itself. */
export interface CapWall {
  /** The tier_caps limit_key, verbatim ('binders', 'pagesPerBinder', 'artUploads'). */
  limit: string;
  surface: CapSurface;
  /** Guests get the free account, never a plan pitch: the free tier is what lifts their cap. */
  isGuest: boolean;
  /** The wall in the user's terms. Same sentence the toast would have carried. */
  message: string;
  /** The same wall phrased as what the trial opens. Omit where a trial would unlock nothing. */
  trialMessage?: string;
  /**
   * `false` withholds the one-press trial on this wall even from an account that could have it,
   * and shows the plans note instead. The dialog otherwise decides on eligibility alone, which is
   * right for a wall someone hit while building and wrong for a search box: see themeGate.ts.
   */
  offersTrial?: false;
  /** Dialog heading. Short, and never a pitch. */
  title: string;
  /**
   * IN CONTEXT (MIC-017 piece 10, 'plans-context'): the binder's last page and the empty page it
   * wants next, shown above the offer so it sells what the person was doing, not a price table.
   */
  preview?: { page: DemoPage; nextNo: number };
}

function NextPagePreview({ page, nextNo, shell }: { page: DemoPage; nextNo: number; shell?: boolean }) {
  const empty: DemoPage = { ...page, id: 'next', slots: [] };
  return (
    <View style={styles.preview} testID="cap-preview">
      <View style={styles.previewPage}>
        <BinderGrid page={page} width={116} />
        <Text style={[styles.previewLabel, shell && styles.previewLabelShell]}>page {nextNo - 1}</Text>
      </View>
      <Text style={styles.arrow}>→</Text>
      <View style={styles.previewPage}>
        <BinderGrid page={empty} width={116} />
        <Text style={[styles.previewLabel, shell && styles.previewLabelShell]}>page {nextNo}</Text>
      </View>
    </View>
  );
}

/**
 * THREE WAYS OUT, and the stream has to keep them apart (see trackCapGateDismissed).
 *
 *   onDismiss('not_now') — the explicit decline at the foot of the dialog
 *   onDismiss('close')   — the X, which is a softer version of the same
 *   onResolve()          — they pressed the offer. The dialog closes so the trial, the plans page
 *                          or the auth sheet is actually visible, and NOTHING is recorded here:
 *                          this exit is a conversion, and the old single `onClose` counted it as
 *                          a back-out because it was the same function.
 */
/**
 * THE PLAN'S NAME, SET APART. Every wall title here names the tier that lifts it, and as plain
 * heading text the one word a reader is scanning for read like any other. Split rather than
 * marked up in the copy, so the wall definitions stay plain strings that a test can assert on.
 */
function WallTitle({ text }: { text: string }) {
  const parts = text.split(/(PRO|VIP)/);
  return (
    <ThemedText type="subtitle">
      {parts.map((part, i) =>
        part === 'PRO' || part === 'VIP' ? (
          <ThemedText key={`${part}-${i}`} type="subtitle" style={styles.plan}>
            {part}
          </ThemedText>
        ) : (
          part
        ),
      )}
    </ThemedText>
  );
}

export function CapGateDialog({
  wall,
  onDismiss,
  onResolve,
  guestAuth = false,
  onCloseGuestAuth,
  shell = MODAL_SHELL,
}: {
  wall: CapWall | null;
  onDismiss: (via: CapDismissal) => void;
  onResolve: () => void;
  /** useCapGate's guest answer: the account sheet, over the toast that said why. */
  guestAuth?: boolean;
  onCloseGuestAuth?: () => void;
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
}) {
  if (!wall) return <AuthSheet visible={guestAuth} onClose={onCloseGuestAuth ?? (() => {})} />;
  if (shell) return <CapGateShell wall={wall} onDismiss={onDismiss} onResolve={onResolve} />;
  return (
    <DialogCard visible title={<WallTitle text={wall.title} />} onClose={() => onDismiss('close')} maxWidth={420}>
      {wall.preview ? <NextPagePreview page={wall.preview.page} nextNo={wall.preview.nextNo} /> : null}
      {wall.isGuest ? (
        <SignInPerk surface="cap_gate" message={wall.message} />
      ) : (
        <CapGateOffer
          message={wall.message}
          trialMessage={wall.trialMessage}
          offersTrial={wall.offersTrial}
          surface={wall.surface}
          onBeforePress={onResolve}
        />
      )}
      <Pressable onPress={() => onDismiss('not_now')} hitSlop={6} style={styles.later}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.laterText}>
          Not now
        </ThemedText>
      </Pressable>
    </DialogCard>
  );
}

/**
 * MIC-086: the same wall on the one modal shell. The offer that SignInPerk, TrialCta or UpgradePerk
 * drew inline is the footer's primary here, with the same analytics and the same exits:
 *   guest      signin.perk_shown on mount, signin.perk_click + the account sheet on press
 *              (the dialog stays open under it, as SignInPerk's sheet did)
 *   trial      useTrialStart: pro.offer_shown once, then onResolve, trial.start_click, the RPC
 *   otherwise  UpgradePerk's label and wording rule, onResolve, then /plans
 * "Not now" is the secondary (onDismiss('not_now')); the × and the scrim are onDismiss('close').
 */
function CapGateShell({ wall, onDismiss, onResolve }: { wall: CapWall; onDismiss: (via: CapDismissal) => void; onResolve: () => void }) {
  const router = useRouter();
  const auth = useAuth();
  const trial = useTrial();
  const [authOpen, setAuthOpen] = useState(false);
  const offer = useTrialStart({ surface: wall.surface, onBeforeStart: onResolve, enabled: !wall.isGuest && wall.offersTrial !== false });

  // SignInPerk's impression: once per mount, guests only (it was only mounted for them).
  useEffect(() => {
    if (wall.isGuest) track('signin.perk_shown', { surface: 'cap_gate', guest: auth.isGuest });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one impression per mount
  }, []);

  // CapGateOffer's fallback rule: the trial's wording for anyone who can still have the free days.
  const checkoutTrial = wall.offersTrial !== false && !trial.loading && trial.state === 'eligible';
  const perkLabel = !trial.loading && trial.state === 'eligible' ? TRIAL_CTA_LABEL : 'Upgrade to PRO';

  const primary = wall.isGuest
    ? {
        label: auth.isGuest ? 'Create account' : 'Sign in',
        testID: 'cap-v2-auth',
        onPress: () => {
          track('signin.perk_click', { surface: 'cap_gate', guest: auth.isGuest });
          setAuthOpen(true);
        },
      }
    : offer.eligible
      ? { label: `Start free ${TRIAL_DAYS_ADJ} PRO trial`, busy: offer.starting, testID: 'cap-v2-trial', onPress: () => void offer.start() }
      : {
          label: perkLabel,
          testID: 'cap-v2-plans',
          onPress: () => {
            onResolve();
            router.push('/plans');
          },
        };
  const message = wall.isGuest ? wall.message : offer.eligible || checkoutTrial ? (wall.trialMessage ?? wall.message) : wall.message;

  return (
    <>
      <ModalShell
        title={wall.title}
        onClose={() => onDismiss('close')}
        width={420}
        testID="cap-v2"
        secondary={{ label: 'Not now', onPress: () => onDismiss('not_now'), testID: 'cap-v2-later' }}
        primary={primary}>
        {wall.preview ? <NextPagePreview page={wall.preview.page} nextNo={wall.preview.nextNo} shell /> : null}
        <Lede>{message}</Lede>
        {offer.eligible ? (
          <FinePrint>
            No credit card required. Full PRO for {TRIAL_DAYS_TEXT}, starting now, then back to Free on its own. Nothing
            to cancel, and you are never charged.
          </FinePrint>
        ) : null}
        {offer.eligible && offer.error ? <ErrorLine>{offer.error}</ErrorLine> : null}
      </ModalShell>
      <AuthSheet visible={authOpen} onClose={() => setAuthOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  later: { alignSelf: 'center', marginTop: Spacing.three },
  preview: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, marginBottom: Spacing.three },
  previewPage: { alignItems: 'center', gap: 4 },
  previewLabel: { fontSize: MODAL_SHELL ? 13 : 12, color: Palette.muted },
  // Round 6: 13 on the shell however it was reached (the lab passes `shell` without the flag).
  previewLabelShell: { fontSize: 13 },
  arrow: { fontSize: 22, color: Palette.muted },
  plan: { color: Palette.accent, fontWeight: '800', letterSpacing: 0.5 },
  laterText: { color: Palette.muted },
});
