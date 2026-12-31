/**
 * The device side of MIC-132 (data/signupLanding has the rule):
 *   - has this browser opened the wizard or a binder editor (a localStorage mark, set on open);
 *   - which account has already been landed, so a reload or a second auth event never moves anyone twice;
 *   - a guest upgrade made in the sheet (same uid, older row: the session alone cannot tell);
 *   - whether an account sheet is open (land only once it has closed);
 *   - the last button pressed, so the sign-up start can say where it was pressed (web only).
 * Every storage access is guarded: a locked-down browser loses the feature, never the page.
 */
import { Platform } from 'react-native';

const VISITED_KEY = 'michi.made.visited';
const LANDED_KEY = 'michi.signup.landed';

function local(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** The wizard or a binder editor opened on this browser. */
export function markMadeVisited(): void {
  try {
    local()?.setItem(VISITED_KEY, '1');
  } catch {
    // ignore
  }
}

export function madeVisited(): boolean {
  try {
    return local()?.getItem(VISITED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Accounts already landed on this browser (a short list, newest last). */
export function wasLanded(uid: string): boolean {
  try {
    return (local()?.getItem(LANDED_KEY) ?? '').split(',').includes(uid);
  } catch {
    return true; // cannot remember: do not risk moving someone twice
  }
}

export function markLanded(uid: string): void {
  try {
    const s = local();
    if (!s) return;
    const ids = (s.getItem(LANDED_KEY) ?? '').split(',').filter(Boolean).filter((x) => x !== uid);
    s.setItem(LANDED_KEY, [...ids.slice(-9), uid].join(','));
  } catch {
    // ignore
  }
}

// --- a guest upgrade made in the sheet ------------------------------------------------------------
let upgradedUid: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** The auth store calls this when a guest's account is made in place (same uid). */
export function noteGuestUpgrade(uid: string | null | undefined): void {
  if (!uid) return;
  upgradedUid = uid;
  emit();
}

export function guestUpgradedNow(uid: string | null | undefined): boolean {
  return !!uid && upgradedUid === uid;
}

// --- account sheets open -------------------------------------------------------------------------
let sheetsOpen = 0;

/** An account sheet opened; returns its close. */
export function sheetOpened(): () => void {
  sheetsOpen += 1;
  emit();
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    sheetsOpen = Math.max(0, sheetsOpen - 1);
    emit();
  };
}

export function anySheetOpen(): boolean {
  return sheetsOpen > 0;
}

export function subscribeLanding(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** A number that changes whenever anything above does (for useSyncExternalStore). */
let version = 0;
listeners.add(() => {
  version += 1;
});
export function landingVersion(): number {
  return version;
}

// --- the last button pressed (web) ---------------------------------------------------------------
let lastPress: { label: string; at: number } | null = null;

function labelOf(el: Element | null): string {
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    const role = n.getAttribute('role');
    const tag = n.tagName;
    if (role === 'button' || role === 'link' || tag === 'BUTTON' || tag === 'A' || n.hasAttribute('data-testid')) {
      const id = n.getAttribute('data-testid');
      const aria = n.getAttribute('aria-label');
      const text = (n as HTMLElement).innerText?.replace(/\s+/g, ' ').trim();
      return (aria || text || id || tag.toLowerCase()).slice(0, 60) + (id && (aria || text) ? ` [${id.slice(0, 40)}]` : '');
    }
  }
  return '';
}

let installed = false;
/** Remember the last control pressed, so an account sheet can say what opened it. */
export function installPressTracking(): void {
  if (installed || Platform.OS !== 'web' || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener(
    'pointerdown',
    (e) => {
      try {
        const label = labelOf(e.target as Element | null);
        if (label) lastPress = { label, at: Date.now() };
      } catch {
        // never break a press
      }
    },
    true,
  );
}

/** The control pressed in the last few seconds, or '' (a sheet that opened on its own). */
export function recentPress(withinMs = 4000): string {
  return lastPress && Date.now() - lastPress.at < withinMs ? lastPress.label : '';
}

// --- where the open sheet came from --------------------------------------------------------------
let origin: { page: string; button: string } = { page: '', button: '' };
export function setSheetOrigin(o: { page: string; button: string }): void {
  origin = o;
}
/** The page and button that opened the account sheet now on screen. */
export function sheetOrigin(): { page: string; button: string } {
  return origin;
}
