import { DarkTheme, DefaultTheme, Slot, ThemeProvider } from 'expo-router';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Platform, useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { AppKitProvider } from '@/components/layout/AppKit';
import { RouteTracker } from '@/components/analytics/RouteTracker';
import { initRedditPixel } from '@/lib/redditPixel';
import { AvatarConsentPrompt } from '@/components/auth/AvatarConsentPrompt';
import { UsernameGate } from '@/components/auth/UsernameGate';
import { SignupLanding } from '@/components/auth/SignupLanding';
import { installPressTracking } from '@/lib/signupLanding';
import { ProStatusBanner } from '@/components/monetization/ProStatusBanner';
import { PageArtProgress } from '@/components/binder/PageArtProgress';
import { HolidayPopup } from '@/components/monetization/HolidayPopup';
import { ThemedView } from '@/components/themed-view';
import { AppRail } from '@/components/nav/AppRail';
import { MobileNav } from '@/components/nav/MobileNav';
import { CatalogWarm } from '@/components/CatalogWarm';
// READ `?multi-tcg=off` AT BOOT (2026-09-20). lib/games reads the flag once, when the module first
// evaluates, and it was only ever imported by the card browser, which loads lazily with its route.
// By then the router can have rewritten the address: a bare `?multi-tcg` stuck from /my-binders
// and not from /browse, while `?multi-tcg=` survived both. Importing it here evaluates it with the
// address exactly as the visitor typed it, the way constants/variants is (through the theme).
import '@/lib/games';
// DEV MODE (MIC-017) is read at boot for the same reason: `?dev=1` as typed, before any rewrite.
import '@/lib/devMode';
import { DevBadge } from '@/components/nav/DevBadge';
import { redeemHandoffHashFromLocation } from '@/data/handoff';
import { trackLandingCta, type LandingCta } from '@/lib/analytics';
import { installGlitchTracking } from '@/lib/glitchTracking';
import { consumeLandingCtaArrival, markAppCookie, shouldShowLanding } from '@/lib/landing';
import { AuthProvider } from '@/store/auth';
import { BinderProvider } from '@/store/binders';

export default function TabLayout() {
  const colorScheme = useColorScheme();

  // On web, suppress the browser's native drag (image-drag / "no-drop" cursor) globally so
  // gesture-handler's Pan gestures (drag-to-move, slice-studio pan) get the mouse drag.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const prevent = (e: Event) => e.preventDefault();
    document.addEventListener('dragstart', prevent);
    // Reddit Pixel base load + PageVisit (a no-op without EXPO_PUBLIC_REDDIT_PIXEL_ID).
    initRedditPixel();
    // MIC-128: uncaught errors and failed requests, with the screen they happened on.
    installGlitchTracking();
    installPressTracking(); // MIC-132: which button opened an account sheet
    return () => document.removeEventListener('dragstart', prevent);
  }, []);

  // INBOUND SIGN-IN FROM TCGSCAN, ON ANY PAGE. A link from tcgscan-app can carry a one-time
  // `#th=` hash (auth-handoff, see src/data/handoff.ts). Only /plans used to redeem it, so a
  // link straight to /my-binders arrived signed out with the hash still in the URL. Redeeming
  // here covers every arrival page: a no-op without the fragment; with one, it is scrubbed from
  // the URL before anything else and verified into a session the auth store picks up through
  // onAuthStateChange. Plans keeps its own call so it can refresh the tier the moment the
  // session lands; a child's effect runs before this one, and the scrub is synchronous, so the
  // second caller finds nothing to redeem and the single-use token is never sent twice.
  useEffect(() => {
    void redeemHandoffHashFromLocation();
  }, []);

  // MKT-040: a press on the static landing (public/landing-v2/) arrives as ?from=landing&cta=...;
  // record it as the same landing.cta /welcome sends, then drop the two params from the address.
  useEffect(() => {
    const cta = consumeLandingCtaArrival();
    if (cta) trackLandingCta(cta as LandingCta);
    // MIC-037: someone the landing would not be shown to is "in", so their next "/" is the app with
    // no gate reload (the mm_app cookie, see lib/landing.ts). A first visit on a deep link stays
    // cookie-less and still sees the landing on its first "/".
    if (!shouldShowLanding()) markAppCookie();
  }, []);

  return (
    // GestureHandlerRootView must wrap the app for any GestureDetector (drag-to-move,
    // page reordering) to receive touches — required on web and native.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        {/* The shared kit's palette and michi's skin (tcgscan-ui), for every route on the Shell. */}
        <AppKitProvider>
        <AuthProvider>
          <BinderProvider>
            <AnimatedSplashOverlay />
            {/* Emits page.view on route changes. Renders nothing; always mounted. */}
            <RouteTracker />
            {/* Starts the catalog warming on whatever page you landed on, so card labels and
                everything else catalog-backed are ready before something asks. Renders nothing. */}
            <CatalogWarm />
            {/* Site frame: the wide-web left rail beside the routed screen. On native (and on
                narrow web / excluded routes) AppRail renders null and the row collapses. */}
            {/* THEMED, because the frame is the last thing between the app and the browser's own
                white. Every routed screen paints its own background, so this looked fine for as
                long as nobody checked the strip the rail sits in — which in dark mode was pure
                white behind near-white text. A ThemedView here means any surface that forgets to
                paint one lands on the app's ground rather than on the browser's. */}
            <ThemedView style={{ flex: 1, flexDirection: 'row' }}>
              <AppRail />
              <ThemedView style={{ flex: 1 }}>
                {/* PRO trial nudge / over-cap reclaim warning / restore — null unless it applies. */}
                <ProStatusBanner />
                <Slot />
                {/* MIC-109: a page picture being drawn, on every screen until it lands. Null otherwise. */}
                <PageArtProgress />
                {/* The phone's navigation: renders EXACTLY where the rail does not (narrow web and
                    native), so the app is never left with no way between pages. Inside this column
                    rather than beside the rail, because it is pinned over the routed screen. */}
                <MobileNav />
              </ThemedView>
            </ThemedView>
            {/* Blocks any real account with no @username yet — required, immutable, once per account. */}
            <UsernameGate />
            <SignupLanding />
            {/* Offers back the profile photo withdrawn by 20260826140000. Mounted here rather
                than on a screen because it is owed to the account, not to a page: whatever they
                open after signing in — the home page included — the ask is waiting. It never
                draws over the UsernameGate (a nameless account is not asked) nor over the rights
                attestation: the two take turns through promptQueue, and BOTH can now happen in a
                single visit. See src/data/prompts.ts for who gets which prompt, and where. */}
            <AvatarConsentPrompt />
            {/* MIC-073: the one-time holiday pop-up (offer, or a subscriber thank-you). Null otherwise. */}
            <HolidayPopup />
            {/* "DEV" while this browser is in dev mode (lib/devMode); tap to leave. Null otherwise. */}
            <DevBadge />
          </BinderProvider>
        </AuthProvider>
        </AppKitProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
