/**
 * First-party in-app analytics emitter (michi-maker side).
 *
 * A tiny, fire-and-forget `track()` plus in-memory session management. Everything here is
 * best-effort and swallows its own errors: analytics must NEVER block the UI or throw into the
 * app. When Supabase isn't configured, or no auth user exists yet, events are skipped gracefully.
 *
 * The database contract (see supabase/migrations/20260805100000_analytics_events.sql):
 *   - `analytics_sessions` — one row per app-open. RLS: own insert/select/update.
 *   - `analytics_events`   — append-only. RLS: own insert/select. `user_id` and `ts` default
 *     server-side (auth.uid() / now()), so the client sends only { app, name, props, session_id }.
 *
 * NO PII: only ids and counts belong in props — never emails, tokens, or full card lists.
 */
import Constants from 'expo-constants';
import { AppState, type AppStateStatus, Dimensions, Platform } from 'react-native';

import type { PromptId, PromptSurface } from '@/data/prompts';
import { supabasePublishableKey, supabaseUrl } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import type { Json } from '@/types/database';
import { readAuthHop } from '@/lib/authHop';
import { DEV_MODE } from '@/lib/devMode';
import { redditFirstCardPlaced, redditSignUp } from '@/lib/redditPixel';
import { markCardPlaced } from './cardPlaced';
import { classifySendError } from '@/lib/saveErrorTracking';
import { browserOf, osOf } from '@/lib/glitchShape';

/** This app always reports as 'michi' (tcgscan-app shares the same tables under 'tcgscan'). */
const APP = 'michi' as const;

/** Throttle window for opportunistic session `last_seen_at` touches. */
const LAST_SEEN_THROTTLE_MS = 60_000;

/**
 * Web-only: where the active session is persisted across full page loads, so a browser reload
 * reuses the same session instead of minting a new row (native keeps the in-memory session, which
 * already survives because the RN process persists).
 */
const SESSION_STORAGE_KEY = 'mm_analytics_session';
/** Reuse a persisted web session only if its last activity was within this idle window. */
const IDLE_MS = 30 * 60 * 1000;

/** Shape of the persisted web session entry. `code` carries the landing campaign code across a
 *  reload so a signup after a refresh still attributes (see CAMPAIGN_PARAMS below). */
type StoredSession = { id: string; userId: string; lastSeen: number; code?: string };

/**
 * Durable device id (see ../tcgscan repo root: ANALYTICS-GUEST-DEVICE-ID.md). A RANDOM, OPAQUE
 * UUID minted once on first use and never regenerated — deliberately derived from nothing about
 * the device (no hardware, IP, or UA), so it is a coincidence key, not a fingerprint. It survives
 * reloads, sign-outs and guest upgrades; it dies only with the storage that holds it (cleared
 * site data / reinstall), which is exactly the churn it exists to measure. Web: localStorage —
 * NOT sessionStorage, which dies with the tab. Native: AsyncStorage. Distinct from StoredSession
 * by design: never expires, never scoped to a userId, never cleared on sign-out or in endSession.
 */
const DEVICE_STORAGE_KEY = 'mm_analytics_device';

/** Resolved device id: undefined = not yet resolved, null = storage unavailable. */
let deviceId: string | null | undefined;

/** A v4 UUID. crypto.randomUUID is absent on Hermes; fall back to getRandomValues, then
 *  Math.random — this is a coincidence key, not a security boundary. */
