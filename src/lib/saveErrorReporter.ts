/**
 * MIC-100: the save-error events, wired to the device. Logic and the queue are in saveErrorTracking.ts.
 *
 * The four events (analytics_events, app 'michi'), linked by props.incident_id = the shown event's id:
 *   save_error.shown          { incident_id, edit, error_class, code, online, binder_id, platform, guest }
 *   save_error.reload         { incident_id, edit, binder_id, online, platform, guest, seconds_since_shown }
 *   save_error.dismissed      { ...same as reload }
 *   save_error.reload_failed  { ...same as reload, error_class, code }
 *   save_error.checked        { ...same as reload, cards, art, other, basis: 'server' | 'guess' }
 *                             (what the comparison found, counts only; sent again only when the counts change)
 * `ts` is when it happened on the device, even when it was sent later; `id` is minted on the device.
 *
 * Every event is stored on the device before it is sent, so a failure while offline arrives once the device is back:
 * on the browser's 'online' event, when the app returns to the foreground, after the next save that works, and at the
 * next start. Nothing here is awaited by a save.
 */
import { AppState, Platform } from 'react-native';

import { sendQueuedEvent } from '@/lib/analytics';
import {
  SAVE_ERROR_EVENTS,
  createEventQueue,
  followEvent,
  shownEvent,
  type QueueStorage,
  type QueuedEvent,
  type SaveErrorContext,
} from '@/lib/saveErrorTracking';
import { lossCounts, type LossItem } from '@/lib/saveLoss';

const KEY = 'michi.saveErrorQueue.v1';

const storage: QueueStorage = {
  async read() {
    if (Platform.OS === 'web') return typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
    return AsyncStorage.getItem(KEY);
  },
  async write(value) {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, value);
      return;
    }
    const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
    await AsyncStorage.setItem(KEY, value);
  },
};

const queue = createEventQueue({ storage, send: sendQueuedEvent });

function uuid(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const h = '0123456789abcdef';
  let s = '';
  for (let i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) s += '-';
    else if (i === 14) s += '4';
    else if (i === 19) s += h[8 + Math.floor(Math.random() * 4)];
    else s += h[Math.floor(Math.random() * 16)];
  }
  return s;
}

/** The browser knows; the app does not without a native module (docs/EAS-NEXT-BUILD.md), so it says null. */
function online(): boolean | null {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') return null;
  return navigator.onLine;
}

let current: QueuedEvent | null = null;
let who: { uid: string; guest: boolean } | null = null;
const ctx = (): SaveErrorContext => ({ online: online(), platform: Platform.OS, guest: who?.guest ?? false });
const safe = (f: () => void) => { try { f(); } catch { /* tracking never surfaces */ } };

/** The store tells it who is signed in, so an event names the right account and guest flag. */
export function setSaveErrorUser(user: { id: string; is_anonymous?: boolean | null } | null): void {
  who = user ? { uid: user.id, guest: !!user.is_anonymous } : null;
  if (user) void queue.flush({ force: true });
}

/** The banner just appeared for this failure. Returns nothing; never throws. */
export function reportSaveErrorShown(error: unknown, key: string | null): void {
  safe(() => {
    if (!who) return;
    current = shownEvent(error, { ...ctx(), uid: who.uid }, key, uuid(), new Date().toISOString());
    void queue.enqueue(current);
  });
}

/** The incident a Reload closed: "Put them back" can still be pressed after it, and belongs to the same incident. */
let closed: QueuedEvent | null = null;
function follow(name: Exclude<(typeof SAVE_ERROR_EVENTS)[keyof typeof SAVE_ERROR_EVENTS], 'save_error.shown'>, error?: unknown, extra?: Record<string, string | number | boolean | null>, incident: QueuedEvent | null = current) {
  safe(() => {
    if (!incident) return;
    void queue.enqueue(followEvent(name, incident, ctx(), uuid(), new Date().toISOString(), error, extra));
  });
}
export const reportSaveErrorReload = () => follow(SAVE_ERROR_EVENTS.reload);
export const reportSaveErrorReloadFailed = (error: unknown) => follow(SAVE_ERROR_EVENTS.reloadFailed, error);
let lastChecked = '';
/** The comparison's answer, as counts. No names, places or art links: those stay on the screen. */
export function reportSaveLoss(items: readonly LossItem[], basis: 'server' | 'guess'): void {
  safe(() => {
    if (!current) return;
    const c = lossCounts(items);
    const sig = `${current.event_id}|${basis}|${c.cards}|${c.art}|${c.other}`;
    if (sig === lastChecked) return;
    lastChecked = sig;
    follow(SAVE_ERROR_EVENTS.checked, undefined, { cards: c.cards, art: c.art, other: c.other, basis });
  });
}
export function reportSaveErrorDismissed(): void {
  follow(SAVE_ERROR_EVENTS.dismissed);
  current = null;
  closed = null;
}
/** A reload worked: the banner is gone and this incident is closed. */
export function closeSaveErrorIncident(): void {
  if (current) closed = current;
  current = null;
}
/** MIC-103: one press of "Put them back", as counts. Never names, places or picture links. */
export function reportPutBack(counts: { tried: number; restored: number; skipped: number; failed: number }): void {
  follow(SAVE_ERROR_EVENTS.putBack, undefined, counts, current ?? closed);
}

/**
 * A write went through, so the device is online: send anything waiting. Cheap when the queue is empty, and inside a
 * back-off after a refused try it sends nothing (the queue's wait decides).
 */
export function saveSucceeded(): void {
  safe(() => { if (queue.hasPending()) void queue.flush(); });
}

// Back online, back in the foreground, and once at start.
safe(() => {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.addEventListener('online', () => void queue.flush({ force: true }));
  } else {
    AppState.addEventListener('change', (s) => { if (s === 'active') void queue.flush({ force: true }); });
  }
});
