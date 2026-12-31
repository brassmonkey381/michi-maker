/**
 * Auth store.
 *
 * Owns the Supabase session lifecycle for the whole app and exposes every sign-in method
 * the UI offers: email + password, a 6-digit email code (passwordless OTP), and Google
 * OAuth. It also supports a **guest** flow — the app signs in anonymously on first
 * launch so binders save immediately, and the guest can later *upgrade* to a real account
 * (email/password or a linked Google identity) **keeping the same user id**, so all
 * their binders carry over untouched.
 *
 * `src/data/binderRepo.ts` is the only other module that talks to Supabase; it relies on the
 * session this store establishes. The binder store (src/store/binders.tsx) watches `user.id`
 * here and reloads the right owner's binders when it changes.
 *
 * When Supabase isn't configured the provider still renders — every value is inert (no user,
 * `ready` immediately true) so the app runs in local mode exactly as before.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session, User } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Platform } from 'react-native';

import { track, startSession, resetSessionUser, endSession, hopOrigin, hopPayload } from '@/lib/analytics';
import { freshIdentity } from '@/data/freshIdentity';
import { noteGuestUpgrade } from '@/lib/signupLanding';
import { recentlyCreated, sendRedditSignUp } from '@/lib/redditCapi';
import { forgetAuthHop, rememberAuthHop } from '@/lib/authHop';
import { authRedirectUrl } from '@/lib/authRedirect';
import { rememberAuthReturn } from '@/lib/authReturn';
import { handoffPending, redeemHandoffHashFromLocation } from '@/data/handoff';
import { isSupabaseConfigured } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/types/domain';

// Lets the web OAuth popup hand its result back to the opener (no-op on native). Guarded so
// it never runs during the static web prerender (Node), where there is no window.
if (typeof window !== 'undefined') {
  WebBrowser.maybeCompleteAuthSession();
}

/** Google only. Sign in with Apple is not offered: it is not configured on the backend. */
export type OAuthProvider = 'google';

/** Result of an auth action. `error` is a human-readable message, or null on success. */
export interface AuthResult {
  error: string | null;
  /** Set when the action succeeded but the user must confirm via an emailed link first. */
  needsEmailConfirmation?: boolean;
}

const OK: AuthResult = { error: null };
const NOT_CONFIGURED: AuthResult = {
  error: 'Cloud features are not configured (no Supabase credentials).',
};

// Remembers that the user *explicitly* signed out, so the bootstrap doesn't silently drop them
// back into an anonymous guest session on the next load (that's what made sign-out feel like a
// trap). Cleared whenever a session is (re-)established — a real sign-in or "continue as guest".
const OPTED_OUT_KEY = 'michi.auth.signedOut';

interface AuthStore {
  /** True once the initial session check (and guest bootstrap) has settled. */
  ready: boolean;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  /** A signed-in, permanent account (not an anonymous guest). */
  isSignedIn: boolean;
  /** An anonymous guest session — usable, but should be upgraded to keep binders long-term. */
  isGuest: boolean;
  /** True when anonymous sign-in is unavailable (toggle off) and no one is signed in. */
  anonymousUnavailable: boolean;

  /**
   * `username` rides along in the account's metadata (`requested_username`): with email
   * confirmation on there is no session to claim it with until the link is clicked, and this is
   * what lets the gate claim it silently afterwards instead of asking a second time.
   */
  signUpWithPassword: (email: string, password: string, username?: string) => Promise<AuthResult>;
  signInWithPassword: (email: string, password: string) => Promise<AuthResult>;
  sendEmailCode: (email: string) => Promise<AuthResult>;
  verifyEmailCode: (email: string, token: string) => Promise<AuthResult>;
  signInWithOAuth: (provider: OAuthProvider) => Promise<AuthResult>;
  /** Upgrade the current guest to a permanent email/password account (keeps binders). */
  linkEmailPassword: (email: string, password: string, username?: string) => Promise<AuthResult>;
  /** Upgrade the current guest by linking a Google identity (keeps binders). */
  linkOAuth: (provider: OAuthProvider) => Promise<AuthResult>;
  /** Start (or restart) an anonymous guest session on demand — used after an explicit sign-out. */
  continueAsGuest: () => Promise<AuthResult>;
  updateProfile: (
    patch: Partial<
      Pick<
        Profile,
        | 'artist_link'
        | 'avatar_url'
        | 'avatar_consented_at'
        | 'avatar_prompt_at'
        | 'bio'
        | 'is_public'
        | 'marketing_consent'
        | 'marketing_consent_source'
        | 'preferences'
        | 'pro_trial_prompt_at'
        | 'rights_attested_at'
        | 'rights_prompt_at'
      >
    >,
  ) => Promise<AuthResult>;
  /** Claim a permanent, unique @username (only when none is set yet — usernames are immutable). */
  claimUsername: (username: string) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  /** Delete the signed-in account and everything in it, through the delete-account function. */
  deleteAccount: () => Promise<AuthResult>;
}