function uuidv4(): string {
  const c = globalThis.crypto as
    | { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array }
    | undefined;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  if (typeof c?.getRandomValues === 'function') c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // variant
  const h = [...b].map((x) => x.toString(16).padStart(2, '0'));
  return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h
    .slice(8, 10)
    .join('')}-${h.slice(10, 16).join('')}`;
}

/** Read-or-mint the device id. Returns null when storage is unavailable — a storage failure must
 *  never cost the session row. Never throws. */
async function getDeviceId(): Promise<string | null> {
  if (deviceId !== undefined) return deviceId;
  try {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || typeof localStorage === 'undefined') return (deviceId = null);
      const existing = localStorage.getItem(DEVICE_STORAGE_KEY);
      if (existing) return (deviceId = existing);
      const minted = uuidv4();
      localStorage.setItem(DEVICE_STORAGE_KEY, minted);
      return (deviceId = minted);
    }
    const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
    const existing = await AsyncStorage.getItem(DEVICE_STORAGE_KEY);
    if (existing) return (deviceId = existing);
    const minted = uuidv4();
    await AsyncStorage.setItem(DEVICE_STORAGE_KEY, minted);
    return (deviceId = minted);
  } catch {
    return (deviceId = null);
  }
}

/**
 * Print/QR campaign attribution (the analytics studio's
 * requests/2026-08-14-print-campaign-attribution.md). STRICT allowlist: only these self-chosen
 * params ever reach the database, so an arbitrary third-party parameter can never ride in. This
 * is the narrow campaign-code carve-out — general referrer capture stays deferred
 * (config/events.json → gaps.referrer in the studio).
 */
// utm_content (the subreddit) and utm_term (the ad name) added 2026-10-30 for the Reddit lane: audience and
// creative stop being one question. Free text, capped at 64 chars below like the rest; the code shape
// check stays on `code` only.
// rdt_cid (2026-10-30): the click id Reddit appends to an ad's landing URL. Kept with the campaign so
// the server-side SignUp (lib/redditCapi, the reddit-capi function) can hand it back to Reddit and
// the conversion attributes to the click. Longer than our codes, hence its own cap below.
const CAMPAIGN_PARAMS = ['code', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'rdt_cid'] as const;
const PARAM_MAX: Partial<Record<(typeof CAMPAIGN_PARAMS)[number], number>> = { rdt_cid: 128 };
/**
 * What a campaign code looks like: our own short labels (oakland_cardshow, rd_lidi_image). Anything
 * else on `?code=` is NOT ours - the OAuth provider returns to `/auth-callback?code=<uuid>` and that
 * UUID was being recorded as a campaign (about 400 of them by 2026-10-29, each a single-use token
 * the analytics table had no business holding). Dashes are the tell; our codes never have one.
 */
const CAMPAIGN_CODE = /^[a-z0-9_]{1,64}$/i;

/**
 * Parsed ONCE at module load (web only): the only moment the URL is guaranteed to still be the
 * printed URL — expo-router strips the query from usePathname(), and by the first page.view the
 * SPA may already have navigated. `suffix` is the sanitized query for landing_route; `code` rides
 * on account.created.
 */
const urlCampaign = (() => {
  try {
    if (typeof window === 'undefined' || !window.location?.search) return null;
    const q = new URLSearchParams(window.location.search);
    const kept = new URLSearchParams();
    for (const k of CAMPAIGN_PARAMS) {
      const v = q.get(k);
      if (!v || v.length > (PARAM_MAX[k] ?? 64)) continue; // printed codes are short; anything huge is not ours
      if (k === 'code' && !CAMPAIGN_CODE.test(v)) continue; // an OAuth code, not a campaign
      kept.append(k, v);
    }
    // The page that linked here, as the browser reports it (empty for a typed URL, a bookmark, most
    // apps, and any site that sends Referrer-Policy: no-referrer). Trimmed CLIENT-SIDE to origin +
    // pathname so another site's query string can never carry its parameters into our database; a
    // same-origin referrer is our own navigation or a reload, not an arrival, and is dropped. Turned
    // on 2026-10-29 (owner), with the privacy page updated in the same change.
    const referrer = (() => {
      try {
        const r = document.referrer;
        if (!r) return null;
        const u = new URL(r);
        if (u.origin === window.location.origin) return null;
        return `${u.origin}${u.pathname}`.slice(0, 200);
      } catch {
        return null;
      }
    })();
    const s = kept.toString();
    if (!s && !referrer) return null;
    return { suffix: s ? `?${s}` : '', code: kept.get('code'), params: Object.fromEntries(kept), referrer };
  } catch {
    return null; // never throw at module load
  }
})();

/**
 * THE OTHER HALF OF A SIGN-IN ROUND TRIP (lib/authHop). The page that comes back from Google is a
 * fresh module load at /auth-callback?code=<token>: no campaign in the URL, and when the provider
 * minted a new user, a new uid and a new session too. The tap left a note; this load adopts its
 * campaign as the landing campaign and stamps the guest's uid and session on session.start and
 * account.created as from_uid / from_session, so the studio can stitch the halves
 * (analytics-studio, 2026-10-29: three Reddit sign-ups, zero attributable).
 */
const hop = (() => {
  try {
    return typeof window === 'undefined' ? null : readAuthHop();
  } catch {
    return null;
  }
})();
// The hop wins whenever the URL carried no campaign params. The return page is
// /auth-callback?code=<token> with the provider as referrer, so the URL parse above is NOT null (a
// referrer, no params) and `urlCampaign ?? hop` starved the hop: the first two server-side Reddit
// SignUps went out without their click id (analytics-studio, 2026-10-30).
const landingCampaign = (() => {
  if (urlCampaign && Object.keys(urlCampaign.params).length) return urlCampaign;
  if (hop && (Object.keys(hop.params).length || hop.referrer)) {
    return {
      suffix: Object.keys(hop.params).length ? `?${new URLSearchParams(hop.params).toString()}` : '',
      code: hop.params.code ?? null,
      params: hop.params,
      referrer: hop.referrer,
    };
  }
  return urlCampaign;
})();

/** The guest uid and session that tapped the provider, when this page load is their return. */
export function hopOrigin(): Readonly<Record<string, string>> {
  return {
    ...(hop?.uid ? { from_uid: hop.uid } : {}),
    ...(hop?.sessionId ? { from_session: hop.sessionId } : {}),
  };
}

/** What the tap should carry across the round trip: this page load's campaign, referrer and session. */
export function hopPayload(): { params: Record<string, string>; referrer: string | null; sessionId: string | null } {
  return { params: { ...(landingCampaign?.params ?? {}) }, referrer: landingCampaign?.referrer ?? null, sessionId };
}

/** The campaign code a signup attributes to: this page load's landing code, or one persisted with
 *  the reused web session (a reload loses the query string but must not lose the attribution). */
let campaignCode: string | null = landingCampaign?.code ?? null;

/**
 * The allowlisted campaign query THIS page load arrived with (web only; null when untagged). Read by
 * lib/landing to route a paid/social arrival past the marketing page, and stamped on session.start,
 * landing.skip and landing.cta so the studio can group a visit by source without parsing landing_route.
 */
export function landingCampaignParams(): Readonly<Record<string, string>> | null {
  return landingCampaign?.params ?? null;
}

/** The current auth identity, mirrored from the auth store via resetSessionUser(). */
let cachedUser: { id: string; isGuest: boolean } | null = null;
/** Has ANY identity ever been cached this page load? Distinguishes "signed out" (wipe the
 *  buffer) from "bootstrap settled before the guest was minted" (keep it — see resetSessionUser). */
let everHadIdentity = false;

/**
 * Events that arrived before the identity did. supabase-js can hold a valid session for seconds
 * before the auth store calls resetSessionUser(), and track() used to DROP everything in that
 * window silently — which is how a real trial.start never reached the stream. Buffer instead, then
 * flush in resetSessionUser() with each event's original time. Bounded; oldest dropped on overflow.
 */
const PENDING_MAX = 20;
let pending: { name: string; props?: Record<string, unknown>; at: string }[] = [];
/** Events dropped on overflow since the last flush — surfaced once in dev so the loss isn't silent. */
let droppedPending = 0;

/** The active app-open session row id, created lazily on first use. */
let sessionId: string | null = null;
/** In-flight session creation, so concurrent tracks share one insert. */
let starting: Promise<string | null> | null = null;
/** Timestamp (ms) of the last `last_seen_at` write, for throttling. */
let lastSeenAt = 0;
/** Have we already recorded this session's landing_route (its first page.view)? Once per session. */
let landingRouteRecorded = false;
/** Cached access token for the web `pagehide` keepalive PATCH (a supabase-js call is often
 *  cancelled during unload). Refreshed on every auth change; null when signed out / unknown. */
let accessToken: string | null = null;
/** Whether the app-lifecycle listeners (visibility/pagehide on web, AppState on native) are bound. */
let listenersBound = false;
/** Teardown for the web listeners; null when unbound or off web. */
let webUnbind: (() => void) | null = null;
/** Native AppState subscription; null when unbound or off native. */
let appStateSub: { remove: () => void } | null = null;

/**
 * PAGE.LEAVE: HOW LONG THE PAGE WAS ON SCREEN (analytics-studio work order, 2026-11-05). 241 of
 * 368 paid arrivals fired nothing after page.view, and the stream could not tell stared-then-left
 * from bounced. One row per SPAN of a page.view: the span opens at the page.view (or when the tab
 * comes back to the front after a hidden fire) and closes when the tab is hidden, the document is
 * unloaded, or the app navigates to another route. A session that tabs away twice has two rows
 * and the lane sums them.
 *   route       the page.view's route, as RouteTracker recorded it
 *   dwell_ms    wall time since the span opened (capped at four hours)
 *   visible_ms  of that, the time the document was visible (capped the same)
 *   via         'hidden' | 'pagehide' | 'route'
 * Hidden and unload rides a keepalive POST, like the other unload beacons here, because an
 * ordinary insert is cancelled as the document goes away. No URL, no referrer: session.start has
 * those. Nothing extra on the row; user_id and ts are the server's.
 */
const DWELL_CAP_MS = 4 * 60 * 60 * 1000;
let dwell: { route: string; spanStart: number; visibleSince: number | null; hiddenFiredAt: number } | null = null;

function documentVisible(): boolean {
  try {
    return Platform.OS !== 'web' || typeof document === 'undefined' || document.visibilityState !== 'hidden';
  } catch {
    return true;
  }
}

/** RouteTracker, just before each page.view: the previous page's span closes ('route'), the new one opens. */
export function notePageView(route: string): void {
  try {
    if (dwell) leavePage('route');
    const now = Date.now();
    dwell = { route, spanStart: now, visibleSince: documentVisible() ? now : null, hiddenFiredAt: 0 };
  } catch {
    // swallow
  }
}

/** The tab is back in front: a new span, so the next hide reports only the time since now. */
function resumeDwell(): void {
  try {
    if (!dwell || dwell.visibleSince != null) return;
    const now = Date.now();
    if (dwell.hiddenFiredAt) dwell.spanStart = now;
    dwell.visibleSince = now;
  } catch {
    // swallow
  }
}

function leavePage(via: 'hidden' | 'pagehide' | 'route'): void {
  try {
    const d = dwell;
    if (!d) return;
    const now = Date.now();
    // A span already closed by a hidden fire is not reported again by the pagehide that follows
    // it on a tab close, nor by a second hidden while still hidden.
    if (via !== 'route' && d.visibleSince == null) {
      if (via === 'pagehide') dwell = null;
      return;
    }
    const visible = d.visibleSince != null ? now - d.visibleSince : 0;
    const props = {
      route: d.route,
      dwell_ms: Math.min(DWELL_CAP_MS, Math.max(0, now - d.spanStart)),
      visible_ms: Math.min(DWELL_CAP_MS, Math.max(0, visible)),
      via,
    };
    if (via === 'route') {
      dwell = null;
      // The hidden fire a moment ago already said it (a tab hidden, then the app routed away).
      if (d.hiddenFiredAt && now - d.hiddenFiredAt < 1000) return;
      track('page.leave', props);
      return;
    }
    d.visibleSince = null;
    d.hiddenFiredAt = now;
    if (via === 'pagehide') dwell = null;
    beaconEvent('page.leave', props);
  } catch {
    // swallow — this runs inside lifecycle handlers
  }
}

/**
 * One event on a keepalive POST, for the moments an ordinary insert is cancelled (the document
 * going away). Falls back to track() off the web or before the session and token exist, where the
 * ordinary path is fine or buffers.
 */
function beaconEvent(name: string, props: Record<string, unknown>): void {
  try {
    if (Platform.OS !== 'web' || typeof fetch !== 'function' || !supabaseUrl || !supabasePublishableKey || !accessToken || !sessionId) {
      track(name, props);
      return;
    }
    void fetch(`${supabaseUrl}/rest/v1/analytics_events`, {
      method: 'POST',
      keepalive: true,
      headers: {
        apikey: supabasePublishableKey,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify([{ app: APP, name, props: (DEV_MODE ? { ...props, dev: true } : props) as Json, session_id: sessionId }]),
    }).catch(() => {
      // swallow — best effort on unload
    });
  } catch {
    // swallow
  }
}

/** Is this Supabase user an anonymous guest? Prefer the flag, fall back to the missing email. */
function guestOf(user: { is_anonymous?: boolean; email?: string | null }): boolean {
  return user.is_anonymous ?? !user.email;
}

/** Web sessionStorage, or null when unavailable (native, SSR prerender, or a privacy mode that
 *  throws on access). All persistence helpers below no-op when this returns null. Never throws. */
function webStore(): Storage | null {
  try {
    if (typeof window !== 'undefined' && typeof sessionStorage !== 'undefined') return sessionStorage;
  } catch {
    // access itself can throw under strict privacy settings — treat as unavailable
  }
  return null;
}

/** Read the persisted web session, or null if absent/unavailable/malformed. Never throws. */
function readStoredSession(): StoredSession | null {
  const store = webStore();
  if (!store) return null;
  try {
    const raw = store.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    if (
      parsed &&
      typeof parsed.id === 'string' &&
      typeof parsed.userId === 'string' &&
      typeof parsed.lastSeen === 'number'
    ) {
      return parsed;
    }
  } catch {
    // ignore malformed / unreadable entries
  }
  return null;
}

/** Persist the web session entry. No-op off web. Never throws. */
function writeStoredSession(entry: StoredSession): void {
  const store = webStore();
  if (!store) return;
  try {
    store.setItem(SESSION_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // swallow — never throw out of analytics
  }
}

/** Forget the persisted web session (sign-out, or a different user in the same tab). Never throws. */
function clearStoredSession(): void {
  const store = webStore();
  if (!store) return;
  try {
    store.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // swallow
  }
}

/** Bump `lastSeen` on the persisted web session so the reload-reuse window tracks real activity. */
function touchStoredSession(): void {
  const entry = readStoredSession();
  if (!entry) return;
  writeStoredSession({ ...entry, lastSeen: Date.now() });
}

/**
 * Create the session row for the current user (once). Returns its id, or null if it can't be
 * made (no backend, no user, or the insert failed). Never throws.
 */
async function ensureSession(): Promise<string | null> {
  if (!supabase || !cachedUser) return null;
  if (sessionId) return sessionId;
  if (starting) return starting;

  const user = cachedUser;
  starting = (async () => {
    try {
      // Web reload-reuse: if a persisted session belongs to this same user and was active within
      // the idle window, adopt it rather than minting a new row. A page refresh keeps ONE session
      // (and does NOT re-emit session.start). Native never has a stored entry, so it falls through.
      const stored = readStoredSession();
      if (stored && stored.userId === user.id && Date.now() - stored.lastSeen < IDLE_MS) {
        sessionId = stored.id;
        // A fresh landing code wins; else inherit the one persisted with the session, so a signup
        // after a reload still attributes to the QR scan that started the visit.
        campaignCode = landingCampaign?.code ?? stored.code ?? null;
        writeStoredSession({ ...stored, lastSeen: Date.now(), ...(campaignCode ? { code: campaignCode } : {}) });
        bindLifecycleListeners(); // flush last_seen_at when this reused session's app goes away
        return sessionId;
      }

      // app_version is a nice-to-have; omit the key entirely when Constants doesn't expose it.
      const appVersion = Constants.expoConfig?.version;
      const { data, error } = await supabase!
        .from('analytics_sessions')
        .insert({
          app: APP,
          is_guest: user.isGuest,
          platform: Platform.OS,
          // Session-level, set on insert only (never on the reuse path — the row already has it).
          device_id: await getDeviceId(),
          ...(appVersion ? { app_version: appVersion } : {}),
        })
        .select('id')
        .single();
      if (error || !data) return null;
      sessionId = data.id;
      landingRouteRecorded = false; // a brand-new session captures its own first page.view
      // Persist so a web reload reuses this session (no-op on native), carrying the campaign code.
      writeStoredSession({
        id: sessionId,
        userId: user.id,
        lastSeen: Date.now(),
        ...(campaignCode ? { code: campaignCode } : {}),
      });
      bindLifecycleListeners(); // flush last_seen_at when this session's app goes away
      // The emitter owns session.start now: emit it EXACTLY ONCE, here, when a brand-new session
      // row is created (never on reuse). Insert directly rather than via track(), which would
      // recurse back through ensureSession.
      try {
        await supabase!
          .from('analytics_events')
          .insert({
            app: APP,
            name: 'session.start',
            // The campaign params ride on session.start too (web only, allowlisted - see CAMPAIGN_PARAMS)
            // so a paid arrival is one filter on the events table, not a parse of landing_route.
            props: {
              is_guest: user.isGuest,
              ...(DEV_MODE ? { dev: true } : {}),
              // The window at session start (analytics-studio, 2026-10-29): only walkthrough.shown
              // carried a width, so phone versus desk was known for the sessions that saw it alone.
              viewport_w: Math.round(Dimensions.get('window').width),
              viewport_h: Math.round(Dimensions.get('window').height),
              // MIC-128: the browser and OS families, so a "glitching" report can be matched to a browser without
              // asking. Families and major versions only, never the user agent string (glitchShape.ts).
              ...browserFacts(),
              ...(landingCampaign?.params ?? {}),
              ...(landingCampaign?.referrer ? { referrer: landingCampaign.referrer } : {}),
              ...hopOrigin(),
            } as Json,
            session_id: sessionId,
          });
      } catch {
        // swallow — a missed session.start must never surface
      }
      return sessionId;
    } catch {
      return null;
    } finally {
      starting = null;
    }
  })();
  return starting;
}

/** Web: the browser and OS families for session.start. Empty off web and on any failure. */
function browserFacts(): { browser?: string; os?: string } {
  try {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined') return {};
    const ua = navigator.userAgent ?? '';
    return { browser: browserOf(ua), os: osOf(ua, navigator.maxTouchPoints ?? 0) };
  } catch {
    return {};
  }
}

/** Best-effort, throttled `last_seen_at` bump so a session's tail reflects real activity. */
async function touchSession(id: string): Promise<void> {
  if (!supabase) return;
  const now = Date.now();
  if (now - lastSeenAt < LAST_SEEN_THROTTLE_MS) return;
  lastSeenAt = now;
  touchStoredSession(); // keep the web reload-reuse window fresh (no-op on native)
  try {
    await supabase.from('analytics_sessions').update({ last_seen_at: new Date().toISOString() }).eq('id', id);
  } catch {
    // swallow — a missed heartbeat is harmless
  }
}

/**
 * Cache the current access token for the `pagehide` keepalive PATCH. Refreshed on every auth
 * change (resetSessionUser). Fire-and-forget; never throws.
 */
function refreshAccessToken(): void {
  try {
    void supabase?.auth
      .getSession()
      .then(({ data }) => {
        accessToken = data.session?.access_token ?? null;
      })
      .catch(() => {
        // swallow — a stale/absent token just means the beacon falls back to the client call
      });
  } catch {
    // swallow
  }
}

/**
 * Force `last_seen_at = now` for the live session, bypassing LAST_SEEN_THROTTLE_MS. No-op when
 * there's no session or backend. Fire-and-forget; never throws. Called when the app goes away
 * (tab hidden / native background) so a session's tail reflects real time-in-app, not the last
 * tracked action.
 */
export function flushLastSeen(): void {
  try {
    const id = sessionId;
    if (!supabase || !id) return;
    lastSeenAt = Date.now(); // count as a heartbeat so a following throttled touch doesn't double-write
    touchStoredSession(); // keep the web reload-reuse window fresh (no-op on native)
    // MUST be awaited, even though we discard the result. A PostgrestFilterBuilder is a lazy
    // thenable: it only issues its HTTP request when something calls .then(). `void builder`
    // never does, so the write silently never happens. See recordLandingRoute for the bug this
    // caused there.
    void (async () => {
      try {
        await supabase!.from('analytics_sessions').update({ last_seen_at: new Date().toISOString() }).eq('id', id);
      } catch {
        // swallow — a missed flush is harmless
      }
    })();
  } catch {
    // swallow — a missed flush is harmless
  }
}

/**
 * `pagehide`-only flush. A normal supabase-js call is usually cancelled as the page unloads, so
 * prefer a keepalive fetch straight at PostgREST with the cached access token; fall back to the
 * client call when no token (or no fetch) is available. Never throws.
 */
function flushLastSeenBeacon(): void {
  try {
    const id = sessionId;
    if (!id) return;
    if (typeof fetch === 'function' && supabaseUrl && supabasePublishableKey && accessToken) {
      void fetch(`${supabaseUrl}/rest/v1/analytics_sessions?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        keepalive: true,
        headers: {
          apikey: supabasePublishableKey,
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({ last_seen_at: new Date().toISOString() }),
      }).catch(() => {
        // swallow — best effort on unload
      });
      return;
    }
    // No cached token / no fetch: the client call may still be cancelled, but it's the best we have.
    flushLastSeen();
  } catch {
    // swallow — never throw out of an unload handler
  }
}

