/**
 * The app-wide PRO status strip: nudges an ending trial, warns before over-cap binders are
 * archived after a downgrade, surfaces the "locked" count, and quietly restores archived binders
 * once the user is paid again. Renders null whenever there's nothing to say (the common case), so
 * it's safe to mount above every screen. See docs/PRO-TRIALS.md.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { KeepBindersModal } from '@/components/monetization/KeepBindersModal';
import { ThemedText } from '@/components/themed-text';
import { FontSize, Palette, Radius, Spacing } from '@/constants/theme';
import { fetchArchivedBinderCount } from '@/data/binderRepo';
import { restoreArchivedBinders } from '@/data/trial';
import { useTrial } from '@/hooks/use-trial';
import { useAuth } from '@/store/auth';
import { useBinders } from '@/store/binders';

const DAY_MS = 24 * 60 * 60 * 1000;
const daysUntil = (iso: string | null) =>
  iso ? Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / DAY_MS)) : 0;

export function ProStatusBanner() {
  const router = useRouter();
  const { user, isSignedIn } = useAuth();
  const { binderCount, limits, tier, userBinders } = useBinders();
  const trial = useTrial();
  const isPaid = tier === 'pro' || tier === 'vip';
  const [pickerOpen, setPickerOpen] = useState(false);
  // "Got it" on the trial line (owner, 2026-11-28: banners seen every time are annoying). It hides the
  // calm "N days left" line on this device; the last three days and every lock warning still show.
  // null = not read yet; storage that throws reads as not dismissed.
  const [gotIt, setGotIt] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(TRIAL_LINE_KEY)
      .then((v) => live && setGotIt(v === '1'))
      .catch(() => live && setGotIt(false));
    return () => {
      live = false;
    };
  }, []);
  const retireTrialLine = () => {
    setGotIt(true);
    AsyncStorage.setItem(TRIAL_LINE_KEY, '1').catch(() => {});
  };

  // Stale count from a prior session is gated by the `!isSignedIn` return below, so there's no
  // sync reset here (which would be a set-state-in-effect).
  const [archived, setArchived] = useState(0);
  useEffect(() => {
    if (!isSignedIn || !user) return;
    let live = true;
    fetchArchivedBinderCount(user.id).then((n) => {
      if (live) setArchived(n);
    });
    return () => {
      live = false;
    };
  }, [isSignedIn, user]);

  // Binders still archived with room under the cap → restore into that room, then reload so they
  // reappear in the grid (the store loads binders on identity change, not on demand). Back in a
  // paid tier the cap is unlimited and everything comes back. ROOM UNDER FREE COUNTS TOO (owner,
  // 2026-10-15): an account that lost all of its binders to the reclaim, or deleted the ones it
  // kept, sat locked out of its own work with its Free cap unused, because this only ran for paid
  // tiers. A ref (not state) guards against re-running so the effect never sets state synchronously.
  const restoredRef = useRef(false);
  const room = Number.isFinite(limits.binders) ? limits.binders - binderCount : Infinity;
  useEffect(() => {
    if (archived <= 0 || room <= 0 || restoredRef.current) return;
    restoredRef.current = true;
    restoreArchivedBinders(limits.binders).then((n) => {
      if (n > 0 && Platform.OS === 'web' && typeof window !== 'undefined') window.location.reload();
    });
  }, [archived, room, limits.binders]);

  if (!isSignedIn) return null;

  const cap = limits.binders;
  const liveExcess = Number.isFinite(cap) ? Math.max(0, binderCount - cap) : 0;
  const inGrace = trial.isDowngraded && daysUntil(trial.graceEndsAt) > 0;

  // Priority: reclaim warning (time-critical) → locked note → trial countdown. `pick` adds the
  // "choose which to keep" action (only on the over-cap-with-live-excess cases).
  let body: { text: string; cta: string; pick?: boolean; soft?: boolean } | null = null;

  if (trial.isDowngraded && liveExcess > 0) {
    // Over cap after a downgrade — excess will be archived at grace end.
    const d = daysUntil(trial.graceEndsAt);
    body = inGrace
      ? {
          text: `Your PRO access ended. Free keeps ${cap} binders, you have ${binderCount}. In ${d} day${d === 1 ? '' : 's'}, ${liveExcess} will be locked unless you subscribe.`,
          cta: 'Keep them, subscribe',
          pick: true,
        }
      : {
          text: `You're over the Free limit of ${cap} binders (${binderCount}). ${liveExcess} will be locked soon; we keep your ${cap} most recent. Subscribe to keep them all.`,
          cta: 'Keep them, subscribe',
          pick: true,
        };
  } else if (archived > 0 && !isPaid) {
    body = {
      text: `${archived} binder${archived === 1 ? ' is' : 's are'} locked (over the Free limit). Subscribe to unlock ${archived === 1 ? 'it' : 'them'} again.`,
      cta: 'Unlock, subscribe',
    };
  } else if (trial.state === 'active' && trial.daysLeft != null) {
    /**
     * THE WHOLE TRIAL, not only its last three days.
     *
     * Someone on the trial had no way to become a paying member at all until day eleven: every
     * offer in the app is written for people who do NOT have PRO, so a trial member met walls that
     * did not apply to them and no path that did (owner, 2026-09-10). One quiet line at the top of
     * the app, saying how long is left and how to keep it, is that path. It sharpens in the last
     * three days, which is when it stops being information and becomes a deadline.
     */
    const d = trial.daysLeft;
    const days = `${d} day${d === 1 ? '' : 's'}`;
    const ending = d <= 3;
    body = {
      text:
        liveExcess > 0 && ending
          ? `${days} of PRO left. You have ${binderCount} binders, subscribe before it ends or ${liveExcess} will be locked.`
          : ending
            // NOT "and prints". With TRIAL_DAYS = 3 this branch is true for the entire trial, so
            // it is the standing conversion line every trialist reads — and subscribing keeps the
            // binders but buys no prints: no plan has included one since the 2026-09 rework, and a
            // print-ready PDF is still $1.99 a binder either way.
            ? `${days} of your PRO trial left. Keep your binders and unlimited pages with a plan.`
            : `You are on the PRO trial, ${days} left. Subscribe any time to keep it when it ends.`,
      cta: ending ? 'See plans' : 'Make it permanent',
      soft: !ending && liveExcess === 0,
    };
  }

  if (!body) return null;
  if (body.soft && gotIt !== false) return null;

  // The over-cap set the picker chooses among: the user's own live, non-demo binders.
  const ownLive = userBinders.filter((b) => !b.isDemo).map((b) => ({ id: b.id, title: b.title }));

  return (
    <>
      <View style={styles.wrap}>
        <ThemedText type="small" style={styles.text}>
          {body.text}
        </ThemedText>
        {body.pick ? (
          <Pressable onPress={() => setPickerOpen(true)} hitSlop={6}>
            <ThemedText type="smallBold" style={styles.pickLink}>
              Choose which to keep
            </ThemedText>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => router.push('/plans')}
          hitSlop={6}
          style={({ pressed }) => [styles.btn, pressed && styles.dim]}>
          <ThemedText type="smallBold" style={styles.btnText}>
            {body.cta}
          </ThemedText>
        </Pressable>
        {body.soft ? (
          <Pressable onPress={retireTrialLine} hitSlop={8} accessibilityRole="button" testID="trial-line-got-it" style={styles.gotIt}>
            <ThemedText type="smallBold" style={styles.pickLink}>
              Got it
            </ThemedText>
          </Pressable>
        ) : null}
      </View>
      {pickerOpen ? (
        <KeepBindersModal
          visible
          onClose={() => setPickerOpen(false)}
          cap={Number.isFinite(cap) ? cap : ownLive.length}
          binders={ownLive}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    backgroundColor: Palette.selectionSoft,
    borderBottomWidth: 1,
    borderBottomColor: Palette.hairlineStrong,
  },
  text: { flex: 1, lineHeight: 18 },
  pickLink: { color: Palette.link, fontSize: FontSize.label },
  btn: {
    backgroundColor: Palette.accent,
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
  },
  btnText: { color: Palette.accentText, fontSize: FontSize.label },
  dim: { opacity: 0.7 },
  gotIt: { minHeight: 44, justifyContent: 'center' },
});

const TRIAL_LINE_KEY = 'michi.trialLine.gotIt';
