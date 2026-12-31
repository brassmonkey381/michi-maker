/**
 * MIC-132: a brand-new account lands in the binder wizard, or at home if this browser has already
 * made something (rule and reasons: data/signupLanding). Mounted once in the root layout. It waits
 * for any open account sheet to close and for the provider's return (/auth-callback) to finish, then
 * moves the person at most once per account on this browser. Returning sign-ins are never moved.
 */
import { usePathname, useRouter, type Href } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { freshIdentity } from '@/data/freshIdentity';
import { looksBrandNew, signupLanding } from '@/data/signupLanding';
import { track } from '@/lib/analytics';
import { pinnedReturnPath } from '@/lib/authReturn';
import { flag } from '@/lib/flags';
import { anySheetOpen, guestUpgradedNow, landingVersion, madeVisited, markLanded, subscribeLanding, wasLanded } from '@/lib/signupLanding';
import { useAuth } from '@/store/auth';
import { useBinders } from '@/store/binders';

const ON = Platform.OS === 'web' && flag('signup-wizard');

export function SignupLanding() {
  if (!ON) return null;
  return <Landing />;
}

function Landing() {
  const { user } = useAuth();
  const store = useBinders();
  const path = usePathname();
  const router = useRouter();
  // Re-run when a sheet opens or closes, or a guest upgrade is noted.
  const v = useSyncExternalStore(subscribeLanding, landingVersion, landingVersion);
  const uid = user && !user.is_anonymous ? user.id : null;
  const ownsBinder = store.binders.some((b) => !b.isExample && !b.isDemo);
  // Decide only once the account's binders have loaded: a guest who upgraded already owns one.
  const listReady = !store.loading;

  useEffect(() => {
    if (!uid || !user || !listReady || wasLanded(uid) || anySheetOpen()) return;
    const isNew = guestUpgradedNow(uid) || !!freshIdentity(user) || looksBrandNew(user);
    if (!isNew) return;
    if (path === '/auth-callback') return; // the return is still choosing where to go
    // A short pause: the sheet's own close and the return's replace settle first.
    const t = setTimeout(() => {
      if (wasLanded(uid) || anySheetOpen()) return;
      markLanded(uid);
      const visited = madeVisited() || ownsBinder;
      const search = typeof window !== 'undefined' ? window.location.search : '';
      const plansIntent = (pinnedReturnPath() ?? '').startsWith('/plans');
      const to = signupLanding({ path, search, visited, plansIntent });
      track('signup.landing', { from: path, to: to ?? path, moved: !!to, visited });
      if (to) router.replace(to as Href);
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- user object identity churns; uid and path decide
  }, [uid, path, v, ownsBinder, listReady]);
  return null;
}