/**
 * Record this session's landing_route from its FIRST page.view, exactly once. The `.is(null)`
 * filter makes it idempotent across a web reload (which reuses the row) so it never overwrites the
 * real entry point. Fire-and-forget; never throws.
 *
 * The update MUST be awaited even though nothing reads the result. supabase-js returns a
 * PostgrestFilterBuilder, which is a LAZY thenable — it only issues its HTTP request when
 * something calls .then() on it. `void builder` builds the query and drops it on the floor, so
 * the request is never sent and nothing errors, because there is nothing to error. That is
 * exactly what happened: landing_route was null on all 91 sessions while last_seen_at (written
 * through an awaited call in touchSession) updated normally.
 *
 * The flag is set BEFORE the await deliberately, so two page.views racing on the same tick
 * cannot both fire. A lost write here is preferable to overwriting a real entry point.
 */
function recordLandingRoute(id: string, route: unknown): void {
  if (landingRouteRecorded) return;
  if (typeof route !== 'string' || !route) return;
  landingRouteRecorded = true;
  // The landing URL's allowlisted campaign query (if any) rides into landing_route, so a printed
  // QR scan is distinguishable from someone typing the URL. No params → no suffix, unchanged.
  const landing = landingCampaign ? `${route}${landingCampaign.suffix}` : route;
  void (async () => {
    try {
      await supabase?.from('analytics_sessions').update({ landing_route: landing }).eq('id', id).is('landing_route', null);
    } catch {
      // swallow — a missed landing route is harmless
    }
  })();
}

