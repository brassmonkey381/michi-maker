/**
 * THE FIRST-POCKET WALKTHROUGH'S TIMING AND MEMORY. What it says is in
 * src/data/firstPocketWalkthrough.ts; this decides whether to say it, and writes down that it did.
 *
 * NOT A PROMPT, on purpose. It takes no `promptQueue` turn and appears in `src/data/prompts.ts`
 * only as a comment: it is not a dialog, it covers nothing, and its audience is mostly guests,
 * whom every `due()` in that registry refuses by construction. Holding the queue's turn for the
 * life of an editor session would silence the rights attestation for the whole page.
 *
 * THE RECORD IS A DERIVATION, not a chain of effects. The device copy and the account copy are
 * merged on every render; `opens` is a max and `retiredAt` is the earlier of the two, so the order
 * writes land in cannot produce a wrong answer. Retiring writes to both and is monotone: once
 * `retiredAt` is set nothing here ever renders again, on any device, for any binder.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  EMPTY_RECORD,
  SEEDED_COPY,
  WALKTHROUGH_COPY,
  WALKTHROUGH_COPY_GUEST_PLACED,
  WALKTHROUGH_COPY_GUEST_PLACED_V2,
  mergeRecord,
  normalizeRecord,
  resolveSeededState,
  resolveSeededStateV2,
  seededCopyV2For,
  resolveState,
  type SeededStep,
  type WalkthroughCopy,
  type WalkthroughEnding,
  type WalkthroughRecord,
  type WalkthroughStep,
  type WalkthroughVariant,
} from '@/data/firstPocketWalkthrough';
import { track } from '@/lib/analytics';
import { flag } from '@/lib/flags';
import { hydrateWalkthroughSeen, readWalkthroughSeen, writeWalkthroughSeen } from '@/lib/walkthroughSeen';
import { useAuth } from '@/store/auth';

const PREF_KEY = 'firstPocketWalkthrough';
const NO_IDS: readonly string[] = [];
/** MIC-126 starter guide (?dev=1 only until the owner makes it live). Constant for the page load. */
const GUIDE_V2 = flag('starter-guide-v2');

/**
 * THE GUIDE ACROSS THE SIGN-UP REMOUNT (MIC-126, go-live QA 2027-01-01). A guest who makes an
 * account on the account ask keeps the same uid, but the store moves their binders to fresh ids
 * (migrateOwnBindersToFreshIds) and the binder route follows, so the editor, and this hook, mount
 * again. A fresh mount reads the now-full page as a second visit and ends the guide. The old mount
 * leaves this note as the account lands; the next mount for the same user, within a minute, takes
 * it and carries on at the look-alike step. Module state: one page load, one tab. Read in a state
 * initialiser (so a double-invoked one reads the same answer), cleared by the mount that took it.
 */
const CARRY_MS = 60_000;
let carried: { userId: string; at: number } | null = null;
function hasCarried(userId: string | null): boolean {
  return GUIDE_V2 && !!carried && !!userId && carried.userId === userId && Date.now() - carried.at <= CARRY_MS;
}

export interface FirstPocketWalkthrough {
  /** Which walkthrough this is (the id on its events). */
  variant: WalkthroughVariant;
  /** The step being shown, or null when nothing is. */
  step: WalkthroughStep | SeededStep | null;
  /** The callout for that step, or null. */
  copy: WalkthroughCopy | null;
  /** One press: over for good. */
  dismiss: () => void;
  /** The guide has just stopped and its ending is not written yet (one commit). A child's effects
   *  run before the host's, so a prompt held on `step` alone opens in that gap, before the host's
   *  onEnded can hold it for the celebration. */
  ending: boolean;
}

