/**
 * One-time tips: due or not, and a way to end each for good (data/editorHints, lib/tipsSeen).
 *
 * REMEMBERED ON THE ACCOUNT AS WELL AS THE DEVICE (MIC-122). A closed tip is written to this device
 * and, for a real account, to `profiles.preferences.tipsSeen`, so it stays closed on every browser and
 * device. Either copy saying "closed" is enough. A tip closed on this device before the account copy
 * existed is copied up the next time the member is here, signed in. Guests keep the device copy.
 *
 * Storage that is absent or throws (a private window) reads as "seen": a tip that cannot be retired
 * must not be shown, or it would come back on every selection. A signed-in member's tip waits for the
 * profile, so a tip never shows and then vanishes when the account copy lands.
 *
 * ONE AT A TIME (MIC-122: the owner had the "Dress the page" tip and the shortcuts card open
 * together). A tip shows only while it holds the uninvited-prompt turn (lib/promptQueue), the same
 * one the holiday offer and the account prompts take, and hands it back when it is closed or no
 * longer due.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { EDITOR_HINTS, editorHintKey, type EditorHintCopy, type EditorHintId } from '@/data/editorHints';
import { SHORTCUTS_SEEN_KEY } from '@/data/keyboardShortcuts';
import { endTurn, onTurnChange, takeTurn, turnHolder } from '@/lib/promptQueue';
import { saveAccountPref } from '@/lib/sharedPrefs';
import { addSessionTip, sessionTips, sessionTipsVersion, subscribeSessionTips, TIPS_PREF_KEY, tipsBag, tipsFromPrefs, type TipId } from '@/lib/tipsSeen';
import { useAuth } from '@/store/auth';

const deviceKey = (id: TipId) => (id === 'shortcuts' ? SHORTCUTS_SEEN_KEY : editorHintKey(id));

/**
 * Whether this tip is closed for this person (null while that is still unknown), whether it holds
 * the turn and so may be on screen now, and the way to close it for good.
 */
export function useTip(id: TipId, due: boolean): { seen: boolean | null; turn: boolean; dismiss: () => void } {
  const { user, profile } = useAuth();
  const account = !!user && !user.is_anonymous;
  const userId = account && user ? user.id : null;

  // null = not read yet. Nothing shows until the device has answered.
  const [device, setDevice] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(deviceKey(id))
      .then((v) => live && setDevice(!!v))
      .catch(() => live && setDevice(true));
    return () => {
      live = false;
    };
  }, [id]);

  useSyncExternalStore(subscribeSessionTips, sessionTipsVersion, sessionTipsVersion);
  const onAccount = useMemo(() => tipsFromPrefs(profile?.preferences), [profile?.preferences]);
  const accountKnows = onAccount.has(id) || sessionTips(userId).has(id);
  const seen: boolean | null = device === true || accountKnows ? true : device === null || (account && !profile) ? null : false;

  // A tip closed on this device before MIC-122 goes up to the account, once, so it follows them.
  useEffect(() => {
    if (!userId || !profile || device !== true || accountKnows) return;
    addSessionTip(userId, id);
    saveAccountPref(user, profile.preferences, TIPS_PREF_KEY, tipsBag(tipsFromPrefs(profile.preferences), sessionTips(userId)));
  }, [userId, profile, device, accountKnows, id, user]);

  // The turn: taken while due and not seen, handed back otherwise. Re-tried when the holder changes.
  const turnId = `tip:${id}`;
  const holder = useSyncExternalStore(onTurnChange, turnHolder, turnHolder);
  const want = seen === false && due;
  useEffect(() => {
    if (want) takeTurn(turnId);
    else endTurn(turnId);
  }, [want, turnId, holder]);
  useEffect(() => () => endTurn(turnId), [turnId]);

  const dismiss = useCallback(() => {
    setDevice(true);
    AsyncStorage.setItem(deviceKey(id), '1').catch(() => {});
    if (userId) {
      addSessionTip(userId, id);
      saveAccountPref(user, profile?.preferences, TIPS_PREF_KEY, tipsBag(tipsFromPrefs(profile?.preferences), sessionTips(userId)));
    }
    endTurn(turnId);
  }, [id, userId, user, profile?.preferences, turnId]);

  return { seen, turn: want && holder === turnId, dismiss };
}

export function useEditorHint(id: EditorHintId, due: boolean): { copy: EditorHintCopy | null; dismiss: () => void } {
  const tip = useTip(id, due);
  return { copy: tip.turn ? EDITOR_HINTS[id] : null, dismiss: tip.dismiss };
}