/**
 * Bind the app-lifecycle listeners that flush `last_seen_at` when the app goes away. Web gets
 * `visibilitychange` (the reliable one mobile browsers fire before freezing a tab) plus `pagehide`
 * (best-effort on real navigation away); native gets AppState background/inactive. Bound once when
 * the session is created, torn down in endSession(). Guarded and never throws.
 */
function bindLifecycleListeners(): void {
  if (listenersBound) return;
  try {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;
      const onVisibility = () => {
        try {
          if (document.visibilityState === 'hidden') {
            flushLastSeen();
            leavePage('hidden');
          } else {
            resumeDwell();
          }
        } catch {
          // swallow — a listener must never throw
        }
      };
      const onPageHide = () => {
        try {
          // Prompts first: the session PATCH and this POST both ride keepalive, and an open dialog
          // is the thing that has no other chance to be recorded.
          abandonOpenPromptsBeacon();
          flushLastSeenBeacon();
          leavePage('pagehide');
        } catch {
          // swallow
        }
      };
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('pagehide', onPageHide);
      webUnbind = () => {
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('pagehide', onPageHide);
      };
      listenersBound = true;
    } else {
      appStateSub = AppState.addEventListener('change', (state: AppStateStatus) => {
        try {
          if (state === 'background' || state === 'inactive') {
            flushLastSeen();
            leavePage('hidden');
          } else if (state === 'active') {
            resumeDwell();
          }
        } catch {
          // swallow — a listener must never throw
        }
      });
      listenersBound = true;
    }
  } catch {
    // swallow — a failed bind must never surface
  }
}

/** Remove the lifecycle listeners bound by bindLifecycleListeners(). Never throws. */
function unbindLifecycleListeners(): void {
  try {
    webUnbind?.();
  } catch {
    // swallow
  }
  try {
    appStateSub?.remove();
  } catch {
    // swallow
  }
  webUnbind = null;
  appStateSub = null;
  listenersBound = false;
}

/**
 * Record an event. Fire-and-forget: returns immediately, does the work on a floating promise,
 * and swallows every error. Skips silently when there's no backend or no auth user yet.
 */
