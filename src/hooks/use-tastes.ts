/**
 * THE FREE-TASTE API every PRO gate asks (data/tastes for the rules, lib/tasteSeen for the device
 * copy). One instance lives in the binder store as `store.taste`, because every gate already holds
 * `store` for its tier; nothing else should call this hook.
 *
 *   active(f)          the taste of `f` is running THIS visit: the control is open, no wall.
 *   offer(f)           a free account that has not tasted `f` yet.
 *   use(f, surface)    take the taste: record it (device + profile), open `f` for this visit, track
 *                      taste.used. False, and nothing happens, when there is none on offer.
 *   pass(f, has, s)    the one-line gate: 'has' when the tier has it, 'tasted' when this tap took
 *                      the taste (the caller may toast), false when the wall stands.
 *
 * TWO SHAPES OF GATE. A gate that RETURNS early ("if (!hasX) { wall; return }") calls pass() and
 * goes on through on the same tap. A gate that is a LOCK FLAG on a control (tracksLocked and its
 * onTracksLocked) calls use() in the locked handler: the lock lifts in place, the toast says why,
 * and the next tap works. Both are one record and one event.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';

import { EMPTY_TASTES, FREE_USE_CAP_V2, mergeTastes, normalizeTastes, takeTaste, TASTE_KIND, tasteOffered, tastesLeft, tastesTaken, type TasteFeature, type TasteRecord } from '@/data/tastes';
import type { Tier } from '@/data/tiers';
import { trackTasteUsed } from '@/lib/analytics';
import { hydrateTastes, readTastes, writeTastes } from '@/lib/tasteSeen';
import { flag } from '@/lib/flags';
import { useAuth } from '@/store/auth';

/** A free account's per-use cap under ?dev=1 (MIC-126 'free-tries-v2': 5 of each); undefined keeps today's 3. */
const FREE_USES = flag('free-tries-v2') ? FREE_USE_CAP_V2 : undefined;

const PREF_KEY = 'tastes';

export interface TasteApi {
  active: (feature: TasteFeature) => boolean;
  offer: (feature: TasteFeature) => boolean;
  use: (feature: TasteFeature, surface: string) => boolean;
  pass: (feature: TasteFeature, has: boolean, surface: string) => 'has' | 'tasted' | false;
  /** How many tastes of `feature` remain for this tier and record. */
  left: (feature: TasteFeature) => number;
}

export function useTastes(tier: Tier): TasteApi {
  const { user, profile, updateProfile } = useAuth();
  const userId = user?.id ?? null;
  const isGuest = !!user?.is_anonymous;

  // The device half, held with the identity it was read for (lib/walkthroughSeen discipline).
  const [device, setDevice] = useState<{ userId: string | null; rec: TasteRecord } | null>(null);
  useEffect(() => {
    let live = true;
    void hydrateTastes(userId).then(() => {
      if (live) setDevice({ userId, rec: readTastes(userId) ?? EMPTY_TASTES });
    });
    return () => {
      live = false;
    };
  }, [userId]);

  const accountRec = useMemo(() => {
    const bag = profile?.preferences as Record<string, unknown> | null | undefined;
    return normalizeTastes(bag?.[PREF_KEY]);
  }, [profile?.preferences]);

  const record = useMemo(
    () => mergeTastes(device && device.userId === userId ? device.rec : EMPTY_TASTES, accountRec),
    [device, userId, accountRec],
  );

  // What is open THIS visit. Keyed by identity so a sign-out does not carry a taste to the next
  // person on the device; the record above is what stops a repeat for the same account.
  const [activeFor, setActiveFor] = useState<{ userId: string | null; set: ReadonlySet<TasteFeature> }>({ userId, set: new Set() });
  const activeSet = useMemo(() => (activeFor.userId === userId ? activeFor.set : new Set<TasteFeature>()), [activeFor, userId]);

  const active = useCallback((f: TasteFeature) => activeSet.has(f), [activeSet]);
  const offer = useCallback((f: TasteFeature) => tasteOffered(tier, record, f, FREE_USES), [tier, record]);

  const use = useCallback(
    (f: TasteFeature, surface: string): boolean => {
      if (!offer(f)) return false;
      const next: TasteRecord = takeTaste(record, f);
      writeTastes(userId, next);
      setDevice({ userId, rec: next });
      // Only a visit-kind taste opens the control; a per-use one is spent by this very tap
      // (TASTE_KIND), so the next tap asks again and the cap, not the visit, ends it.
      if (TASTE_KIND[f] === 'visit') setActiveFor((prev) => ({ userId, set: new Set([...(prev.userId === userId ? prev.set : []), f]) }));
      // A guest's record is the device's alone: a cleared browser is a new guest, and that is the
      // honest price of a taste that asks for nothing.
      if (userId && !isGuest) {
        const bag = (profile?.preferences as Record<string, unknown> | null | undefined) ?? {};
        // Fire and forget, like the walkthrough record: a failed account write costs one extra
        // taste on another device, never anything this tap can see.
        void updateProfile({ preferences: { ...bag, [PREF_KEY]: { v: 2, used: next.used } } }).catch(() => {});
      }
      trackTasteUsed(f, surface, tier, tastesTaken(next, f), tastesLeft(tier, next, f, FREE_USES));
      return true;
    },
    [offer, record, userId, isGuest, tier, profile?.preferences, updateProfile],
  );

  const pass = useCallback(
    (f: TasteFeature, has: boolean, surface: string): 'has' | 'tasted' | false => {
      if (has || active(f)) return 'has';
      return use(f, surface) ? 'tasted' : false;
    },
    [active, use],
  );

  const left = useCallback((f: TasteFeature) => tastesLeft(tier, record, f, FREE_USES), [tier, record]);

  return useMemo(() => ({ active, offer, use, pass, left }), [active, offer, use, pass, left]);
}
