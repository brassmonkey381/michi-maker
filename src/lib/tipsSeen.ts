/**
 * WHICH ONE-TIME TIPS THIS PERSON HAS CLOSED, ON THE ACCOUNT AS WELL AS THE DEVICE (MIC-122).
 *
 * Owner, 2026-12-29: "I thought we logged this at the ACCOUNT level in the database, so we know not
 * to keep spamming me?" Only the first-pocket walkthrough was. The four editor tips and the keyboard
 * shortcuts card were remembered by the device alone, so every new browser, browser profile, private
 * window or cleared site came back to all of them.
 *
 * Now a closed tip is written to the device (guests have nothing else) AND, for a real account, to
 * `profiles.preferences.tipsSeen` = { ids: [...] }, through sharedPrefs so no other setting is
 * overwritten. A tip counts as closed when either copy says so. This module holds the ids added this
 * session per account, because the account write does not reload the profile.
 *
 * Pure apart from that small store: no react-native import, so `node --test` can load it.
 */
export type TipId = 'pocket-bar' | 'page-bar' | 'move' | 'swap-tip' | 'shortcuts';

export const TIPS_PREF_KEY = 'tipsSeen';

/** The ids an account's preferences bag says are closed. Anything malformed reads as none. */
export function tipsFromPrefs(prefs: unknown): Set<string> {
  const bag = prefs && typeof prefs === 'object' && !Array.isArray(prefs) ? (prefs as Record<string, unknown>)[TIPS_PREF_KEY] : null;
  const ids = bag && typeof bag === 'object' && !Array.isArray(bag) ? (bag as { ids?: unknown }).ids : null;
  return new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []);
}

/** The bag to save: every id the account had, plus the new ones, sorted so the row is stable. */
export function tipsBag(had: Iterable<string>, add: Iterable<string>): { ids: string[] } {
  return { ids: [...new Set([...had, ...add])].sort() };
}

const session = new Map<string, Set<string>>();
const listeners = new Set<() => void>();
let version = 0;

export function sessionTips(userId: string | null): ReadonlySet<string> {
  return (userId && session.get(userId)) || new Set();
}

export function addSessionTip(userId: string, id: string): void {
  const s = session.get(userId) ?? new Set<string>();
  if (s.has(id)) return;
  s.add(id);
  session.set(userId, s);
  version += 1;
  for (const l of [...listeners]) l();
}

export function subscribeSessionTips(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function sessionTipsVersion(): number {
  return version;
}