export function track(name: string, props?: Record<string, unknown>): void {
  try {
    // The holiday offer waits for the visitor's first card (lib/cardPlaced, MIC-119).
    if (name === 'card.add' && props?.kind !== 'seed') markCardPlaced();
    // REDDIT PIXEL CONVERSIONS ride the same call as the analytics event, so the studio's
    // account.created and Reddit's SignUp are one moment (src/lib/redditPixel.ts lists what the
    // page sends). SignUp: account.created, conversionId = the uid. ViewContent: the first card
    // placed on this page load. No-ops without EXPO_PUBLIC_REDDIT_PIXEL_ID or off the web.
    // Dev mode (lib/devMode, MIC-017) is the owner testing: never a conversion Reddit should see.
    if (DEV_MODE) {
      // no pixel
    } else if (name === 'account.created') redditSignUp(cachedUser?.id);
    else if (name === 'card.add' && props?.kind !== 'swap' && props?.kind !== 'seed') redditFirstCardPlaced();
    if (!supabase) return;
    if (!cachedUser) {
      // No identity yet. Buffer rather than drop (the trial.start hole), keeping the real time so a
      // later flush can't reorder the funnel by stamping everything now().
      pending.push({ name, props, at: new Date().toISOString() });
      if (pending.length > PENDING_MAX) {
        pending.shift();
        droppedPending += 1;
        if (__DEV__) console.warn(`[analytics] event buffer full, dropped oldest (${droppedPending} since last flush)`);
      }
      return;
    }
    emit(name, props);
  } catch {
    // swallow — even the synchronous setup must not throw
  }
}

/**
 * Where a gate was shown. A FIXED enum, never free text and never a route string — the studio
 * segments on it, so a new value is a deliberate contract change. Deliberately the union across
 * BOTH apps (michi uses the binder surfaces, tcgscan the collection/scan ones) so the two
 * emitters stay the near-identical mirrors AGENTS.md requires. Values shared with TrialCta's
 * `surface` ('plans', 'print_gate') must keep spelling exactly, or the funnel stops joining.
 */
/**
 * HOW A CARD GOT INTO A POCKET, on card.add (owner, 2026-10-22: "how is @cardorg making binders?"
 * could only be answered from the slots table, because every path said source:'manual'). A FIXED
 * enum, never free text. The browse_* values are read from the kit's browseState at pick time,
 * since CatalogBrowser has no onSearch/onSetChange callbacks: a non-empty query is a search, a set
 * or series without a query is set browsing, a similar seed or a theme frame are their own paths.
 *   pocket         placed into a pocket by a path that did not say (the old behaviour)
 *   browse_*       the pocket picker: all (no filter), set, search, similar, theme
 *   multi          the picker's multi-select, or Add to another binder from the selection bar
 *   collection     a batch add from the user's own collection
 *   add_to_binder  "Add to binder" from outside the editor (home, browse, a card page)
 *   fill           Auto fill or Complete page
 *   vunion         a V-UNION placed as four pieces
 *   duplicate      Duplicate pocket(s)
 *   seed           the three themed cards a tagged ad arrival's binder is born with (data/seedPages);
 *                  always kind:'seed', never counted as a placement
 */
export type CardAddVia =
  | 'pocket'
  | 'browse_all'
  | 'browse_set'
  | 'browse_search'
  | 'browse_similar'
  | 'browse_theme'
  | 'multi'
  | 'collection'
  | 'add_to_binder'
  | 'fill'
  | 'vunion'
  | 'duplicate'
  | 'seed';

export type CapSurface =
  | 'home'
  | 'browse'
  | 'my_binders'
  | 'binder_editor'
  | 'build_wizard'
  | 'slice_studio'
  | 'print_gate'
  /** MIC-017: the hand's Suggest sheet once a free account's ideas are spent (option C). */
  | 'suggest_gate'
  | 'plans'
  | 'collection_list'
  | 'add_to_collection'
  | 'scan_quota'
  /** A cap met during a live scan / auto-add run, as opposed to the manual add sheet. */
  | 'scan'
  /** The server refused an attempt, as opposed to the client warning someone they're at the cap.
   *  Kept distinct so the two can never double-count one impression. */
  | 'scan_quota_refused';

/**
 * A cap-gate impression: the moment a plan limit was actually SHOWN to the user, not merely
 * computed. Hitting a wall is the highest-intent moment the product has, and it was the one moment
 * the stream could not see (ANALYTICS-CAP-GATES.md).
 *
 * `limit` MUST be the tier_caps limit_key verbatim ('binders', 'pagesPerBinder', 'artUploads', …)
 * — the studio joins on it directly, and a prettier name means a lookup table that will drift.
 * `surface` is a fixed enum chosen at the call site (see CapSurface), never a route string; where a
 * gate also renders TrialCta, pass the SAME string so the gate→offer→trial funnel is a join.
 *
 * `tier` is stamped HERE, at the moment of the gate, rather than inferred later: tier is read from
 * the entitlements ledger as of now, so a user who upgrades next week would be retro-labelled and
 * their guest-era gate would silently move funnels.
 */
export function trackCapGate(input: {
  limit: string;
  surface: CapSurface;
  tier: string;
  /** Their count at the moment of the gate. */
  used: number;
  /** The limit they hit. */
  cap: number;
  /**
   * How it was shown. A wall opens a dialog on its first hit of the day and toasts after that
   * (src/lib/capPromptPacing.ts), and the two are not the same impression: one stops the user and
   * one can be missed entirely. Without this the change that introduced the dialog could never be
   * judged. Absent on events recorded before 2026-08-27.
   *
   * `inline` is the third and quietest: a note that appears inside a sheet the user already had
   * open (the build wizard), which nobody had to be interrupted to see and nobody can miss either.
   * It is neither of the other two and must not be pooled with them.
   */
  as?: 'dialog' | 'toast' | 'inline';
  /**
   * Whether the person behind the wall had an account. A guest gate draws SignInPerk and a member
   * gate draws CapGateOffer — two different walls, with two different next steps, that until now
   * landed in the stream as one event. `tier` does carry 'guest', but only because the guest tier
   * happens to be named that; this states it rather than leaving the studio to infer it from a
   * tier string that is free to be renamed.
   */
  is_guest?: boolean;
  /**
   * What the impression actually put in front of them, which is NOT derivable from the other props:
   * the same wall shows the trial to an eligible member, the plans note to one who has used it, and
   * the sign-in offer to a guest. Without this, "gates that led nowhere" and "gates that offered the
   * trial and were ignored" are the same row.
   *
   *   trial   — CapGateOffer rendered TrialCta (and so also emitted pro.offer_shown)
   *   upgrade — CapGateOffer fell through to UpgradePerk (used / ineligible / checkout closed)
   *   signin  — a guest, so SignInPerk: the free account is what lifts their cap, not a plan
   *   toast   — paced down to a toast, which carries its own button and no offer
   */
  offer?: 'trial' | 'upgrade' | 'signin' | 'toast';
}): void {
  track('cap.gate_shown', { ...input, used: capCount(input.used), cap: capCount(input.cap) });
}

/**
 * The user backed out of a gate without acting. Pairs with trackCapGate on {limit, surface}.
 *
 * `via` is the point of the object form: "Not now" is a decision and the X is closer to one, but a
 * dialog left behind by navigating away is not an answer at all, and counting the three together
 * would read as a refusal rate that is partly just people leaving. Only a dialog can be dismissed —
 * a toast fades on its own and nobody can tell whether it was read — so this never fires for one,
 * and a dismissal rate must be taken over `cap.gate_shown` where `as = 'dialog'`, not over all.
 */