const AuthContext = createContext<AuthStore | null>(null);

/**
 * Why a reserved handle was refused, in the user's words. Deliberately vague about WHICH rule
 * matched (the reserved list stays server-side and unenumerable), but specific enough that a
 * person with a legitimate name knows to try a variation rather than assume a bug.
 */
function reservedMessage(detail?: string): string {
  if (detail === 'held for its owner') {
    return 'That username is reserved for someone else. Try another.';
  }
  if (detail === 'brand') {
    return 'That username is too close to michi-maker’s own name. Try another.';
  }
  return 'That username is reserved. Try another.';
}

/** Turn any thrown/returned Supabase error into a short, user-facing string. */
function msg(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const text = String((error as { message: unknown }).message ?? '').trim();
    // NO BARE "{}" (MIC-017, 2026-11-08). auth-js builds a 5xx's message by JSON.stringify-ing the
    // fetch Response, which prints "{}"; a request that never left gives status 0. Say it in words.
    if (!text || text === '{}' || text === '[object Object]') {
      const status = Number((error as { status?: unknown }).status ?? -1);
      if (status === 0) return 'Could not reach the sign-in server. Check your connection and try again.';
      if (status === 429) return 'Too many tries. Wait a minute, then try again.';
      if (status >= 500) return `The sign-in server had a problem (${status}). Wait a minute, then try again.`;
      return fallback;
    }
    return text;
  }
  return fallback;
}

