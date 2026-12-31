/**
 * WHERE A BRAND-NEW ACCOUNT LANDS (MIC-132, owner 2026-12-30: "send the brand new account to the
 * wizard after sign up, only if they havent been in the binder editor or wizard yet. if they
 * already have, then take them back to the home page").
 *
 * Why: 38 of 82 first-visit sign-ups happened on the home page before any binder; 26 of those 38
 * placed no card and none of 23 came back the next day. The wizard is where a first binder starts.
 *
 *   inside the wizard or a binder   stay: never pull someone out of their work
 *   on /plans with a plan pressed   stay: checkout continues there (PlanComparison's resume)
 *   never opened wizard or editor   the wizard
 *   opened either before            home
 *
 * Returning sign-ins never reach this (the caller only asks for a brand-new account). Pure, so
 * `node --test` reaches it.
 */

export const WIZARD_PATH = '/new-binder';
export const HOME_PATH = '/';

export interface LandingInputs {
  /** Where the person is when the new account exists (pathname only). */
  path: string;
  /** The query string, with or without the leading '?'. */
  search?: string;
  /** Has this browser opened the wizard or a binder editor before (or does the guest own a binder)? */
  visited: boolean;
  /** Did they press a plan before signing up (the pinned /plans return)? */
  plansIntent?: boolean;
}

/** Inside their own work: the wizard or a binder. */
export function isMakingPath(path: string): boolean {
  return path === WIZARD_PATH || path.startsWith(`${WIZARD_PATH}/`) || path.startsWith('/binder/');
}

/** The path to send a brand-new account to, or null to leave them where they are. */
export function signupLanding({ path, search = '', visited, plansIntent = false }: LandingInputs): string | null {
  if (path === '/auth-callback') return null; // still on its way somewhere
  if (isMakingPath(path)) return null;
  if (path.startsWith('/plans') && (plansIntent || /(^|[?&])resume=/.test(search))) return null;
  const to = visited ? HOME_PATH : WIZARD_PATH;
  return to === path ? null : to;
}

/** How long after an account is made, or its email confirmed, the session still counts as its sign-up. */
export const SIGNUP_WINDOW_MS = 10 * 60 * 1000;

export interface NewAccountUser {
  is_anonymous?: boolean | null;
  created_at?: string | null;
  email_confirmed_at?: string | null;
}

/**
 * Is this session a brand-new account's first? The user row was made in the last few minutes (a
 * plain sign-up, Google or the 6-digit code), or its email was confirmed in the last few minutes
 * (the confirmation link's return, which for a guest upgrade sits on an older row). A guest upgrade
 * in the sheet and a fresh Google identity are flagged by the auth store at the moment itself.
 */
export function looksBrandNew(user: NewAccountUser | null | undefined, now = Date.now()): boolean {
  if (!user || user.is_anonymous) return false;
  const recent = (iso?: string | null) => {
    const t = Date.parse(String(iso ?? ''));
    return Number.isFinite(t) && now - t >= -60_000 && now - t < SIGNUP_WINDOW_MS;
  };
  return recent(user.created_at) || recent(user.email_confirmed_at);
}
