/**
 * "Start free 3-day PRO trial" — shown wherever a Free user hits the PRO wall, when they're
 * eligible (never trialed, never paid) and trials are open (TRIALS_OPEN, its own switch since
 * 2026-09-20; the length is data/trialLength). No card; the grant lands immediately via the start_pro_trial RPC.
 *
 * Renders nothing when the user isn't trial-eligible — callers pair it with their existing
 * UpgradePerk, which covers the used/ineligible cases.
 */
import { useEffect, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { track, trackTrialStartClick, trackTrialStartFailed } from '@/lib/analytics';
import { TRIALS_OPEN } from '@/data/subscriptions';
import { TRIAL_DAYS_ADJ, TRIAL_DAYS_TEXT } from '@/data/trialLength';
import { useTier } from '@/hooks/use-tier';
import { useTrial, type UseTrial } from '@/hooks/use-trial';

/**
 * Exactly the condition TrialCta draws under, as a pure predicate.
 *
 * Exported because a caller that needs a FALLBACK when there is no offer (a cap gate, which must
 * still say something to the used/ineligible/subscribed) cannot otherwise tell whether this
 * component rendered — it returns null on its own. Re-deriving the rule at the call site is how
 * the two quietly disagree, so there is one copy and both read it.
 */
export const trialOfferVisible = (trial: Pick<UseTrial, 'loading' | 'state'>): boolean =>
  TRIALS_OPEN && !trial.loading && trial.state === 'eligible';

export function TrialCta({
  /** One line above the button, e.g. "Want more binders? Try PRO free." */
  message,
  /** Runs before the trial starts (e.g. close a covering modal so the result is visible). */
  onBeforeStart,
  /** Where this offer is shown, for impression attribution ('plans' | 'print_gate' | ...). Required
   *  so pro.offer_shown / trial.start can be attributed to the surface that produced them. */
  surface,
  /** Called once when the offer is actually shown (pro.offer_shown fired), so a dismissible surface
   *  can pair a decline to a real impression. */
  onImpression,
}: {
  message?: string;
  onBeforeStart?: () => void;
  surface: string;
  onImpression?: () => void;
}) {
  const { eligible, start, starting, error } = useTrialStart({ surface, onBeforeStart, onImpression });

  if (!eligible) return null;

  return (
    <View style={styles.wrap}>
      {message ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.msg}>
          {message}
        </ThemedText>
      ) : null}
      <Pressable
        onPress={start}
        disabled={starting}
        style={({ pressed }) => [styles.btn, (pressed || starting) && styles.dim]}>
        {starting ? (
          <ActivityIndicator color={Palette.accentText} />
        ) : (
          <Text style={styles.btnText}>{`Start free ${TRIAL_DAYS_ADJ} PRO trial`}</Text>
        )}
      </Pressable>
      {/* "No card" was too terse to do its job. The trial creates a `tier_pro` entitlement with an
          expires_at and no Stripe subscription, so there is genuinely nothing to charge and
          nothing to cancel — but a reader who has been burned by other trials assumes otherwise
          and does not start one. Say all three parts plainly. */}
      <ThemedText type="small" themeColor="textSecondary" style={styles.fine}>
        No credit card required. Full PRO for {TRIAL_DAYS_TEXT}, starting now, then back to Free on its own.
        Nothing to cancel, and you are never charged.
      </ThemedText>
      {error ? (
        <ThemedText type="small" style={styles.error}>
          {error}
        </ThemedText>
      ) : null}
    </View>
  );
}

/**
 * TrialCta's whole behaviour without its drawing: the eligibility, the one pro.offer_shown, and the
 * press (trial.start_click, the start_pro_trial RPC with the surface, the tier refresh, and the
 * fixed-reason failure). MIC-086: the one modal shell puts the trial button in its footer, so it
 * needs the press without the inline button. TrialCta itself calls this, so there is one copy.
 * `enabled: false` withholds the impression where the caller would not have mounted TrialCta.
 */
export function useTrialStart({
  surface,
  onBeforeStart,
  onImpression,
  enabled = true,
}: {
  surface: string;
  onBeforeStart?: () => void;
  onImpression?: () => void;
  enabled?: boolean;
}) {
  const trial = useTrial();
  const { refresh: refreshTier } = useTier();
  const shown = useRef(false);

  // Only the eligible-and-open case renders. Everything else (used, ineligible, checkout closed,
  // loading) defers to the caller's UpgradePerk.
  const eligible = trialOfferVisible(trial);

  // Impression: fire pro.offer_shown exactly once, only when the button actually renders — never on
  // the return-null path below, which is the ABSENCE of an offer (recording it would inflate
  // awareness). Ref-guarded so a re-render or tab switch back doesn't re-emit.
  useEffect(() => {
    if (!enabled || !eligible || shown.current) return;
    shown.current = true;
    track('pro.offer_shown', { surface });
    onImpression?.();
  }, [enabled, eligible, surface, onImpression]);

  const start = async () => {
    onBeforeStart?.();
    // The PRESS, before the RPC. `trial.start` is emitted server-side and is the only trustworthy
    // record that a trial happened — but that means a press which never becomes one leaves nothing
    // behind, and "they never pressed" and "they pressed and it did not come back" were the same
    // silence. See trackTrialStartClick.
    trackTrialStartClick(surface);
    try {
      // surface is forwarded so start_pro_trial emits `trial.start` server-side, in the same
      // transaction as the grant — un-droppable, unlike the old client track() that this replaces
      // (see ../ANALYTICS-TRIAL-START-DROPPED.md).
      await trial.start(surface);
      // Reflect PRO immediately. refreshTier() now invalidates EVERY useTier instance (see
      // use-tier), so the plans screen / print sheet re-poll too — not just this CTA, which is
      // about to unmount itself (it returns null once the user is no longer `eligible`).
      refreshTier();
    } catch (e) {
      // trial.error is set and shown below. Record the failure too — a fixed reason, NEVER the
      // caught message (which can carry URLs/emails), and with the surface, so a refusal can be
      // traced back to the wall that produced it.
      //
      // A message at all means the RPC answered and said no: startProTrial rethrows the server's
      // own message, and postgrest-js only reaches here with an `error` payload. That is a real
      // disagreement between what the client believed and what the server enforces — the failure
      // class ANALYTICS-TRIAL-START-DROPPED.md was written about — and it must not be pooled with
      // the network dropping the request.
      trackTrialStartFailed(surface, (e as Error)?.message ? 'refused' : 'rpc_error');
    }
  };

  return { eligible: enabled && eligible, start, starting: trial.starting, error: trial.error };
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.one, maxWidth: 460 },
  msg: { lineHeight: 18 },
  btn: {
    backgroundColor: Palette.accent,
    borderRadius: Radius.pill,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
  },
  btnText: { color: Palette.accentText, fontSize: FontSize.md, fontWeight: Weight.semibold },
  fine: { fontSize: FontSize.sm, textAlign: 'center' },
  error: { color: Palette.danger, lineHeight: 18 },
  dim: { opacity: 0.6 },
});