/** The delete-account function's refusals, in the user's words. */
const DELETE_WORDS: Record<string, string> = {
  server_misconfigured: 'the server is missing a key (server_misconfigured). Email us.',
  unauthorized: 'the session has expired. Sign in again and retry.',
  guest_account: 'a guest account has nothing to delete.',
  billing_unavailable: 'billing is unreachable right now (billing_unavailable). Try again shortly.',
  subscription_cancel_failed: 'the paid plan could not be cancelled (subscription_cancel_failed). Email us.',
  delete_failed: 'the server refused the deletion (delete_failed). Email us.',
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!isSupabaseConfigured);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [anonymousUnavailable, setAnonymousUnavailable] = useState(false);
  const bootstrapped = useRef(false);
  // Analytics session lifecycle: the uid we last opened a session for, and a best-effort hint of
  // HOW the user is signing in (set just before a sign-in call) so auth.login can carry a method.
  const analyticsUid = useRef<string | null>(null);
  const loginMethod = useRef<'password' | 'otp' | 'oauth' | null>(null);
  // The uid whose account.created this page has already recorded, so a token refresh or a second
  // auth event on the same return never doubles it.
  const createdFor = useRef<string | null>(null);

  const user = session?.user ?? null;

  // Load (or clear) the profile row for the current user.
  const loadProfile = useCallback(async (uid: string | null) => {
    if (!supabase || !uid) {
      setProfile(null);
      return;
    }
    const { data } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
    setProfile((data as Profile | null) ?? null);
  }, []);

  // Bootstrap: adopt any persisted session, else sign in anonymously (guest mode). Then keep
  // `session` in sync with every future auth change (sign-in, sign-out, token refresh, upgrade).
  useEffect(() => {
    if (!supabase || bootstrapped.current) return;
    bootstrapped.current = true;
    let active = true;

    const sub = supabase.auth.onAuthStateChange((event, next) => {
      if (!active) return;
      setSession(next);
      // Keep the analytics emitter pointed at the current identity (handles guest→account upgrade
      // in place, and clears on sign-out).
      resetSessionUser(next?.user ?? null);
      // In a session (signed in, or continued as guest) → clear the explicit-sign-out flag and
      // any "anonymous unavailable" state.
      if (next) {
        setAnonymousUnavailable(false);
        void AsyncStorage.removeItem(OPTED_OUT_KEY);
        // Analytics lifecycle. A NEW uid (cold-start adopt, fresh guest, or a real sign-in to a
        // different account) starts a session; the emitter itself records session.start exactly
        // once, when it actually creates a new session row (a web reload reuses the persisted
        // session and does NOT re-emit). A genuine sign-in to a non-anonymous identity also records
        // auth.login; the uid-change guard keeps token refreshes (same uid) from re-emitting it.
        const prevUid = analyticsUid.current;
        const uid = next.user?.id ?? null;
        // ACCOUNT.CREATED ON THE RETURN, NOT THE TAP (analytics-studio, 2026-10-29). A provider
        // identity minted in the last few minutes is a sign-up or a guest upgrade; it is read from
        // the session the provider handed back, so an abandoned hop records nothing. A guest
        // upgrade keeps its uid, which is why this sits outside the uid-change guard below.
        const fresh = (event === 'SIGNED_IN' || event === 'USER_UPDATED') && next.user ? freshIdentity(next.user) : null;
        if (fresh && uid && createdFor.current !== uid) {
          createdFor.current = uid;
          track('account.created', { via: fresh.via, provider: fresh.provider, ...hopOrigin() });
        }
        // THE SERVER-SIDE REDDIT SIGNUP (lib/redditCapi): asked for on every fresh non-anonymous
        // sign-in, a password account's first confirmed sign-in included (the row is young); the
        // function sends once per account, so asking again is free.
        if (uid && next.user && !next.user.is_anonymous && (fresh || recentlyCreated(next.user))) sendRedditSignUp(uid);
        if (uid && uid !== prevUid) {
          analyticsUid.current = uid;
          startSession();
          if (event === 'SIGNED_IN' && next.user && !next.user.is_anonymous && !fresh) {
            track('auth.login', { ...(loginMethod.current ? { method: loginMethod.current } : {}), ...hopOrigin() });
          }
        }
        // The round trip is over once a non-anonymous session has been seen on this page load.
        if (uid && next.user && !next.user.is_anonymous) forgetAuthHop();
        loginMethod.current = null;
      } else {
        endSession();
        analyticsUid.current = null;
      }
      void loadProfile(next?.user?.id ?? null);
    });

    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!active) return;
        if (!data.session) {
          // A HANDOFF FROM TCGSCAN WINS OVER A GUEST. A fresh browser arriving with `#th=` used
          // to run two sign-ins at once: this bootstrap minted an anonymous guest while the root
          // layout was verifying the one-time token, and whichever landed second was the session
          // that stuck — on a phone's Safari that was the guest more often than not, so a person
          // who tapped "Open in Michi" from their signed-in tcgscan account arrived as nobody and
          // saw no binders. Redeem first (single-flight, so the layout's own call joins this
          // one); only if that did not produce a session does the visitor become a guest.
          const handedOff = handoffPending() && (await redeemHandoffHashFromLocation());
          if (handedOff || !active) return;
          // No session. A brand-new visitor becomes a guest so binders save right away — but if
          // they *chose* to sign out, we leave them signed out (the home banner offers Sign in /
          // Continue as guest) instead of forcing them back into anonymous.
          const optedOut = (await AsyncStorage.getItem(OPTED_OUT_KEY)) === '1';
          if (!optedOut && active) {
            const { error } = await supabase.auth.signInAnonymously();
            if (error && active) {
              // Anonymous sign-ins are likely disabled in the dashboard. Stay signed-out; the
              // app still runs and the user can sign in for real.
              setAnonymousUnavailable(true);
              console.warn(
                `[michi-maker] anonymous guest sign-in unavailable (${error.message}). ` +
                  'Enable "Anonymous sign-ins" in Supabase Auth settings, or have users sign in.',
              );
            }
          }
        }
      } catch (error) {
        console.warn(`[michi-maker] auth bootstrap failed: ${msg(error)}`);
      } finally {
        if (active) setReady(true);
      }
    })();

    return () => {
      active = false;
      sub.data.subscription.unsubscribe();
    };
  }, [loadProfile]);

  // Handle auth redirects that arrive as a deep link while the app is open (an email magic
  // link tapped from the mail app, or an OS-delivered OAuth return). Button-initiated OAuth
  // is completed inline in runOAuth() from the web-browser result instead.
  useEffect(() => {
    if (!supabase) return;
    const handle = async (url: string | null) => {
      if (!url || !url.includes('code=')) return;
      const code = Linking.parse(url).queryParams?.code;
      if (typeof code === 'string') {
        await supabase!.auth.exchangeCodeForSession(code).catch(() => undefined);
      }
    };
    const sub = Linking.addEventListener('url', ({ url }) => void handle(url));
    void Linking.getInitialURL().then(handle);
    return () => sub.remove();
  }, []);

  // --- email / password -----------------------------------------------------

  const signUpWithPassword = useCallback(
    async (email: string, password: string, username?: string): Promise<AuthResult> => {
      if (!supabase) return NOT_CONFIGURED;
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: authRedirectUrl(),
          // The name they chose, kept with the account across the confirmation gap. The gate
          // claims it on the first signed-in load; only if that fails does anyone type it twice.
          ...(username ? { data: { requested_username: username } } : {}),
        },
      });
      if (error) return { error: msg(error) };
      // Fresh email/password signup. Records under whatever session is active (an anonymous guest,
      // if one exists); "first" is derived later via min(ts), so no dedup is needed here.
      track('account.created', { via: 'password' });
      // With email confirmations on, there's no session until the user confirms.
      return { error: null, needsEmailConfirmation: !data.session };
    },
    [],
  );

  const signInWithPassword = useCallback(
    async (email: string, password: string): Promise<AuthResult> => {
      if (!supabase) return NOT_CONFIGURED;
      loginMethod.current = 'password'; // hint for the auth.login event fired from onAuthStateChange
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      return error ? { error: msg(error) } : OK;
    },
    [],
  );

  // --- passwordless email code (OTP) ---------------------------------------

  const sendEmailCode = useCallback(async (email: string): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: true, emailRedirectTo: authRedirectUrl() },
    });
    return error ? { error: msg(error) } : OK;
  }, []);

  const verifyEmailCode = useCallback(async (email: string, token: string): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    loginMethod.current = 'otp'; // hint for the auth.login event fired from onAuthStateChange
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: token.trim(),
      type: 'email',
    });
    return error ? { error: msg(error) } : OK;
  }, []);

  // --- OAuth (Google) ----------------------------------------------------

  const runOAuth = useCallback(
    async (provider: OAuthProvider, link: boolean): Promise<AuthResult> => {
      if (!supabase) return NOT_CONFIGURED;
      if (!link) loginMethod.current = 'oauth'; // hint for auth.login (onAuthStateChange)
      const redirectTo = authRedirectUrl();
      const options = { redirectTo, skipBrowserRedirect: Platform.OS !== 'web' };
      // Web leaves the page here. Note where to come back to (lib/authReturn) unless the surface
      // that opened the sheet already pinned a better answer; /auth-callback reads it once.
      if (Platform.OS === 'web') {
        rememberAuthReturn();
        // And what this page knew (lib/authHop): the campaign, the guest uid and the session, which
        // the return page has no other way to learn when the provider mints a new user.
        const { params, referrer, sessionId } = hopPayload();
        const current = (await supabase.auth.getSession()).data.session?.user?.id ?? null;
        rememberAuthHop({ uid: current, sessionId, params, referrer });
      }

      const { data, error } = link
        ? await supabase.auth.linkIdentity({ provider, options })
        : await supabase.auth.signInWithOAuth({ provider, options });
      if (error) return { error: msg(error) };

      // THE TAP, NOT THE ACCOUNT. On web the page leaves for the provider right after this, and
      // many never come back; account.created is recorded on the return (onAuthStateChange, from
      // the identity the provider minted), so this is only the start of the hop.
      track('auth.oauth_start', { provider, guest: link });

      // On web the call above navigates the page to the provider; nothing more to do here.
      if (Platform.OS === 'web' || !data?.url) return OK;

      // Native: open the provider in an auth session and complete from the returned URL.
      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (result.type === 'cancel' || result.type === 'dismiss') {
        return { error: 'Sign-in was cancelled.' };
      }
      if (result.type !== 'success') return { error: 'Sign-in did not complete.' };

      const code = Linking.parse(result.url).queryParams?.code;
      if (typeof code !== 'string') return { error: 'No authorization code was returned.' };
      const exchange = await supabase.auth.exchangeCodeForSession(code);
      return exchange.error ? { error: msg(exchange.error) } : OK;
    },
    [],
  );

  const signInWithOAuth = useCallback(
    (provider: OAuthProvider) => runOAuth(provider, false),
    [runOAuth],
  );
  const linkOAuth = useCallback((provider: OAuthProvider) => runOAuth(provider, true), [runOAuth]);

  // --- guest → account upgrade (email/password) ----------------------------

  const linkEmailPassword = useCallback(
    async (email: string, password: string, username?: string): Promise<AuthResult> => {
      if (!supabase) return NOT_CONFIGURED;
      // updateUser on an anonymous user attaches the email/password to the SAME uid, so the
      // guest's binders are preserved. The email must be confirmed before it's usable.
      const { data, error } = await supabase.auth.updateUser(
        { email: email.trim(), password, ...(username ? { data: { requested_username: username } } : {}) },
        { emailRedirectTo: authRedirectUrl() },
      );
      if (error) return { error: msg(error) };
      // updateUser flips auth.users.is_anonymous but does NOT reissue the access token, so the
      // one in hand keeps claiming `is_anonymous: true` until it expires — up to an hour of the
      // server treating a brand-new account as a guest (no trial, no likes, guest caps). Force a
      // fresh token now. Best-effort: the upgrade itself already succeeded, and the server no
      // longer trusts the claim anyway (20260824120000_anonymity_from_auth_users.sql).
      await supabase.auth.refreshSession().catch(() => undefined);
      // Guest → permanent account, same uid: records under the guest's own session/user.
      track('account.created', { via: 'guest_upgrade' });
      noteGuestUpgrade(data.user?.id); // MIC-132: a new account, though its row is the guest's older one
      const confirmed = !!data.user?.email_confirmed_at;
      return { error: null, needsEmailConfirmation: !confirmed };
    },
    [],
  );

  // --- profile --------------------------------------------------------------

  const updateProfile = useCallback(
    async (
      patch: Partial<
        Pick<
          Profile,
          | 'avatar_url'
          | 'avatar_consented_at'
          | 'avatar_prompt_at'
          | 'bio'
          | 'is_public'
          | 'marketing_consent'
          | 'marketing_consent_source'
          | 'preferences'
          | 'pro_trial_prompt_at'
          | 'rights_attested_at'
          | 'rights_prompt_at'
        >
      >,
    ): Promise<AuthResult> => {
      if (!supabase) return NOT_CONFIGURED;
      if (!user) return { error: 'You need to be signed in to edit your profile.' };
      const { data, error } = await supabase
        .from('profiles')
        .update(patch)
        .eq('id', user.id)
        .select('*')
        .maybeSingle();
      if (error) return { error: msg(error) };
      if (data) setProfile(data as Profile);
      return OK;
    },
    [user],
  );

  // Claim a permanent @username. Enforced 3–20 chars of [a-z0-9_] (matches the DB CHECK), and
  // rejected if already taken; the DB unique index + immutability trigger are the source of truth.
  const claimUsername = useCallback(
    async (username: string): Promise<AuthResult> => {
      if (!supabase) return NOT_CONFIGURED;
      if (!user) return { error: 'You need to be signed in to pick a username.' };
      const uname = username.trim().toLowerCase();
      if (!/^[a-z0-9_]{3,20}$/.test(uname)) {
        return { error: 'Usernames are 3–20 characters, lowercase letters, numbers, or underscores.' };
      }
      // Best-effort pre-check: taken, or reserved (brand / staff role / a name held for someone).
      // Advisory only — the unique index and the profiles_username_not_reserved trigger are
      // authoritative on the write below, which is why the error mapping repeats the reasons.
      const { data: verdict } = await supabase.rpc('username_available', { p_username: uname });
      const check = verdict as { available: boolean; reason?: string; detail?: string } | null;
      if (check && !check.available) {
        if (check.reason === 'taken') return { error: 'That username is taken. Try another.' };
        if (check.reason === 'reserved') return { error: reservedMessage(check.detail) };
      }

      const { data, error } = await supabase
        .from('profiles')
        .update({ username: uname })
        .eq('id', user.id)
        .select('*')
        .maybeSingle();
      if (error) {
        const m = error.message.toLowerCase();
        if (m.includes('duplicate') || m.includes('unique')) return { error: 'That username is taken. Try another.' };
        if (m.includes('cannot be changed')) return { error: 'Your username is already set and can’t be changed.' };
        if (m.includes('is reserved')) return { error: reservedMessage() };
        return { error: msg(error) };
      }
      if (data) setProfile(data as Profile);
      return OK;
    },
    [user],
  );

  const continueAsGuest = useCallback(async (): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    await AsyncStorage.removeItem(OPTED_OUT_KEY);
    const { error } = await supabase.auth.signInAnonymously();
    if (error) {
      setAnonymousUnavailable(true);
      return { error: msg(error) };
    }
    return OK; // onAuthStateChange adopts the new guest session
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    // Remember the explicit sign-out so bootstrap doesn't re-mint a guest on reload — the user
    // lands signed-out (with the Sign in / Continue-as-guest banner), not trapped as anonymous.
    await AsyncStorage.setItem(OPTED_OUT_KEY, '1');
    await supabase.auth.signOut();
    // onAuthStateChange clears the session; no automatic anonymous re-sign-in.
    setSession(null);
    setProfile(null);
  }, []);

  /**
   * ACCOUNT DELETION (owner, 2026-11-02, after a deletion request arrived by email). The
   * delete-account function has served both apps since 2026-07-28 and tcgscan-app had the
   * control; michi's privacy page promised one "from your account menu" that was never built.
   * The function deletes the caller's own auth user (cascades take the rest, a paid plan is
   * cancelled first), so afterwards this signs out the way signOut does: opted out, no guest
   * re-minted on reload.
   */
  const deleteAccount = useCallback(async (): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    const { data, error } = await supabase.functions.invoke<{ ok?: boolean; error?: string }>('delete-account', { body: {} });
    if (error) {
      // THE FUNCTION'S OWN WORD (owner, 2026-11-06: the sheet said only "non-2xx status code",
      // which names nothing). A refused call carries its response; its body says which step failed.
      const ctx = (error as { context?: unknown }).context;
      let code: string | undefined;
      if (ctx instanceof Response) {
        code = await ctx
          .clone()
          .json()
          .then((b: { error?: string }) => b?.error)
          .catch(() => undefined);
      }
      return { error: `Could not delete the account: ${DELETE_WORDS[code ?? ''] ?? code ?? error.message}` };
    }
    if (!data?.ok) return { error: data?.error ?? 'Could not delete the account. Try again, or email us.' };
    await AsyncStorage.setItem(OPTED_OUT_KEY, '1');
    await supabase.auth.signOut().catch(() => {
      // the user is already gone server-side; a refused sign-out changes nothing
    });
    setSession(null);
    setProfile(null);
    return OK;
  }, []);

  const isGuest = !!user?.is_anonymous;
  const isSignedIn = !!user && !user.is_anonymous;

  const value = useMemo<AuthStore>(
    () => ({
      ready,
      session,
      user,
      profile,
      isSignedIn,
      isGuest,
      anonymousUnavailable,
      signUpWithPassword,
      signInWithPassword,
      sendEmailCode,
      verifyEmailCode,
      signInWithOAuth,
      linkEmailPassword,
      linkOAuth,
      continueAsGuest,
      updateProfile,
      claimUsername,
      signOut,
      deleteAccount,
    }),
    [
      ready,
      session,
      user,
      profile,
      isSignedIn,
      isGuest,
      anonymousUnavailable,
      signUpWithPassword,
      signInWithPassword,
      sendEmailCode,
      verifyEmailCode,
      signInWithOAuth,
      linkEmailPassword,
      linkOAuth,
      continueAsGuest,
      updateProfile,
      claimUsername,
      signOut,
      deleteAccount,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthStore {
  const store = useContext(AuthContext);
  if (!store) throw new Error('useAuth must be used within an AuthProvider');
  return store;
}