export function useFirstPocketWalkthrough({
  hasCard,
  editing,
  studio,
  pickerOpen,
  fillOpen,
  width,
  tier,
  variant = 'first-pocket',
  completed = false,
  pageFull = false,
  cardIds = NO_IDS,
  cardCount = 0,
  searchStep = true,
  onEnded,
}: {
  hasCard: boolean;
  editing: boolean;
  studio: boolean;
  pickerOpen: boolean;
  /** Is the Fill page sheet open? Once seen this session, step three is over. */
  fillOpen: boolean;
  /** The window's width, so the report can tell a docked browser from a bottom sheet. */
  width: number;
  tier: string;
  /** `seeded` for a binder that arrived with its three themed cards (data/seedPages). */
  variant?: WalkthroughVariant;
  /** Seeded only: a fill placed cards this session. */
  completed?: boolean;
  /** Seeded only: the page being edited has no empty pocket. */
  pageFull?: boolean;
  /** Seeded only: the catalogue ids of every card in the binder, so the look-alike step can tell
   *  when a card of their own lands (an id that was not there when the step began). */
  cardIds?: readonly string[];
  /** Live guide, seeded only: cards in the binder, so the search step can tell when one of their own lands. */
  cardCount?: number;
  /**
   * Live guide, seeded only: does the payoff card pass to the search step? False for the wizard's
   * three-card binder (owner, 2026-11-05): its payoff's cross, or the account made on it, ends the
   * walkthrough, and the host shows the celebration card instead.
   */
  searchStep?: boolean;
  /** How it ended, once, for the host, with the last step shown (the seeded celebration card
   *  opens on 'placed', or on the payoff when there is no search step). */
  onEnded?: (via: WalkthroughEnding, lastStep: WalkthroughStep | SeededStep | null) => void;
}): FirstPocketWalkthrough {
  const endedRef = useRef(onEnded);
  useEffect(() => {
    endedRef.current = onEnded;
  }, [onEnded]);
  const { user, profile, updateProfile } = useAuth();
  const userId = user?.id ?? null;
  const isGuest = !!user?.is_anonymous;

  // The device half. Held with the identity it was read for, so a sign-out cannot leave the
  // previous account's answer standing for one render.
  const [device, setDevice] = useState<{ userId: string | null; rec: WalkthroughRecord } | null>(null);
  useEffect(() => {
    let live = true;
    void hydrateWalkthroughSeen(userId).then(() => {
      if (live) setDevice({ userId, rec: readWalkthroughSeen(userId) ?? EMPTY_RECORD });
    });
    return () => {
      live = false;
    };
  }, [userId]);

  const accountRec = useMemo(() => {
    const bag = profile?.preferences as Record<string, unknown> | null | undefined;
    return normalizeRecord(bag?.[PREF_KEY]);
  }, [profile?.preferences]);

  const record = useMemo(
    () => mergeRecord(device && device.userId === userId ? device.rec : EMPTY_RECORD, accountRec),
    [device, userId, accountRec],
  );

  const write = useCallback(
    (next: WalkthroughRecord) => {
      writeWalkthroughSeen(userId, next);
      setDevice({ userId, rec: next });
      // Guests have no row to write to, and a failed account write costs one repeat on a second
      // device rather than anything the reader would notice. Fire and forget, deliberately.
      if (!isGuest && userId) {
        const bag = (profile?.preferences as Record<string, unknown> | null | undefined) ?? {};
        // Spread into a plain object: `preferences` is the generated `Json` type, which an
        // interface with named fields does not satisfy (no index signature) even though its
        // values are all JSON. The shape is re-checked by normalizeRecord on the way back in.
        void updateProfile({
          preferences: { ...bag, [PREF_KEY]: { v: next.v, opens: next.opens, retiredAt: next.retiredAt } },
        }).catch(() => {});
      }
    },
    [userId, isGuest, profile?.preferences, updateProfile],
  );

  // WHAT THIS BINDER LOOKED LIKE WHEN WE ARRIVED, latched by the initialiser and never set again.
  // It is the difference between a binder the wizard filled (nothing to teach) and the first card
  // landing while somebody is being shown how (the whole point). State, not a ref, because it is
  // read during render and a ref read there is the thing the React rules forbid.
  const [hadCardOnArrival] = useState(hasCard);

  // A latch, like hadCardOnArrival: the step ends when Fill page is opened and stays ended when
  // the sheet closes again.
  const [fillSeen, setFillSeen] = useState(false);
  if (fillOpen && !fillSeen) setFillSeen(true);
  // ON A PHONE the browser is a sheet over the page, so the closing line is only seen once the
  // sheet is gone: it stays until Fill page opens. On a wide window the browser is docked beside
  // the page, the line was seen as the card landed, and closing the browser ends it, as before.
  const narrow = width < 500;
  // The seeded variant latches its own arrival fact the same way: a page already full when the
  // editor opened is a second visit, and there is nothing left to show.
  // A mount that took the sign-up note (above) is the same visit, not a second one.
  const [resumed] = useState(() => hasCarried(userId));
  useEffect(() => {
    if (resumed) carried = null;
  }, [resumed]);
  const [arrivedFull] = useState(pageFull && !resumed);
  // THE LOOK-ALIKE STEP (MIC-126 G4), after the account ask: the ids in the binder when it began
  // are the baseline, and an id that was not among them is a card of their own.
  const [lookBaseline, setLookBaseline] = useState<ReadonlySet<string> | null>(null);
  const [askPassed, setAskPassed] = useState(resumed);
  const placedOwn = !!lookBaseline && cardIds.some((id) => !lookBaseline.has(id));
  // LATER (MIC-126 G1): step one's cross hides the guide for this visit only. The next open of the
  // editor offers it again, up to MAX_EDITOR_OPENS, then it retires as 'ignored' like before.
  const [later, setLater] = useState(false);
  // THE LIVE GUIDE'S SEARCH STEP (analytics-studio, 2026-11-05): the payoff card's cross, or the
  // account being made, passes to it rather than ending the walkthrough. The card count at that
  // moment is the baseline; one more card is a card of their own, and the walkthrough is over.
  const [searchBaseline, setSearchBaseline] = useState<number | null>(null);
  const searching = searchBaseline != null;
  const state =
    variant === 'seeded'
      ? GUIDE_V2
        ? resolveSeededStateV2({ record, editing, studio, completed, pageFull, arrivedFull, placedOwn, askPassed, signedIn: !!userId && !isGuest })
        : resolveSeededState({ record, editing, studio, completed, pageFull, arrivedFull, searching, placedOwn: searching && cardCount > searchBaseline })
      : resolveState({ hasCard, hadCardOnArrival, record, editing, studio, pickerOpen, filled: fillSeen || fillOpen || (!narrow && !pickerOpen) });
  const step = state.show && !later ? state.step : null;
  if (step === 'lookalike' && !lookBaseline) setLookBaseline(new Set(cardIds));

  /** The furthest step this session actually reached, for the ending event. Written in the effect
   *  that reports each step, never during render. */
  const lastStep = useRef<WalkthroughStep | SeededStep | null>(null);

  const retire = useCallback(
    (via: WalkthroughEnding) => {
      if (record.retiredAt) return;
      // `not-needed` is silent: nothing was shown, so there is nothing to report an ending for.
      if (via !== 'not-needed' && lastStep.current) {
        track('walkthrough.done', { walkthrough: variant, via, last_step: lastStep.current });
        endedRef.current?.(via, lastStep.current);
      }
      write({ ...record, retiredAt: new Date().toISOString() });
    },
    [record, write, variant],
  );

  // THE SILENT ENDINGS. A binder that already held a card (the wizard's, the story builder's, or
  // simply a second visit) and a reader who has opened the editor too many times without placing
  // one. Both are decided by resolveState; this only performs what it asked for.
  //
  // `retire` closes over the record, so it changes whenever that does; the effects below want the
  // latest without re-running on every change. Synced in an effect of its own, declared FIRST so
  // it has run before the ones that read it.
  const retireRef = useRef(retire);
  useEffect(() => {
    retireRef.current = retire;
  }, [retire]);
  const pendingRetire = state.show ? null : state.retire;
  useEffect(() => {
    if (pendingRetire) retireRef.current(pendingRetire);
  }, [pendingRetire]);

  // LIVE GUIDE: what the payoff card's cross does: passes to the search step, or (no search step) ends it.
  const passPayoff = (count: number) => {
    if (searchStep) setSearchBaseline(count);
    else retireRef.current('dismissed');
  };
  // The account ask passed, by its cross or an account made on it.
  const passAsk = (count: number) => {
    if (GUIDE_V2) setAskPassed(true);
    else passPayoff(count);
  };
  // An account made on the account ask passes it on, the same as its cross: to the look-alike step
  // (MIC-126 guide), or the live guide's payoff handling.
  const wasGuest = useRef(isGuest);
  useEffect(() => {
    if (wasGuest.current && !isGuest && step === 'filled') {
      passAsk(cardCount);
    }
    // The account landing while the guide was on its account ask or the look-alike (this render's
    // `step` is already past the ask: a signed-in account skips it). The store is about to move the
    // binder and remount the editor; leave the note the next mount carries on from.
    const at = lastStep.current;
    if (GUIDE_V2 && variant === 'seeded' && wasGuest.current && !isGuest && userId && (at === 'filled' || at === 'lookalike') && !record.retiredAt) {
      carried = { userId, at: Date.now() };
      // The count stays out of three for the frame before the move, as it will after it.
      setAskPassed(true);
    }
    wasGuest.current = isGuest;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the guest flag flipping, not the step
  }, [isGuest]);

  // ONE OPEN PER MOUNT, counted only while this is still live. Not stamped on first paint: the
  // people it is for are exactly the ones who stall and leave, and stamping on show would give
  // that population a single attempt.
  // A resumed mount is the same visit: its open was counted, and its steps reported, before the move.
  const counted = useRef(resumed);
  useEffect(() => {
    if (counted.current || !state.show) return;
    counted.current = true;
    write({ ...record, opens: record.opens + 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount, by design
  }, [state.show]);

  // Shown once per mount, with what it can tell us about who saw it.
  const announced = useRef(resumed);
  useEffect(() => {
    if (announced.current || !step) return;
    announced.current = true;
    track('walkthrough.shown', { walkthrough: variant, width, tier });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the first step only
  }, [step]);

  // Each step it reaches, once, and the record of how far it got.
  const seenSteps = useRef(new Set<WalkthroughStep | SeededStep>(resumed ? ['lookalike'] : []));
  useEffect(() => {
    if (!step) return;
    lastStep.current = step;
    if (seenSteps.current.has(step)) return;
    seenSteps.current.add(step);
    track('walkthrough.step', { walkthrough: variant, step });
  }, [step, variant]);

  const copy = (): WalkthroughCopy | null => {
    if (!step) return null;
    if (step === 'complete' || step === 'lookalike' || step === 'filled' || step === 'search') return GUIDE_V2 ? seededCopyV2For(step, !!userId && !isGuest && !askPassed) : step === 'lookalike' ? null : SEEDED_COPY[step];
    if (step === 'placed' && isGuest) return GUIDE_V2 ? WALKTHROUGH_COPY_GUEST_PLACED_V2 : WALKTHROUGH_COPY_GUEST_PLACED;
    return WALKTHROUGH_COPY[step];
  };
  const stepRef = useRef(step);
  const countRef = useRef(cardCount);
  useEffect(() => {
    stepRef.current = step;
    countRef.current = cardCount;
  }, [step, cardCount]);
  return {
    variant,
    step,
    copy: copy(),
    ending: !!pendingRetire,
    // Step one's Later hides it for this visit; the account ask's cross passes to the look-alike;
    // every other cross is the end (via 'dismissed').
    dismiss: () => {
      if (!GUIDE_V2) {
        // Live guide: the payoff card's cross passes to the search step; every other cross is the end.
        if (stepRef.current === 'filled') passPayoff(countRef.current);
        else retireRef.current('dismissed');
        return;
      }
      if (variant === 'seeded' && stepRef.current === 'complete') {
        track('walkthrough.later', { walkthrough: variant, step: 'complete' });
        setLater(true);
      } else if (stepRef.current === 'filled') {
        track('walkthrough.step_skipped', { walkthrough: variant, step: 'filled' });
        setAskPassed(true);
      } else retireRef.current('dismissed');
    },
  };
}