export function trackCapGateDismissed(input: {
  limit: string;
  surface: CapSurface;
  via: 'not_now' | 'close' | 'navigate';
}): void {
  track('cap.gate_dismissed', input);
}

/**
 * Counts are Infinity for an unlimited tier (and for every tier when LIMITS_ENFORCED is off).
 * JSON.stringify(Infinity) is `null`, which would land in props indistinguishable from "not
 * captured" — so unlimited becomes an explicit -1 sentinel. In practice a gate cannot fire on an
 * unlimited cap; this exists so a future one can't silently write nulls.
 */
function capCount(n: number): number {
  return Number.isFinite(n) ? n : -1;
}

/**
 * The uninvited prompts (src/data/prompts.ts), from the moment one opens to whatever came back.
 *
 * WHAT THIS REPLACES. Each prompt used to record itself on the profile: a `*_prompt_at` for "seen"
 * and its own acceptance stamp for "accepted". That answered two questions and could not answer the
 * one that decides whether a prompt is worth showing — a dialog closed with the X and one closed by
 * navigating away both wrote nothing, so a decline was indistinguishable from a departure. The fix
 * prompts.ts proposed was a `prompt_events` table; this is the same record in the stream we already
 * have, with no migration and no second place to look. The profile stamps STAY: they are what the
 * cadence reads, they must survive a dropped event, and they are the consent record. This is
 * measurement, and the two are allowed to disagree — an event lost to a closed tab is a lost row,
 * not a re-ask.
 *
 * ONE SHOWN, ONE ANSWERED, always paired. A prompt that opens and is never answered is the abandon
 * case and emits both, with response 'abandoned' — a shown with no answer would otherwise be
 * indistinguishable from an event that simply failed to send.
 *
 * GUESTS NEVER APPEAR HERE, because no prompt is due for one (they have no profile to record on).
 */
/**
 * Where a prompt was seen. The screen surfaces from prompts.ts, plus `app` for the one that is
 * mounted at the root layout rather than on a screen (the avatar consent offer, which is a
 * correction owed to an account and follows it everywhere). Kept as its own alias rather than
 * widened into PromptSurface: `app` is not somewhere a prompt can be ROUTED to, so it has no
 * business in the type duePrompts() filters on.
 */
export type PromptEventSurface = PromptSurface | 'app';

/**
 * Prompts currently ON SCREEN, so a page that goes away can still say so.
 *
 * The abandon path used to be a React unmount cleanup alone, and an unmount cleanup DOES NOT RUN
 * when a tab is closed — so closing the tab on an open dialog left a `prompt.shown` with no partner
 * for good. Seen live on 2026-08-28: a signed-in user was shown the rights attestation and their
 * session ended one second later, with nothing after it.
 *
 * Held here rather than in the components because the component is exactly the thing that is gone
 * by the time anyone can ask.
 */
const openPrompts = new Map<PromptId, PromptEventSurface>();

export function trackPromptShown(prompt: PromptId, surface: PromptEventSurface): void {
  openPrompts.set(prompt, surface);
  track('prompt.shown', { prompt, surface });
}

/**
 * How a prompt ended.
 *
 *   accepted  — they took the thing it offered (photo published, sharing turned on, trial started)
 *   declined  — an explicit no that the product records ("No thanks"), not merely a closed dialog
 *   dismissed — closed with the X or "Not now": an answer about this moment, not about the offer
 *   abandoned — the dialog went away with them. Either the screen unmounted under it, or the page
 *               itself was closed (see abandonOpenPromptsBeacon). Nothing was said either way.
 */
export function trackPromptAnswered(
  prompt: PromptId,
  surface: PromptEventSurface,
  response: 'accepted' | 'declined' | 'dismissed' | 'abandoned',
): void {
  openPrompts.delete(prompt);
  track('prompt.answered', { prompt, surface, response });
}

/**
 * Close out every still-open prompt as the page unloads.
 *
 * WHY A BEACON AND NOT track(). The supabase-js insert behind track() is an ordinary fetch, and an
 * ordinary fetch is cancelled the moment the document goes away — which is precisely the case this
 * exists for. Same keepalive route flushLastSeenBeacon() already takes, for the same reason.
 *
 * WHY `pagehide` ONLY, and not visibilitychange. `visibilitychange -> hidden` is the signal that
 * actually survives on mobile browsers, and it is the WRONG one here: it also fires when someone
 * switches tabs, so a person who glanced away and came back to accept would have an `abandoned`
 * already on record, followed by their real answer. Two answers to one showing destroys the exact
 * distinction these events exist to draw, and a false abandon is worse than a missing one. The
 * residue — a mobile tab killed after the browser froze it — stays unpaired and is counted as such
 * in the studio, which is honest rather than invented.
 *
 * Never throws: this runs inside an unload handler.
 */
