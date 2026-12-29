/**
 * MIC-073 THE HOLIDAY TRIAL (owner, 2026-11-25): "a special free trial grant that gives anyone who
 * signs up for a free trial, access until the end of the year", and "cancelling the trial [should]
 * immediately revert the account to free user tier".
 *
 *   - A checkout trial started before HOLIDAY_LAST_START ends at HOLIDAY_TRIAL_END (Jan 1, midnight
 *     Pacific) instead of after 3 days, then charges the plan's price.
 *   - From HOLIDAY_LAST_START on it falls back to the normal 3 days on its own: Stripe Checkout
 *     needs a trial to end at least 48 hours out, so a Jan 1 end stops being possible on Dec 30.
 *   - Who: anyone who never paid for michi PRO or VIP, including people whose old 3-day trial ended
 *     (owner pick A). Someone on a trial right now is left alone (owner pick B). The server decides
 *     (supabase/functions/_shared/holiday.ts); this file is the dates and the words.
 *   - Cancelling during a holiday trial ends PRO at once (payments-webhook cancels it immediately).
 *     That is said at checkout and above "Manage billing", not on the banner (owner review).
 *
 * Pure and dependency-free, so node --test and the edge functions can import it.
 */

/** Jan 1, 2027 at midnight Pacific (PST, UTC-8). */
export const HOLIDAY_TRIAL_END = Date.parse('2027-01-01T08:00:00Z');
/** Dec 30 at midnight Pacific: the last moment a Jan 1 trial end is at least 48 hours away. */
export const HOLIDAY_LAST_START = Date.parse('2026-12-30T08:00:00Z');

/** The trial end for a checkout started now, or null when the holiday offer is over. */
export function holidayTrialEnd(now: number = Date.now()): number | null {
  return now < HOLIDAY_LAST_START ? HOLIDAY_TRIAL_END : null;
}

/**
 * MIC-123 (Brian, 2026-12-29: "the holiday offer ... needs to be removed from the site, pop-ups, etc.
 * ... it's time to bring back the 3 day PRO Free trial flow"): the site stops showing the offer before
 * the Dec 30 switch-over. Only the site's words and pop-up read this; the server's own cut-off
 * (holidayTrialEnd, used by stripe-checkout) is unchanged, and trials already running keep Jan 1.
 */
export const HOLIDAY_SITE_ENDED = true;

/** Whether the holiday offer is on (the banner, the button words, the pop-up). */
export function holidayActive(now: number = Date.now()): boolean {
  return !HOLIDAY_SITE_ENDED && holidayTrialEnd(now) !== null;
}

/** The button at every PRO wall while the offer is on (owner: "Try PRO for FREE until Jan 1"). */
export const HOLIDAY_CTA_LABEL = 'Try PRO for FREE until Jan 1';

/**
 * The trial button's words everywhere ("Try PRO for FREE"), with "until Jan 1" while the offer is
 * on. Read once at load: a visit never spans the Dec 30 switch-over in practice, and a reload
 * picks up the plain words.
 */
export const TRIAL_CTA_TEXT = holidayActive() ? HOLIDAY_CTA_LABEL : 'Try PRO for FREE';

/** The plans page banner (owner review: "free until Jan 1", with no cancel line). */
export const HOLIDAY_BANNER = {
  title: 'Happy Holidays! PRO is free until Jan 1',
  body: 'Start your free trial today and keep PRO through the holidays. After that, $2.99 a month or $24.99 a year.',
} as const;

/**
 * The account sheet's line when a guest or signed-out visitor picks a plan during the holiday offer
 * (owner, 2026-11-26: 4 popup taps, 0 checkouts; the sheet said only "sync your binders").
 */
export const HOLIDAY_SIGNUP_PITCH = 'Create a free account to start PRO free until Jan 1.';

/** Said at checkout and above "Manage billing" during a holiday trial. */
export const HOLIDAY_CANCEL_NOTE = 'Cancelling during the free trial ends PRO right away.';

/**
 * Which one-time holiday pop-up a visitor gets (MIC-073, owner 11-26): 'thanks' only for a PAYING
 * subscriber, 'offer' for someone who may start the holiday trial, else none. A Stripe trialist
 * (holiday or 3-day) holds PRO but has paid nothing, so they get no thank-you (bug hunt 2026-11-29).
 */
export function holidayPopupVariant(p: {
  web: boolean;
  holidayOn: boolean;
  loading: boolean;
  isPaid: boolean;
  /** The old in-app trial is running (useTrial state 'active'). */
  inAppTrial: boolean;
  /** holiday_status: on a holiday trial now. */
  onHolidayTrial: boolean;
  /** holiday_status: on any michi PRO/VIP Stripe trial now. */
  onTrial: boolean;
  eligible: boolean;
}): 'offer' | 'thanks' | null {
  if (!p.web || !p.holidayOn || p.loading) return null;
  const paying = p.isPaid && !p.inAppTrial && !p.onHolidayTrial && !p.onTrial;
  if (paying) return 'thanks';
  return p.eligible ? 'offer' : null;
}