function abandonOpenPromptsBeacon(): void {
  try {
    if (!openPrompts.size) return;
    const sid = sessionId;
    const rows = [...openPrompts].map(([prompt, surface]) => ({
      app: APP,
      name: 'prompt.answered',
      props: { prompt, surface, response: 'abandoned', ...(DEV_MODE ? { dev: true } : {}) } as Json,
      session_id: sid,
    }));
    openPrompts.clear();
    if (typeof fetch !== 'function' || !supabaseUrl || !supabasePublishableKey || !accessToken) return;
    void fetch(`${supabaseUrl}/rest/v1/analytics_events`, {
      method: 'POST',
      keepalive: true,
      headers: {
        apikey: supabasePublishableKey,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(rows),
    }).catch(() => {
      // swallow — best effort on unload
    });
  } catch {
    // swallow — never throw out of an unload handler
  }
}

/**
 * A PRO offer that was shown and then walked away from, closing the loop `pro.offer_shown` opens.
 *
 * ONLY where walking away is an ACT. A dismissible surface — the print gate, a cap dialog, the
 * recovery prompt — put the offer in front of someone who then closed it, and that is a decline.
 * Navigating off /plans, or leaving the screen entirely, is not: they went there to look, or they
 * left for reasons that have nothing to do with the offer, and counting either as a refusal would
 * quietly turn "was not interested" into a number about the offer's wording. Never emit this from
 * a bare unmount; see the `abandoned` case on prompt.answered for the same distinction.
 *
 * `surface` must match the `pro.offer_shown` it answers, or the pair does not join.
 */
export function trackProOfferDeclined(surface: string): void {
  track('pro.offer_declined', { surface });
}

/**
 * The trial button was PRESSED, before the RPC is called.
 *
 * `trial.start` is emitted server-side by start_pro_trial() precisely so a grant can never go
 * unrecorded (ANALYTICS-TRIAL-START-DROPPED.md), and that is still the only trustworthy record that
 * one happened. But it means the client half of the press is invisible: between `pro.offer_shown`
 * and a `trial.start` that never arrives sit three different stories — they never pressed, they
 * pressed and the RPC refused, or they pressed and the request never came back. The first is a copy
 * problem, the second is a bug, the third is the network, and no report could tell them apart.
 *
 * Deliberately NOT a substitute for trial.start: this says a button was pressed, nothing more. A
 * conversion rate is still counted from the server ledger.
 */
export function trackTrialStartClick(surface: string): void {
  track('trial.start_click', { surface });
}

/**
 * A trial that was asked for and did not happen.
 *
 * `surface` matters as much here as on the offer: a refusal at the print gate and one at the binder
 * cap are the same event with very different meanings, and until now this event carried no surface
 * at all, so a failure could not be traced back to the wall that produced it.
 *
 * `reason` is a FIXED classification, never the caught message — a server error string can carry a
 * URL or an address, and this table is read by name.
 *
 *   refused   — the RPC answered, saying no. The client thought they were eligible and the server
 *               disagreed, which is a real disagreement worth seeing rather than a transport fault.
 *   rpc_error — anything else: no answer, a transport failure, a thrown client error.
 */
export function trackTrialStartFailed(surface: string, reason: 'refused' | 'rpc_error'): void {
  track('trial.start_failed', { surface, reason });
}

/** The store an outbound link opens. One vocabulary with tcgscan-app and the kit. */
export type AffiliateNetwork = 'tcgplayer' | 'ebay';
/**
 * Where the click came from. A FIXED enum shared by BOTH apps, never free text and never the eBay
 * customid (which repeats the app name the `app` column already carries): michi uses browse,
 * binder_label, home_sealed and recent_feed; tcgscan uses browse, portfolio, scan and recent_feed.
 * A seventh value is a studio taxonomy change first (config/events.json).
 */
export type AffiliateSurface = 'browse' | 'binder_label' | 'home_sealed' | 'recent_feed' | 'portfolio' | 'scan';
/** What the link is about. */
export type AffiliateItem = 'card' | 'sealed' | 'set';

/**
 * Somebody clicked out to a store. Fire IMMEDIATELY BEFORE opening the URL, never after: the app may
 * be backgrounded, or a web tab gone, by the time the browser returns.
 *
 * Until 2026-10-29 no outbound TCGplayer or eBay click was recorded anywhere the studio could read.
 * The networks (Impact, eBay Partner Network) count clicks and sales on their side by subId /
 * customid, never by user; this is the studio-side half: who, which card, which surface, in which
 * session. `id` is the catalog id, never a name or a typed query (a query can carry anything).
 * `affiliate` is false when this build carries no tracking for that network (no deep-link
 * template), so a click we are not paid for is still a click, and a build that shipped without the
 * template is exactly what the flag catches. Conversions stay the network's knowledge.
 */
export function trackAffiliateClick(
  network: AffiliateNetwork,
  surface: AffiliateSurface,
  item: AffiliateItem,
  id: string | null | undefined,
  affiliate: boolean,
): void {
  track('affiliate.click', { network, surface, item, id: id ?? '', affiliate });
}

/**
 * Insert one event now. `ts` overrides the server `now()` default so a buffered event keeps the
 * time it actually happened. Assumes an identity is present. Fire-and-forget; never throws.
 */
function emit(name: string, props?: Record<string, unknown>, ts?: string): void {
  // A signup carries its campaign attribution. Merged HERE, centrally, so every account.created
  // call site (password / oauth / guest_upgrade) attributes without repeating it — and an explicit
  // `code` prop from a call site still wins.
  if (name === 'account.created' && campaignCode && !(props && 'code' in props)) {
    props = { ...props, code: campaignCode };
  }
  // DEV SESSIONS (MIC-017): every event from a browser in dev mode carries dev:true, so the
  // studio drops the owner's testing from the funnel the way it drops utm_medium=qa walks.
  if (DEV_MODE) props = { ...props, dev: true };
  void (async () => {
    try {
      const sid = await ensureSession();
      // `ts` is undefined for live events (supabase-js omits it, so the server default now() wins)
      // and set only for a buffered event being flushed, to keep the time it actually happened.
      await supabase!
        .from('analytics_events')
        .insert({ app: APP, name, props: (props ?? {}) as Json, session_id: sid, ts });
      if (sid) {
        // The first page.view of the session backfills landing_route (once, cheaply).
        if (name === 'page.view') recordLandingRoute(sid, props?.route);
        void touchSession(sid);
      }
    } catch {
      // swallow — analytics failures must never surface
    }
  })();
}

/**
 * MIC-100: send one queued save-error event (src/lib/saveErrorTracking.ts) with the id the device minted, so a
 * resend after a lost reply is a duplicate key, not a second row. 'retry' while there is no identity, no backend
 * or no connection; 'drop' when another account is signed in now (RLS would file it under them) or the server
 * refuses it for good (classifySendError). Never throws.
 */
export async function sendQueuedEvent(e: { event_id: string; uid: string; name: string; at: string; props: Record<string, unknown> }): Promise<'sent' | 'duplicate' | 'drop' | 'retry'> {
  try {
    if (!supabase || !cachedUser) return 'retry';
    if (cachedUser.id !== e.uid) return 'drop';
    const props = DEV_MODE ? { ...e.props, dev: true } : e.props;
    const sid = await ensureSession();
    const insert = (session_id: string | null) =>
      supabase!.from('analytics_events').insert({ id: e.event_id, app: APP, name: e.name, props: props as Json, session_id, ts: e.at });
    let { error, status } = await insert(sid);
    let verdict = error ? classifySendError(error, status) : null;
    // A session row that is gone (23503) is not this event's fault: send it once more without one.
    if (verdict === 'stale_session') {
      ({ error, status } = await insert(null));
      verdict = error ? classifySendError(error, status) : null;
      if (verdict === 'stale_session') verdict = 'drop';
    }
    if (!verdict) {
      if (sid) void touchSession(sid);
      return 'sent';
    }
    return verdict === 'duplicate' ? 'duplicate' : verdict === 'retry' ? 'retry' : 'drop';
  } catch {
    return 'retry';
  }
}

/**
 * Ensure a session exists for the current user. The auth store calls this on cold-start /
 * session bootstrap; idempotent, so extra calls are no-ops.
 */
/* -- Daily puzzle ---------------------------------------------------------- */

/**
 * Landing-page instrumentation (web). Added 2026-10-29 when the first Reddit ad day put 243 tagged
 * visitors on /welcome for a median 12 seconds, and nothing recorded what, if anything, they pressed.
 *
 *   landing.skip { to, code?, utm_* }  - a tagged arrival was routed PAST /welcome into the app
 *                                        (lib/landing SKIP_LANDING_SOURCES); `to` is the route.
 *   landing.cta  { cta, binder?, code?, utm_* } - which /welcome button a visitor pressed.
 *
 * Both carry the campaign params so the studio can split by creative without a landing_route join.
 */
export type LandingCta = 'enter_hero' | 'enter_closing' | 'discover' | 'sample_binder';

export function trackLandingSkip(to: string): void {
  track('landing.skip', { to, ...(landingCampaign?.params ?? {}) });
}

export function trackLandingCta(cta: LandingCta, binder?: string): void {
  track('landing.cta', { cta, ...(binder ? { binder } : {}), ...(landingCampaign?.params ?? {}) });
}

/**
 * taste.used { feature, surface } - a free account took its one free taste of a PRO feature
 * (data/tastes): the lock lifted for the rest of that visit. `feature` is the TasteFeature key,
 * `surface` where the tap happened (binder_editor, inspector, my_binders, home, browser, fill_sheet,
 * complete_sheet). A guest's fill taste is taken in fill_sheet or complete_sheet (feature fillPage);
 * the walls after it report as signin.perk_shown {surface: fill_wall | complete_wall}. Read against trial.start_click and offer.checkout_start: which taste converts.
 */
/** `tier` and the counts (analytics-studio, 2026-10-30): a guest's taste is a funnel step between Placed a card and Became an account. */
export function trackTasteUsed(feature: string, surface: string, tier: string, taken: number, left: number): void {
  track('taste.used', { feature, surface, tier, taken, left });
}

/** Where a puzzle moment happened. `home_card` is the invitation, `daily` the page. */
export type PuzzleSurface = 'home_card' | 'daily';

/**
 * The home card actually rendered. It is gated on four things before it draws -
 * signed in, not a guest, not previously declined, a puzzle published today, and
 * not already played - so this fires far less often than the home page loads,
 * and without it `puzzle.choice` has no denominator.
 */
export function trackPuzzleOffered(puzzle: string, asking: boolean): void {
  // `asking` separates the FIRST offer, which carries the opt-in question, from
  // the ones after it. Only the first can produce a choice, so pooling them
  // would sink the opt-in rate as the same people see the card again.
  track('puzzle.offer_shown', { puzzle, surface: 'home_card', asking });
}

/** They said yes or no to being shown the puzzle at all. Once per account. */
export function trackPuzzleChoice(choice: 'on' | 'declined', puzzle: string): void {
  track('puzzle.choice', { choice, puzzle, surface: 'home_card' });
}

/**
 * The puzzle page was opened. `entry` is how they got there and `state` is what
 * they found: a puzzle they have never answered, or one they already solved and
 * came back to. Those are different visits and a single "opened" count hides it.
 */
export function trackPuzzleOpened(
  puzzle: string,
  entry: 'card' | 'nav' | 'direct',
  state: 'fresh' | 'played' | 'solved',
): void {
  track('puzzle.opened', { puzzle, entry, state });
}

/**
 * One guessed word, graded.
 *
 * THE TYPED WORD IS NOT SENT, and that is a reversal of how this shipped. The first version of
 * the page built a guess from suggestion chips drawn from the curated puzzle_vocabulary table, a
 * closed set we author, so the picked words were enum values and safe to record. The page was
 * rewritten on 2026-09-24 to take ONE TYPED WORD from a free TextInput, which is exactly the
 * condition the original comment said must remove the prop. It is removed.
 *
 * `matched_word` is sent instead, and only on a hit. That value comes back from the server as one
 * of the puzzle's own answer words - it is our vocabulary, never their typing - so it keeps the
 * part that was actually useful: which ideas people find, and which of a puzzle's words nobody
 * ever reaches.
 */
export function trackPuzzleGuess(
  puzzle: string,
  attempt: number,
  r: { hit: boolean; matchedWord: string | null; foundCount: number; total: number },
): void {
  track('puzzle.guess_submitted', {
    puzzle,
    attempt,
    hit: r.hit,
    ...(r.hit && r.matchedWord ? { matched_word: r.matchedWord } : {}),
    found: r.foundCount,
    of: r.total,
  });
}

export function trackPuzzleSolved(puzzle: string, attempts: number, streak: number): void {
  track('puzzle.solved', { puzzle, attempts, streak });
}

/** They asked for the words after `attempts` guesses. The other way a day ends; not a win. */
export function trackPuzzleRevealed(puzzle: string, attempts: number, found: number): void {
  track('puzzle.revealed', { puzzle, attempts, found });
}

/** A guess that could not be graded - the RPC threw. Not a wrong answer. */
export function trackPuzzleGuessFailed(puzzle: string, attempt: number): void {
  track('puzzle.guess_failed', { puzzle, attempt });
}

export function startSession(): void {
  void ensureSession();
}

/**
 * Point the emitter at a new (or cleared) auth identity. Called by the auth store on every auth
 * change. A different uid starts a fresh session on next use; a same-uid guest→account upgrade
 * records the transition on the live session's `upgraded_at` (is_guest is immutable — it means
 * "this session STARTED anonymous").
 */
export function resetSessionUser(
  user: { id: string; is_anonymous?: boolean; email?: string | null } | null,
): void {
  if (!user) {
    cachedUser = null;
    // Wipe the buffer ONLY when an identity existed to sign out of. For a brand-new visitor the
    // bootstrap settles signed-out (INITIAL_SESSION null) BEFORE the guest is minted, and wiping
    // here deleted the landing page.view of every first-time visitor — with it landing_route and
    // the QR campaign code, i.e. the one event campaign attribution exists for. Found live: two
    // fresh-context scans wrote session.start and nothing else.
    if (everHadIdentity) {
      pending = []; // a buffered event never outlives the sign-out that cleared its identity
      droppedPending = 0;
    }
    return;
  }
  everHadIdentity = true;
  const isGuest = guestOf(user);
  const prev = cachedUser;
  cachedUser = { id: user.id, isGuest };
  refreshAccessToken(); // keep the pagehide-beacon token in step with the current identity

  // Drain events that arrived before this identity landed (see track()'s buffer), keeping each
  // event's captured time so the funnel order is preserved.
  if (pending.length) {
    const drained = pending;
    pending = [];
    droppedPending = 0;
    for (const e of drained) emit(e.name, e.props, e.at);
  }

  if (prev && prev.id !== user.id) {
    // A genuinely different account — drop the old session (in-memory AND the persisted web entry)
    // so the next event mints a new session row and a fresh session.start.
    sessionId = null;
    starting = null;
    lastSeenAt = 0;
    landingRouteRecorded = false;
    clearStoredSession();
  } else if (prev && prev.id === user.id && prev.isGuest !== isGuest && sessionId) {
    // Same uid, a guest upgraded to a real account in place. is_guest is IMMUTABLE (it records that
    // this session started anonymous); stamp the transition on upgraded_at instead of overwriting
    // it. cachedUser above already reflects the new reality, so a later NEW session's session.start
    // props are still correct.
    void (async () => {
      try {
        await supabase?.from('analytics_sessions').update({ upgraded_at: new Date().toISOString() }).eq('id', sessionId!);
      } catch {
        // swallow
      }
    })();
  }
}

/** Forget the current session and user (e.g. on sign-out). The next user starts fresh. */
export function endSession(): void {
  sessionId = null;
  starting = null;
  cachedUser = null;
  // Same guard as resetSessionUser(null): the auth store calls endSession on the signed-out
  // bootstrap path too, and a fresh visitor's buffered landing must survive until their guest
  // identity arrives moments later.
  if (everHadIdentity) {
    pending = [];
    droppedPending = 0;
  }
  lastSeenAt = 0;
  landingRouteRecorded = false;
  openPrompts.clear(); // an open dialog belongs to the identity that was shown it
  accessToken = null;
  unbindLifecycleListeners();
  clearStoredSession();
}

/**
 * SYNONYM GROUPS (MIC-024, name agreed with analytics-studio 2026-11-09). `similar_words.searched`
 * fires once per theme query that searched a synonym group (always on since the owner made it the
 * default the same day; similar_words.toggled went with the switch), first page only: `hits` is that
 * query's total (0 is the failure case worth seeing), `groups` the fixed group labels joined with
 * "|" and capped at 3. The typed text never goes in. `surface` follows card.search (binder_editor | home).
 */
export function trackSimilarWordsSearched(input: {
  game: string;
  surface: string;
  expanded: readonly { group: string; also: readonly string[] }[];
  hits: number;
}): void {
  const { game, surface, expanded, hits } = input;
  track('similar_words.searched', {
    game,
    surface,
    words_expanded: expanded.length,
    members: expanded.reduce((n, e) => n + e.also.length + 1, 0),
    groups: [...new Set(expanded.map((e) => e.group))].slice(0, 3).join('|'),
    hits,
  });
}
