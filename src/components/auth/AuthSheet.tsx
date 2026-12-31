/**
 * The auth modal: sign in, create an account, or upgrade a guest — and, once signed in, a
 * small profile view. Renders every method the app offers (email + password, a 6-digit email
 * code, and Google) and adapts its copy to the current state:
 *
 *  - signed in            → profile card (edit display name, sign out)
 *  - anonymous guest      → "save your binders" upgrade (email+password or link Google,
 *                           both keep the guest's binders by preserving the user id)
 *  - signed out / fresh   → full sign-in / create-account with all methods
 *
 * All Supabase calls go through the auth store (src/store/auth.tsx); this file is only UI.
 */

import { Image } from 'expo-image';
import { useRouter, type Href } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { busyLook, useBusyAction } from '@/hooks/use-busy-action';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

import { CloseButton } from 'tcgscan-ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArtistPanel } from '@/components/auth/ArtistPanel';
import { GoogleMark, KeepBinderStrip, useKeyboardInset } from '@/components/auth/AuthKeepParts';
import { ConfirmDialog, type ConfirmSpec } from '@/components/binder/ConfirmDialog';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Breakpoints, FontSize, Palette, Radii, Radius, Spacing, Weight } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { providerAvatarUrl, withAvatarOfferAccepted } from '@/data/avatarConsent';
import { track } from '@/lib/analytics';
import { recentPress, setSheetOrigin, sheetOpened, sheetOrigin } from '@/lib/signupLanding';
import { pruneAvatars, uploadAvatarImage } from '@/lib/uploadAvatar';
import { useAuth, type OAuthProvider } from '@/store/auth';
import { flag } from '@/lib/flags';
import { PHONE_MAX_WIDTH } from '@/data/binderLayout';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Checklist, Field, InlineButton, PickerList, Section, Segmented, ToggleRow } from '@/components/ui/modal/ModalParts';

/**
 * B4-A (owner pick 2026-11-11; 'auth-compact' dev flag): "make sure we fit everything when possible
 * on open and dont need to scroll". The two modes are tabs at the very top (the switch used to sit
 * at the bottom, below the fold on a phone), the title and spacing are tighter, and the card is as
 * tall as its content. Every surface that opens the account sheet gets it, since they all open
 * this one component.
 */
const COMPACT = flag('auth-compact');
/**
 * MIC-045 M1 ('auth-keep' dev flag): the B4-A tabs with an X, a strip naming the guest's binder and
 * what an account keeps for it, labelled fields (Show on the password), one full-width button, and
 * on a phone a bottom sheet that rides the keyboard. Off, everything below renders as before.
 */
const KEEP = flag('auth-keep');
import type { Profile } from '@/types/domain';
import { KEYBOARD_BOX, keyboardBoxStyle, useKeyboardBox } from '@/hooks/use-keyboard-box';

/**
 * MIC-086 ('dev'): sign in / create account and the signed-in Account view on the one modal shell.
 * Same auth calls, guest link, analytics and error lines; the mode is a Segmented, the submit is
 * the footer's one primary, "Continue as guest" its secondary.
 */
const MODAL_SHELL = flag('modal-shell');

/**
 * `onAuthed` fires once a session is established IN the sheet (password sign-in, or a guest's
 * account link), before it closes: the surface that opened it continues what the person was doing
 * (owner, 2026-11-06: Try PRO as a guest makes the account, then goes straight to checkout). The
 * email-confirmation and OAuth paths leave the page instead; those return through auth-callback.
 */
/**
 * `pitch`: why this visitor is asked for an account right now (the holiday offer on /plans). With
 * one, the sheet opens on Create account for guests and signed-out visitors alike, and says it.
 */
export function AuthSheet({
  visible,
  onClose,
  onAuthed,
  pitch,
  shell = MODAL_SHELL,
}: {
  visible: boolean;
  onClose: () => void;
  onAuthed?: () => void;
  pitch?: string;
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag). */
  shell?: boolean;
}) {
  const auth = useAuth();
  // THE CAP IS THE WINDOW, NOT A PERCENTAGE. maxHeight: '90%' was 90% of the card's wrapper, and the
  // wrapper is only as tall as the card's content, so the card was always 10% shorter than what it
  // held: the reason "Already have an account? Sign in" sat below the fold even with room to spare
  // (owner, 2026-11-11). Now it may use the window, less the backdrop's padding. Live for everyone
  // since the owner's yes 2026-11-11 ("With fix live"); the B4-A tabs stay behind 'auth-compact'.
  const { height: windowH, width: windowW } = useWindowDimensions();
  // KEEP on a phone: a bottom sheet for the sign-in form (the signed-in profile keeps its card).
  const bottomSheet = KEEP && windowW < PHONE_MAX_WIDTH && !auth.isSignedIn;
  const kbInset = useKeyboardInset(visible && bottomSheet);
  // MIC-134: on the web the sheet sits in the band the keyboard leaves visible (iPhone Safari had it
  // under the keyboard and the AutoFill bar). kbInset stays for native iOS.
  const kb = useKeyboardBox(visible && bottomSheet);
  const safe = useSafeAreaInsets();
  // WHERE THE SHEET WAS OPENED (MIC-132): the page and the button pressed just before, so a sign-up
  // can be traced to the control that asked for it. While open, a new account waits to be landed
  // (components/auth/SignupLanding) until the sheet has closed.
  useEffect(() => {
    if (!visible) return;
    if (!auth.isSignedIn) {
      const page = typeof window !== 'undefined' && window.location ? window.location.pathname : '';
      const o = { page, button: recentPress() };
      setSheetOrigin(o);
      track('auth.sheet_open', { ...o, guest: auth.isGuest, pitch: !!pitch });
    }
    return sheetOpened();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per open
  }, [visible]);

  // Owner, 2026-12-01 (MIC-086 row 69): the sign-in FORM on a phone stays on today's sheet, which rides
  // the keyboard; the shell's bottom sheet has no keyboard inset. Desktop and the Account view use the shell.
  if (shell && !bottomSheet) {
    // Unmounted while closed, as the old Modal's children were: every open starts fresh.
    if (!visible) return null;
    return auth.isSignedIn ? (
      <ProfileView onClose={onClose} shell />
    ) : (
      <AuthForm onClose={onClose} onAuthed={onAuthed} isGuest={auth.isGuest} pitch={pitch} phone={windowW < Breakpoints.phone} shell />
    );
  }

  if (bottomSheet) {
    return (
      <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
        <Pressable style={[styles.backdrop, styles.sheetBackdrop, keyboardBoxStyle(kb)]} onPress={onClose}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[styles.sheetWrap, { marginBottom: kbInset, maxHeight: kb ? kb.height - Spacing.three : windowH - kbInset - Spacing.five }]}>
            <ThemedView
              type="background"
              style={[styles.sheet, { paddingBottom: kbInset || kb ? 0 : safe.bottom }, kb && { maxHeight: kb.height - Spacing.three }]}
              accessibilityViewIsModal>
              <AuthForm onClose={onClose} onAuthed={onAuthed} isGuest={auth.isGuest} pitch={pitch} phone />
            </ThemedView>
          </Pressable>
        </Pressable>
      </Modal>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.center}>
          {/* Stop backdrop taps from closing when interacting with the card. */}
          <Pressable onPress={(e) => e.stopPropagation()} style={[styles.cardWrap, KEEP && !auth.isSignedIn && styles.cardWrapKeep]}>
            <ThemedView
              type={KEEP && !auth.isSignedIn ? 'background' : 'backgroundElement'}
              style={[styles.card, KEEP && !auth.isSignedIn && styles.cardKeep, { maxHeight: windowH - 2 * Spacing.four }]}>
              {auth.isSignedIn ? (
                <ProfileView onClose={onClose} />
              ) : (
                <AuthForm onClose={onClose} onAuthed={onAuthed} isGuest={auth.isGuest} pitch={pitch} />
              )}
            </ThemedView>
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Sign-in / create-account / upgrade form
// ---------------------------------------------------------------------------

type Method = 'password' | 'code';

function AuthForm({
  onClose,
  onAuthed,
  isGuest,
  pitch,
  phone = false,
  shell = false,
}: {
  onClose: () => void;
  onAuthed?: () => void;
  isGuest: boolean;
  pitch?: string;
  /** KEEP only: drawn as the phone's bottom sheet (grab handle, the strip's one-line perks). */
  phone?: boolean;
  /** MIC-086: render as the one modal shell (it owns its own Modal). */
  shell?: boolean;
}) {
  const auth = useAuth();
  const theme = useTheme();

  const [method, setMethod] = useState<Method>('password');
  // A guest opens on Create account: that is the step they are at (owner, 2026-10-29).
  // With a pitch (the holiday offer) a signed-out visitor opens there too: the offer needs a new account.
  const [isCreate, setIsCreate] = useState(isGuest || !!pitch);
  const pitchLine = isCreate && pitch ? pitch : null;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  // KEEP only: the password's Show toggle and which field has focus (its accent ring).
  const [showPassword, setShowPassword] = useState(false);
  const [focused, setFocused] = useState<'email' | 'password' | 'username' | 'code' | null>(null);
  // MIC-134: a phone keyboard is up (the keep strip steps aside while it is).
  const kbOpen = !!useKeyboardBox(phone);

  // Creating an account *as a guest* links to the current id to keep binders, and email codes
  // switch users (losing them) — so hide the code method only in that one case. Signing in
  // (existing account) always allows the code method.
  const allowCode = !(isCreate && isGuest);

  const run = async (fn: () => Promise<{ error: string | null; needsEmailConfirmation?: boolean }>) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const result = await fn();
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.needsEmailConfirmation) {
        setInfo(`Check ${email.trim()} for a link to confirm your account.`);
        return;
      }
      onAuthed?.();
      onClose(); // session established, onAuthStateChange updates the app
    } finally {
      setBusy(false);
    }
  };

  const submitPassword = () => {
    if (!email.trim() || !password) {
      setError('Enter your email and a password.');
      return;
    }
    if (!isCreate) {
      return run(() => auth.signInWithPassword(email, password)); // sign in to an existing account
    }
    // Creating an account requires a permanent @username.
    const uname = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(uname)) {
      setError('Pick a username: 3–20 characters, lowercase letters, numbers, or underscores.');
      return;
    }
    void createWithUsername(uname);
  };

  // Create the account (guests link to keep binders; signed-out users make a fresh one), then claim
  // the username. If the username turns out to be taken, the account still exists, so we close and
  // let the app-wide UsernameGate prompt for a different one rather than stranding a half-made state.
  const createWithUsername = async (uname: string) => {
    track('auth.signup_start', { method: 'password', guest: isGuest, ...sheetOrigin() });
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (isGuest) {
        const r = await auth.linkEmailPassword(email, password, uname);
        if (r.error) {
          setError(r.error);
          return;
        }
      } else {
        const r = await auth.signUpWithPassword(email, password, uname);
        if (r.error) {
          setError(r.error);
          return;
        }
        if (r.needsEmailConfirmation) {
          setInfo(`Check ${email.trim()} to confirm your account — @${uname} is set up the moment you do.`);
          return; // no session yet; the gate claims the name from the account's metadata on first load
        }
      }
      // A session exists now → claim the username, then close (gate re-prompts if it was taken).
      const c = await auth.claimUsername(uname);
      if (c.error) setError(c.error);
      onAuthed?.();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const submitCode = () => {
    if (!codeSent) {
      if (!email.trim()) {
        setError('Enter your email.');
        return;
      }
      // SENDING THE CODE IS NOT SIGNING IN (MIC-026, 2026-11-09). This used to go through run(),
      // which closes the sheet on any success, so the sheet vanished the moment the email went and
      // took the code field with it. Stay open, say where the code went, and wait for it.
      return (async () => {
        setBusy(true);
        setError(null);
        setInfo(null);
        try {
          if (isCreate) track('auth.signup_start', { method: 'code', guest: isGuest, ...sheetOrigin() });
          const r = await auth.sendEmailCode(email);
          if (r.error) {
            setError(r.error);
            return;
          }
          setCodeSent(true);
          setInfo(`We sent a 6-digit code to ${email.trim()}. Type it below.`);
        } finally {
          setBusy(false);
        }
      })();
    }
    if (!code.trim()) {
      setError('Enter the 6-digit code from your email.');
      return;
    }
    return run(() => auth.verifyEmailCode(email, code));
  };

  const oauth = (provider: OAuthProvider) => {
    if (isCreate) track('auth.signup_start', { method: provider, guest: isGuest, ...sheetOrigin() });
    return run(() => (isCreate && isGuest ? auth.linkOAuth(provider) : auth.signInWithOAuth(provider)));
  };

  const inputStyle = [styles.input, { color: theme.text, borderColor: theme.backgroundSelected }];
  const placeholder = theme.textSecondary;

  if (shell) {
    // Order kept from the KEEP form: mode, pitch, the guest's binder, Google, email (method,
    // fields), status, then the guest line. Submit and Continue as guest sit in the footer.
    const keeping = isCreate && isGuest;
    const usingCode = allowCode && method === 'code';
    const box = (key: NonNullable<typeof focused>) => [
      styles.keepInput,
      KEYBOARD_BOX && styles.keepInput16,
      { color: theme.text, borderColor: focused === key ? Palette.accent : theme.backgroundSelected },
      focused === key && styles.keepInputFocus,
    ];
    const focusProps = (key: NonNullable<typeof focused>) => ({
      onFocus: () => setFocused(key),
      onBlur: () => setFocused((cur) => (cur === key ? null : cur)),
    });
    const status = [
      ...(error ? [{ tone: 'warn' as const, text: error, key: 'error' }] : []),
      ...(info ? [{ tone: 'ok' as const, text: info, key: 'info' }] : []),
    ];
    return (
      <ModalShell
        title={isCreate ? 'Create account' : 'Welcome back'}
        subtitle={keeping || pitchLine ? undefined : 'Sync your binders across devices.'}
        onClose={onClose}
        testID="auth-v2"
        secondary={isGuest ? undefined : { label: 'Continue as guest', onPress: () => void run(() => auth.continueAsGuest()), testID: 'auth-v2-guest' }}
        primary={{
          label: usingCode ? (codeSent ? 'Verify code' : 'Email me a code') : isCreate ? 'Create account' : 'Sign in',
          onPress: () => void (usingCode ? submitCode() : submitPassword()),
          busy,
          testID: 'auth-v2-submit',
        }}>
        <Segmented<'create' | 'signin'>
          value={isCreate ? 'create' : 'signin'}
          options={[
            { value: 'create', label: 'Create account' },
            { value: 'signin', label: 'Sign in' },
          ]}
          onChange={(v) => {
            setIsCreate(v === 'create');
            setError(null);
            setInfo(null);
          }}
          testID="auth-tab"
        />
        {pitchLine ? (
          <ThemedText type="smallBold" style={styles.pitch} testID="auth-pitch">
            {pitchLine}
          </ThemedText>
        ) : null}
        {keeping ? <KeepBinderStrip compact={phone} /> : null}

        <OAuthButton label="Continue with Google" onPress={() => oauth('google')} disabled={busy} icon={<GoogleMark />} tall />
        <View style={styles.dividerRow}>
          <View style={[styles.divider, { backgroundColor: theme.backgroundSelected }]} />
          <ThemedText type="small" themeColor="textSecondary">
            or with email
          </ThemedText>
          <View style={[styles.divider, { backgroundColor: theme.backgroundSelected }]} />
        </View>

        {allowCode ? (
          <Segmented<Method>
            value={method}
            options={[
              { value: 'password', label: 'Password' },
              { value: 'code', label: 'Email code' },
            ]}
            onChange={(m) => {
              setMethod(m);
              setError(null);
              setInfo(null);
            }}
            testID="auth-method"
          />
        ) : null}

        <Field label="Email">
          <TextInput
            style={box('email')}
            placeholder="you@example.com"
            placeholderTextColor={placeholder}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            accessibilityLabel="Email"
            editable={!(usingCode && codeSent)}
            value={email}
            onChangeText={setEmail}
            {...focusProps('email')}
          />
        </Field>
        {usingCode ? (
          codeSent ? (
            <Field label="Code" action={<InlineButton label="Use a different email" onPress={() => setCodeSent(false)} />}>
              <TextInput
                style={[box('code'), styles.codeInput]}
                placeholder="123456"
                placeholderTextColor={placeholder}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                accessibilityLabel="6-digit code"
                maxLength={6}
                value={code}
                onChangeText={setCode}
                {...focusProps('code')}
              />
            </Field>
          ) : null
        ) : (
          <>
            <Field label="Password">
              <View style={[box('password'), styles.keepPasswordRow]}>
                <TextInput
                  style={[styles.keepPasswordInput, KEYBOARD_BOX && styles.keepInput16, { color: theme.text }]}
                  placeholder={isCreate ? 'Pick a password' : 'Your password'}
                  placeholderTextColor={placeholder}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete={isCreate ? 'new-password' : 'current-password'}
                  accessibilityLabel="Password"
                  value={password}
                  onChangeText={setPassword}
                  {...focusProps('password')}
                />
                <Pressable
                  onPress={() => setShowPassword((v) => !v)}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                  style={styles.v2Show}>
                  <ThemedText type="smallBold" style={styles.keepShow}>
                    {showPassword ? 'Hide' : 'Show'}
                  </ThemedText>
                </Pressable>
              </View>
            </Field>
            {isCreate ? (
              // True: profiles.username is immutable once set (20260711010000_require_immutable_username).
              <Field label="Username" hint="Shown on your public binders. It can’t be changed later.">
                <TextInput
                  style={box('username')}
                  placeholder="snorlaxfan"
                  placeholderTextColor={placeholder}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={20}
                  accessibilityLabel="Username"
                  value={username}
                  onChangeText={setUsername}
                  {...focusProps('username')}
                />
              </Field>
            ) : null}
          </>
        )}

        {status.length ? <Checklist items={status} /> : null}
        {keeping ? (
          <ThemedText type="small" themeColor="textSecondary">
            Your guest binders move into the account.
          </ThemedText>
        ) : null}
      </ModalShell>
    );
  }

  if (KEEP) {
    // Creating an account as a guest keeps their binders (the account links to the guest's id);
    // signing in to another account does not, so the strip and the closing line are Create only.
    const keeping = isCreate && isGuest;
    const field = (key: NonNullable<typeof focused>) => [
      styles.keepInput,
      KEYBOARD_BOX && styles.keepInput16,
      { color: theme.text, borderColor: focused === key ? Palette.accent : theme.backgroundSelected },
      focused === key && styles.keepInputFocus,
    ];
    const focusProps = (key: NonNullable<typeof focused>) => ({
      onFocus: () => setFocused(key),
      onBlur: () => setFocused((cur) => (cur === key ? null : cur)),
    });
    const sub = keeping || pitchLine
      ? null
      : isCreate
        ? 'Create an account to sync your binders across devices.'
        : 'Sign in to sync your michi binders across devices.';

    return (
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={styles.scrollFit}
        contentContainerStyle={[styles.keepForm, phone && styles.keepFormPhone]}>
        {phone ? <View style={[styles.grab, { backgroundColor: theme.backgroundSelected }]} /> : null}
        <View style={styles.keepHead}>
          <View style={[styles.keepTabs, { backgroundColor: theme.backgroundElement }]} accessibilityRole="tablist">
            {([true, false] as const).map((create) => (
              <Pressable
                key={create ? 'create' : 'signin'}
                accessibilityRole="tab"
                accessibilityState={{ selected: isCreate === create }}
                onPress={() => {
                  setIsCreate(create);
                  setError(null);
                  setInfo(null);
                }}
                testID={create ? 'auth-tab-create' : 'auth-tab-signin'}
                style={[styles.tab, isCreate === create && [styles.keepTabOn, { backgroundColor: theme.background }]]}>
                <ThemedText type="smallBold" themeColor={isCreate === create ? 'text' : 'textSecondary'}>
                  {create ? 'Create account' : 'Sign in'}
                </ThemedText>
              </Pressable>
            ))}
          </View>
          <CloseButton onPress={onClose} />
        </View>

        {pitchLine ? (
          <ThemedText type="smallBold" style={styles.pitch} testID="auth-pitch">
            {pitchLine}
          </ThemedText>
        ) : null}
        {/* MIC-134: while the keyboard is up on a phone the strip steps aside, so the box and its button fit. */}
        {keeping && !kbOpen ? <KeepBinderStrip compact={phone} /> : null}
        {sub ? (
          <ThemedText type="small" themeColor="textSecondary">
            {sub}
          </ThemedText>
        ) : null}

        <OAuthButton label="Continue with Google" onPress={() => oauth('google')} disabled={busy} icon={<GoogleMark />} tall />
        <View style={styles.dividerRow}>
          <View style={[styles.divider, { backgroundColor: theme.backgroundSelected }]} />
          <ThemedText type="small" themeColor="textSecondary">
            or with email
          </ThemedText>
          <View style={[styles.divider, { backgroundColor: theme.backgroundSelected }]} />
        </View>

        {allowCode && (
          <View style={[styles.segment, { borderColor: theme.backgroundSelected }]}>
            {(['password', 'code'] as const).map((m) => (
              <Pressable
                key={m}
                onPress={() => {
                  setMethod(m);
                  setError(null);
                  setInfo(null);
                }}
                style={[styles.segmentBtn, method === m && { backgroundColor: theme.backgroundSelected }]}>
                <ThemedText type="smallBold" themeColor={method === m ? 'text' : 'textSecondary'}>
                  {m === 'password' ? 'Password' : 'Email code'}
                </ThemedText>
              </Pressable>
            ))}
          </View>
        )}

        {method === 'password' || !allowCode ? (
          <>
            <View style={styles.keepField}>
              <ThemedText type="smallBold" style={styles.keepLabel}>
                Email
              </ThemedText>
              <TextInput
                style={field('email')}
                placeholder="you@example.com"
                placeholderTextColor={placeholder}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                accessibilityLabel="Email"
                value={email}
                onChangeText={setEmail}
                {...focusProps('email')}
              />
            </View>
            <View style={styles.keepField}>
              <ThemedText type="smallBold" style={styles.keepLabel}>
                Password
              </ThemedText>
              <View style={[field('password'), styles.keepPasswordRow]}>
                <TextInput
                  style={[styles.keepPasswordInput, KEYBOARD_BOX && styles.keepInput16, { color: theme.text }]}
                  placeholder={isCreate ? 'Pick a password' : 'Your password'}
                  placeholderTextColor={placeholder}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete={isCreate ? 'new-password' : 'current-password'}
                  accessibilityLabel="Password"
                  value={password}
                  onChangeText={setPassword}
                  {...focusProps('password')}
                />
                <Pressable
                  onPress={() => setShowPassword((v) => !v)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
                  <ThemedText type="smallBold" style={styles.keepShow}>
                    {showPassword ? 'Hide' : 'Show'}
                  </ThemedText>
                </Pressable>
              </View>
            </View>
            {isCreate && (
              <View style={styles.keepField}>
                <ThemedText type="smallBold" style={styles.keepLabel}>
                  Username
                </ThemedText>
                <TextInput
                  style={field('username')}
                  placeholder="snorlaxfan"
                  placeholderTextColor={placeholder}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={20}
                  accessibilityLabel="Username"
                  value={username}
                  onChangeText={setUsername}
                  {...focusProps('username')}
                />
                {/* True: profiles.username is immutable once set (20260711010000_require_immutable_username). */}
                <ThemedText type="small" themeColor="textSecondary" style={styles.keepHelp}>
                  Shown on your public binders. It can’t be changed later.
                </ThemedText>
              </View>
            )}
            <View style={styles.keepCta}>
              <PrimaryButton label={isCreate ? 'Create account' : 'Sign in'} busy={busy} onPress={submitPassword} />
            </View>
          </>
        ) : (
          <>
            <View style={styles.keepField}>
              <ThemedText type="smallBold" style={styles.keepLabel}>
                Email
              </ThemedText>
              <TextInput
                style={field('email')}
                placeholder="you@example.com"
                placeholderTextColor={placeholder}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                accessibilityLabel="Email"
                editable={!codeSent}
                value={email}
                onChangeText={setEmail}
                {...focusProps('email')}
              />
            </View>
            {codeSent && (
              <View style={styles.keepField}>
                <ThemedText type="smallBold" style={styles.keepLabel}>
                  Code
                </ThemedText>
                <TextInput
                  style={[field('code'), styles.codeInput]}
                  placeholder="123456"
                  placeholderTextColor={placeholder}
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  accessibilityLabel="6-digit code"
                  maxLength={6}
                  value={code}
                  onChangeText={setCode}
                  {...focusProps('code')}
                />
              </View>
            )}
            <View style={styles.keepCta}>
              <PrimaryButton label={codeSent ? 'Verify code' : 'Email me a code'} busy={busy} onPress={submitCode} />
            </View>
            {codeSent && (
              <Pressable onPress={() => setCodeSent(false)} style={styles.switchRow}>
                <ThemedText type="small" themeColor="textSecondary">
                  Use a different email
                </ThemedText>
              </Pressable>
            )}
          </>
        )}

        {keeping ? (
          <ThemedText type="small" themeColor="textSecondary" style={styles.keepFine}>
            Your guest binders move into the account.
          </ThemedText>
        ) : null}

        {!isGuest && (
          <Pressable onPress={() => run(() => auth.continueAsGuest())} style={styles.switchRow}>
            <ThemedText type="small" themeColor="textSecondary">
              Just exploring?{' '}
              <ThemedText type="smallBold" style={{ color: Palette.accent }}>
                Continue as a guest
              </ThemedText>
            </ThemedText>
          </Pressable>
        )}

        {error && (
          <ThemedText type="small" style={styles.error}>
            {error}
          </ThemedText>
        )}
        {info && (
          <ThemedText type="small" style={styles.info}>
            {info}
          </ThemedText>
        )}
      </ScrollView>
    );
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={styles.scrollFit} contentContainerStyle={[styles.form, COMPACT && styles.formCompact]}>
      {COMPACT ? (
        <View style={styles.headerRow}>
          <View style={[styles.tabs, { borderColor: theme.backgroundSelected }]} accessibilityRole="tablist">
            {([true, false] as const).map((create) => (
              <Pressable
                key={create ? 'create' : 'signin'}
                accessibilityRole="tab"
                accessibilityState={{ selected: isCreate === create }}
                onPress={() => {
                  setIsCreate(create);
                  setError(null);
                  setInfo(null);
                }}
                testID={create ? 'auth-tab-create' : 'auth-tab-signin'}
                style={[styles.tab, isCreate === create && { backgroundColor: theme.backgroundSelected }]}>
                <ThemedText type="smallBold" themeColor={isCreate === create ? 'text' : 'textSecondary'}>
                  {create ? 'Create account' : 'Sign in'}
                </ThemedText>
              </Pressable>
            ))}
          </View>
          <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
            <ThemedText type="small" themeColor="textSecondary">
              Close
            </ThemedText>
          </Pressable>
        </View>
      ) : (
      <View style={styles.headerRow}>
        <ThemedText type="subtitle" style={styles.heading}>
          {isCreate ? 'Create account' : 'Welcome back'}
        </ThemedText>
        <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
          <ThemedText type="small" themeColor="textSecondary">
            Close
          </ThemedText>
        </Pressable>
      </View>
      )}
      <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
        {pitchLine
          ? pitchLine
          : isCreate
          ? isGuest
            ? 'The binders you’ve made come with you.'
            : 'Create an account to sync your binders across devices.'
          : 'Sign in to sync your michi binders across devices.'}
      </ThemedText>

      {/* GOOGLE FIRST (owner, 2026-10-29): on a phone the button sat below the email form and
          needed a scroll to find, and it is the one-tap path. The form follows under "or". */}
      <OAuthButton label="Continue with Google" onPress={() => oauth('google')} disabled={busy} />
      <View style={styles.dividerRow}>
        <View style={[styles.divider, { backgroundColor: theme.backgroundSelected }]} />
        <ThemedText type="small" themeColor="textSecondary">
          or with email
        </ThemedText>
        <View style={[styles.divider, { backgroundColor: theme.backgroundSelected }]} />
      </View>

      {/* Method switch */}
      {allowCode && (
        <View style={[styles.segment, { borderColor: theme.backgroundSelected }]}>
          {(['password', 'code'] as const).map((m) => (
            <Pressable
              key={m}
              onPress={() => {
                setMethod(m);
                setError(null);
                setInfo(null);
              }}
              style={[styles.segmentBtn, method === m && { backgroundColor: theme.backgroundSelected }]}>
              <ThemedText type="smallBold" themeColor={method === m ? 'text' : 'textSecondary'}>
                {m === 'password' ? 'Password' : 'Email code'}
              </ThemedText>
            </Pressable>
          ))}
        </View>
      )}

      {method === 'password' || !allowCode ? (
        <>
          <TextInput
            style={inputStyle}
            placeholder="you@example.com"
            placeholderTextColor={placeholder}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
          />
          <TextInput
            style={inputStyle}
            placeholder="Password"
            placeholderTextColor={placeholder}
            secureTextEntry
            autoComplete={isCreate ? 'new-password' : 'current-password'}
            value={password}
            onChangeText={setPassword}
          />
          {isCreate && (
            <TextInput
              style={inputStyle}
              placeholder="username (permanent)"
              placeholderTextColor={placeholder}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={20}
              value={username}
              onChangeText={setUsername}
            />
          )}
          <PrimaryButton
            label={isCreate ? 'Create account' : 'Sign in'}
            busy={busy}
            onPress={submitPassword}
          />
          {COMPACT ? null : (
          <Pressable onPress={() => setIsCreate((v) => !v)} style={styles.switchRow}>
            <ThemedText type="small" themeColor="textSecondary">
              {isCreate ? 'Already have an account? ' : 'New here? '}
              <ThemedText type="smallBold" style={{ color: Palette.accent }}>
                {isCreate ? 'Sign in' : 'Create one'}
              </ThemedText>
            </ThemedText>
          </Pressable>
          )}
        </>
      ) : (
        <>
          <TextInput
            style={inputStyle}
            placeholder="you@example.com"
            placeholderTextColor={placeholder}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            editable={!codeSent}
            value={email}
            onChangeText={setEmail}
          />
          {codeSent && (
            <TextInput
              style={[inputStyle, styles.codeInput]}
              placeholder="123456"
              placeholderTextColor={placeholder}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChangeText={setCode}
            />
          )}
          <PrimaryButton
            label={codeSent ? 'Verify code' : 'Email me a code'}
            busy={busy}
            onPress={submitCode}
          />
          {codeSent && (
            <Pressable onPress={() => setCodeSent(false)} style={styles.switchRow}>
              <ThemedText type="small" themeColor="textSecondary">
                Use a different email
              </ThemedText>
            </Pressable>
          )}
        </>
      )}

      {/* When there's no session at all (signed out), let the user keep building without an
          account. Guests are already in a session, so they don't need this. */}
      {!isGuest && (
        <Pressable
          onPress={() =>
            run(async () => {
              const r = await auth.continueAsGuest();
              return r;
            })
          }
          style={styles.switchRow}>
          <ThemedText type="small" themeColor="textSecondary">
            Just exploring?{' '}
            <ThemedText type="smallBold" style={{ color: Palette.accent }}>
              Continue as a guest
            </ThemedText>
          </ThemedText>
        </Pressable>
      )}

      {error && (
        <ThemedText type="small" style={styles.error}>
          {error}
        </ThemedText>
      )}
      {info && (
        <ThemedText type="small" style={styles.info}>
          {info}
        </ThemedText>
      )}
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Profile (signed in)
// ---------------------------------------------------------------------------

function ProfileView({ onClose, shell = false }: { onClose: () => void; shell?: boolean }) {
  const signOutAction = useBusyAction();
  const auth = useAuth();
  const router = useRouter();
  const theme = useTheme();
  // Optimistic mirror of the profile's public flag so the switch responds instantly.
  const [publicProfile, setPublicProfile] = useState<boolean | null>(null);
  const profilePublic = publicProfile ?? auth.profile?.is_public ?? true;
  const toggleProfilePublic = (v: boolean) => {
    setPublicProfile(v);
    void auth.updateProfile({ is_public: v }).then((r) => {
      if (r.error) setPublicProfile(!v); // revert on failure
    });
  };
  // Product email. Opt-OUT since 2026-08-24: accounts are enrolled by default and this is how
  // someone leaves without waiting for a message to arrive. Writing 'settings' as the source is
  // what separates a real yes from an enrolment, and that distinction is the only defensible
  // audience for an EU send. The privacy policy promises this switch by name.
  const [emailOptIn, setEmailOptIn] = useState<boolean | null>(null);
  const marketingOn = emailOptIn ?? auth.profile?.marketing_consent ?? false;
  const toggleMarketing = (v: boolean) => {
    setEmailOptIn(v);
    void auth
      .updateProfile({
        marketing_consent: v,
        marketing_consent_source: v ? 'settings' : 'settings_off',
      })
      .then((r) => {
        if (r.error) setEmailOptIn(!v);
      });
  };

  const email = auth.user?.email ?? '';
  const username = auth.profile?.username ?? null;
  const initial = (username || email || '?').trim().charAt(0).toUpperCase();
  const avatarUrl = auth.profile?.avatar_url ?? null;
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  // Web-only picker, built imperatively so this shared file needs no .web variant: the app ships
  // web-only, and on native the control simply does not render (same posture as ArtUploadButton).
  const pickAvatar = () => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || avatarBusy) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      setAvatarBusy(true);
      setAvatarError(null);
      uploadAvatarImage(file, file.name)
        .then(async (url) => {
          const r = await auth.updateProfile({
            avatar_url: url,
            // Picking a file IS the consent, and the audit of who has a photo reads this column.
            avatar_consented_at: new Date().toISOString(),
            preferences: withAvatarOfferAccepted(auth.profile?.preferences) as Profile['preferences'],
          });
          if (r.error) setAvatarError(r.error);
          // Old files go only after the row points at the new one.
          else void pruneAvatars(url);
        })
        .catch((e) => setAvatarError((e as Error).message))
        .finally(() => setAvatarBusy(false));
    };
    input.click();
  };
  // The photo the account signed in with, still sitting in the auth session where the provider
  // put it. Offered here as a one-tap alternative to picking a file, which is also the way back
  // for anyone who declined the consent prompt: a permanent "no thanks" has to be reversible by
  // the person who said it, or it is a trap rather than a choice.
  const providerPhoto = providerAvatarUrl(auth.user?.user_metadata);
  const useProviderPhoto = () => {
    if (!providerPhoto || avatarBusy) return;
    setAvatarBusy(true);
    setAvatarError(null);
    // Re-hosted rather than linked: profiles.avatar_url is CHECK-constrained to our own bucket,
    // and a provider URL in a public column is a hotlink to bytes we do not hold.
    fetch(providerPhoto)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error("That photo could not be loaded."))))
      .then((blob) => uploadAvatarImage(blob, 'profile-photo'))
      .then(async (url) => {
        const r = await auth.updateProfile({
          avatar_url: url,
          avatar_consented_at: new Date().toISOString(),
          preferences: withAvatarOfferAccepted(auth.profile?.preferences) as Profile['preferences'],
        });
        if (r.error) setAvatarError(r.error);
        else void pruneAvatars(url);
      })
      .catch((e) => setAvatarError((e as Error).message))
      .finally(() => setAvatarBusy(false));
  };
  // The bio. Draft-then-save rather than save-per-keystroke: a 280-char field written live would
  // hammer the profiles row and flash half-sentences to anyone on the public page.
  const [bioDraft, setBioDraft] = useState<string | null>(null);
  // Account deletion: the typed confirmation, the in-flight flag, and the one error line.
  const [deleteConfirm, setDeleteConfirm] = useState<ConfirmSpec | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const runDelete = async () => {
    setDeleteConfirm(null);
    setDeleting(true);
    setDeleteError(null);
    // Sent before the account goes: afterwards there is no session to send it under.
    track('account.deleted');
    const r = await auth.deleteAccount();
    setDeleting(false);
    if (r.error) setDeleteError(r.error);
    else onClose();
  };
  const [bioBusy, setBioBusy] = useState(false);
  const savedBio = auth.profile?.bio ?? '';
  const bio = bioDraft ?? savedBio;
  const bioDirty = bio !== savedBio;
  const saveBio = () => {
    if (!bioDirty || bioBusy) return;
    setBioBusy(true);
    const saving = bio;
    void auth
      .updateProfile({ bio: saving.trim() || null })
      .then((r) => {
        // Only settle the draft if nothing was typed while the save was in flight; a newer
        // draft stays dirty and saveable rather than being silently thrown away.
        if (!r.error) setBioDraft((cur) => (cur === saving ? null : cur));
      })
      .finally(() => setBioBusy(false));
  };
  // Sharing default. The account-level rights attestation lives here for anyone who said "not
  // now" to the RightsPrompt: same checkbox, same effect (new binders start public). There is no
  // un-accept, because the attestation is a statement of fact about rights, not a preference;
  // individual binders go private from Share.
  const attestedAt = auth.profile?.rights_attested_at ?? null;
  const [shareChecked, setShareChecked] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const acceptSharing = () => {
    if (!shareChecked || shareBusy || !auth.profile?.username) return;
    setShareBusy(true);
    void auth
      .updateProfile({ rights_attested_at: new Date().toISOString() })
      .finally(() => setShareBusy(false));
  };

  const askDelete = () =>
    setDeleteConfirm({
      title: 'Delete your account?',
      message:
        'This removes your profile, binders, saved cards, uploaded art and plan right away, and it cannot be undone. A paid plan is cancelled first, so you are not billed again.',
      confirmLabel: 'Delete my account',
      destructive: true,
      requireText: 'DELETE',
      onConfirm: () => void runDelete(),
    });
  const signOut = () =>
    signOutAction.run(async () => {
      await auth.signOut();
      onClose();
    });

  if (shell) {
    // Same order as below: who you are, photo, bio, public page, artist panel, public profile,
    // sharing, product email; Sign out in the footer; Delete account last in the body.
    // Round 6 (69, signed-in Account only): the same rows under PROFILE / PRIVACY / EMAIL, the two
    // photo buttons stacked, shorter switch lines. The Sharing attestation is word for word.
    const web = Platform.OS === 'web';
    return (
      <ModalShell
        title="Account"
        onClose={onClose}
        testID="account-v2"
        secondary={{ label: signOutAction.busy ? 'Signing out…' : 'Sign out', onPress: signOut, busy: signOutAction.busy, testID: 'account-v2-signout' }}
        primary={{ label: 'Done', onPress: onClose }}>
        <Section title="Profile">
          <View style={styles.profileRow}>
            <Pressable onPress={pickAvatar} disabled={!web || avatarBusy} accessibilityRole="button" accessibilityLabel="Change avatar">
              {avatarUrl ? (
                <Image source={{ uri: avatarUrl }} style={styles.avatar} contentFit="cover" />
              ) : (
                <View style={[styles.avatar, { backgroundColor: Palette.accent }]}>
                  <ThemedText style={styles.avatarText}>{initial}</ThemedText>
                </View>
              )}
            </Pressable>
            <View style={styles.flex}>
              <ThemedText type="smallBold" numberOfLines={1}>
                {username ? `@${username}` : 'Collector'}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                {email || 'Signed in'}
              </ThemedText>
            </View>
            {web ? (
              <View style={styles.v2PhotoBtns}>
                <InlineButton label={avatarUrl ? 'Change photo' : 'Add photo'} onPress={pickAvatar} busy={avatarBusy} />
                {providerPhoto && !avatarUrl ? <InlineButton label="Use my sign-in photo" onPress={useProviderPhoto} disabled={avatarBusy} /> : null}
              </View>
            ) : null}
          </View>
          {avatarError ? <Checklist items={[{ tone: 'warn', text: avatarError }]} /> : null}

          <Field label="About you" action={<Text style={styles.v2Count}>{bio.length}/280</Text>}>
            <TextInput
              value={bio}
              onChangeText={(t) => setBioDraft(t.slice(0, 280))}
              placeholder="Tell collectors what you collect, trade, or build."
              placeholderTextColor={theme.textSecondary}
              multiline
              maxLength={280}
              accessibilityLabel="About you"
              style={[styles.bioInput, styles.v2Bio, { color: theme.text, borderColor: theme.backgroundSelected }]}
            />
            {bioDirty ? <InlineButton label={bioBusy ? 'Saving…' : 'Save bio'} onPress={saveBio} busy={bioBusy} /> : null}
          </Field>

          {username && auth.user ? (
            <PickerList
              rows={[
                {
                  key: 'public',
                  title: 'View public profile',
                  detail: `/u/${username}`,
                  onPress: () => {
                    onClose();
                    router.push(`/u/${username}` as Href);
                  },
                },
              ]}
            />
          ) : null}

          {auth.profile?.is_artist ? <ArtistPanel /> : null}
        </Section>

        <Section title="Privacy">
          <ToggleRow
            label="Public profile"
            detail={profilePublic ? 'Public binders can be shared and featured.' : 'Every binder is hidden from everyone but you.'}
            value={profilePublic}
            onChange={toggleProfilePublic}
            testID="account-v2-public"
          />

          <Field label="Sharing">
            {attestedAt ? (
              <ThemedText type="small" themeColor="textSecondary">
                On. New binders start out public; make any binder private from Share. Accepted {new Date(attestedAt).toLocaleDateString()}.
              </ThemedText>
            ) : (
              <>
                <ThemedText type="small" themeColor="textSecondary">
                  Turn it on and new binders start out public. Make any binder private from Share.
                </ThemedText>
                <Pressable
                  onPress={() => setShareChecked((v) => !v)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: shareChecked }}
                  style={styles.v2Attest}>
                  <View style={[styles.attestBox, styles.v2Box, shareChecked && styles.attestBoxOn]}>
                    {shareChecked ? <ThemedText style={styles.attestTick}>✓</ThemedText> : null}
                  </View>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.attestLabel}>
                    I own, created, or have the rights to the art I put in binders I share, and I agree to the Terms of Service. I understand I am responsible for what I share.
                  </ThemedText>
                </Pressable>
                <InlineButton label={shareBusy ? 'Turning on…' : 'Turn on sharing'} onPress={acceptSharing} busy={shareBusy} disabled={!shareChecked} />
              </>
            )}
          </Field>
        </Section>

        <Section title="Email">
          <ToggleRow
            label="Product email"
            detail={marketingOn ? 'New features, now and then.' : 'Only sign-in, receipts and plan notices.'}
            value={marketingOn}
            onChange={toggleMarketing}
            testID="account-v2-email"
          />
        </Section>

        <Pressable onPress={askDelete} disabled={deleting} accessibilityRole="button" accessibilityLabel="Delete account" testID="delete-account" style={({ pressed }) => [styles.v2Delete, pressed && styles.pressed]}>
          <ThemedText type="small" style={styles.deleteLinkText}>
            {deleting ? 'Deleting…' : 'Delete account'}
          </ThemedText>
        </Pressable>
        {deleteError ? <Checklist items={[{ tone: 'warn', text: deleteError }]} /> : null}
        <ConfirmDialog spec={deleteConfirm} onClose={() => setDeleteConfirm(null)} />
      </ModalShell>
    );
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
      <View style={styles.headerRow}>
        <ThemedText type="subtitle" style={styles.heading}>
          Account
        </ThemedText>
        <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
          <ThemedText type="small" themeColor="textSecondary">
            Close
          </ThemedText>
        </Pressable>
      </View>

      <View style={styles.profileRow}>
        <Pressable
          onPress={pickAvatar}
          disabled={Platform.OS !== 'web' || avatarBusy}
          accessibilityRole="button"
          accessibilityLabel="Change avatar">
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.avatar} contentFit="cover" />
          ) : (
            <View style={[styles.avatar, { backgroundColor: Palette.accent }]}>
              <ThemedText style={styles.avatarText}>{initial}</ThemedText>
            </View>
          )}
        </Pressable>
        <View style={styles.flex}>
          <ThemedText type="smallBold" numberOfLines={1}>
            {username ? `@${username}` : 'Collector'}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {email || 'Signed in'}
          </ThemedText>
        </View>
        {Platform.OS === 'web' ? (
          <Pressable onPress={pickAvatar} disabled={avatarBusy} hitSlop={6}>
            <ThemedText type="small" style={styles.avatarChange}>
              {avatarBusy ? 'Uploading…' : avatarUrl ? 'Change photo' : 'Add photo'}
            </ThemedText>
          </Pressable>
        ) : null}
      </View>
      {avatarError ? (
        <ThemedText type="small" style={styles.error}>
          {avatarError}
        </ThemedText>
      ) : null}
      {/* Only when there is nothing on the profile: with a photo already set, "Change photo"
          covers it and this would just be a second button doing nearly the same thing. */}
      {Platform.OS === 'web' && providerPhoto && !avatarUrl ? (
        <Pressable onPress={useProviderPhoto} disabled={avatarBusy} hitSlop={6}>
          <ThemedText type="small" style={styles.avatarChange}>
            Use the photo from my sign-in account
          </ThemedText>
        </Pressable>
      ) : null}

      {/* The bio: the profile page's one block of self-description. Shown on /u/[id] when the
          profile is public, and reportable there like any other user content. */}
      <View style={styles.bioBlock}>
        <View style={styles.bioHead}>
          <ThemedText type="smallBold">About you</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {bio.length}/280
          </ThemedText>
        </View>
        <TextInput
          value={bio}
          onChangeText={(t) => setBioDraft(t.slice(0, 280))}
          placeholder="Tell collectors what you collect, trade, or build."
          placeholderTextColor={theme.textSecondary}
          multiline
          maxLength={280}
          style={[styles.bioInput, { color: theme.text, borderColor: theme.backgroundSelected }]}
        />
        {bioDirty ? (
          <Pressable
            onPress={saveBio}
            disabled={bioBusy}
            style={({ pressed }) => [styles.bioSave, (bioBusy || pressed) && styles.pressed]}>
            <ThemedText type="smallBold" style={styles.bioSaveText}>
              {bioBusy ? 'Saving…' : 'Save bio'}
            </ThemedText>
          </Pressable>
        ) : null}
      </View>

      {username && auth.user ? (
        <Pressable
          onPress={() => {
            onClose();
            // The username, not the id: this link only renders when one exists, and it is what
            // the address bar should show when the owner previews their own page.
            router.push(`/u/${username}` as Href);
          }}
          style={({ pressed }) => [styles.profileLink, pressed && styles.pressed]}>
          <ThemedText type="small">View public profile</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            ›
          </ThemedText>
        </Pressable>
      ) : null}

      {/* ARTIST ACCOUNTS (owner, 2026-11-03): granted in Studio; the panel offers pieces for
          preview on everyone's binders. See data/artists.ts. */}
      {auth.profile?.is_artist ? <ArtistPanel /> : null}

      <View style={styles.privacyRow}>
        <View style={styles.privacyText}>
          <ThemedText type="smallBold">Public profile</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {profilePublic
              ? 'Your public binders can be shared and featured.'
              : 'Private: every one of your binders is hidden from everyone but you.'}
          </ThemedText>
        </View>
        <Switch
          value={profilePublic}
          onValueChange={toggleProfilePublic}
          trackColor={{ true: Palette.accent, false: theme.backgroundSelected }}
        />
      </View>

      <View style={styles.privacyBlock}>
        <ThemedText type="smallBold">Sharing</ThemedText>
        {attestedAt ? (
          <ThemedText type="small" themeColor="textSecondary">
            On. New binders start out public; make any binder private from Share. Accepted{' '}
            {new Date(attestedAt).toLocaleDateString()}.
          </ThemedText>
        ) : (
          <>
            <ThemedText type="small" themeColor="textSecondary">
              Turn sharing on and new binders start out public, so they can be discovered, liked,
              and entered in contests. You can make any binder private from Share.
            </ThemedText>
            <Pressable
              onPress={() => setShareChecked((v) => !v)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: shareChecked }}
              style={styles.attestRow}
              hitSlop={4}>
              <View style={[styles.attestBox, shareChecked && styles.attestBoxOn]}>
                {shareChecked ? <ThemedText style={styles.attestTick}>✓</ThemedText> : null}
              </View>
              <ThemedText type="small" themeColor="textSecondary" style={styles.attestLabel}>
                I own, created, or have the rights to the art I put in binders I share, and I
                agree to the Terms of Service. I understand I am responsible for what I share.
              </ThemedText>
            </Pressable>
            <Pressable
              onPress={acceptSharing}
              disabled={!shareChecked || shareBusy}
              style={({ pressed }) => [
                styles.bioSave,
                (!shareChecked || shareBusy || pressed) && styles.pressed,
              ]}>
              <ThemedText type="smallBold" style={styles.bioSaveText}>
                {shareBusy ? 'Turning on…' : 'Turn on sharing'}
              </ThemedText>
            </Pressable>
          </>
        )}
      </View>

      <View style={styles.privacyRow}>
        <View style={styles.privacyText}>
          <ThemedText type="smallBold">Product email</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {marketingOn
              ? 'Occasional email about new features and your plan. Account email always arrives.'
              : 'Off. You will only get account email: sign-in, receipts, and plan notices.'}
          </ThemedText>
        </View>
        <Switch
          value={marketingOn}
          onValueChange={toggleMarketing}
          trackColor={{ true: Palette.accent, false: theme.backgroundSelected }}
        />
      </View>

      <Pressable
        onPress={() =>
          signOutAction.run(async () => {
            await auth.signOut();
            onClose();
          })
        }
        disabled={signOutAction.busy}
        style={({ pressed }) => [styles.signOut, (pressed || signOutAction.busy) && styles.pressed]}>
        <ThemedText type="smallBold" style={styles.signOutText}>
          {signOutAction.busy ? 'Signing out…' : 'Sign out'}
        </ThemedText>
      </Pressable>

      {/* DELETE ACCOUNT (owner, 2026-11-02): the privacy page has promised this "from your account
          menu" since July, and App Store rule 5.1.1(v) requires it in-app. Last in the sheet, quiet,
          behind a typed confirmation: the one thing here that cannot be undone. */}
      <Pressable
        onPress={() =>
          setDeleteConfirm({
            title: 'Delete your account?',
            message:
              'This removes your profile, binders, saved cards, uploaded art and plan right away, and it cannot be undone. A paid plan is cancelled first, so you are not billed again.',
            confirmLabel: 'Delete my account',
            destructive: true,
            requireText: 'DELETE',
            onConfirm: () => void runDelete(),
          })
        }
        disabled={deleting}
        accessibilityRole="button"
        accessibilityLabel="Delete account"
        testID="delete-account"
        style={({ pressed }) => [styles.deleteLink, pressed && styles.pressed]}>
        <ThemedText type="small" style={styles.deleteLinkText}>
          {deleting ? 'Deleting…' : 'Delete account'}
        </ThemedText>
      </Pressable>
      {deleteError ? (
        <ThemedText type="small" style={styles.deleteError}>
          {deleteError}
        </ThemedText>
      ) : null}
      <ConfirmDialog spec={deleteConfirm} onClose={() => setDeleteConfirm(null)} />
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

function PrimaryButton({ label, busy, onPress }: { label: string; busy: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [styles.primaryBtn, (pressed || busy) && styles.pressed]}>
      {busy ? (
        <ActivityIndicator color={Palette.accentText} />
      ) : (
        <ThemedText style={styles.primaryBtnText}>{label}</ThemedText>
      )}
    </Pressable>
  );
}

function OAuthButton({
  label,
  onPress,
  disabled,
  icon,
  tall,
}: {
  label: string;
  onPress: () => void;
  disabled: boolean;
  /** KEEP: the provider's mark before the label. */
  icon?: ReactNode;
  /** KEEP: 48 tall with 15px type, the primary button's size. */
  tall?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.oauthBtn,
        icon ? styles.oauthBtnRow : null,
        tall && styles.oauthBtnTall,
        { borderColor: theme.backgroundSelected },
        pressed && styles.pressed,
      ]}>
      {icon}
      <ThemedText type="smallBold" style={tall ? styles.oauthLabelTall : undefined}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pitch: { color: Palette.accent, fontSize: FontSize.md },
  backdrop: {
    flex: 1,
    backgroundColor: Palette.scrim45,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  cardWrap: {
    width: '100%',
    maxWidth: 420,
  },
  card: {
    borderRadius: Radii.page,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  form: {
    padding: Spacing.four,
    gap: Spacing.three,
  },
  // B4-A: tighter, so the whole sheet shows at 360x740.
  formCompact: { padding: Spacing.three, gap: Spacing.two },
  // The scroll area is as tall as what it holds (it was 16px short, clipping the bottom padding).
  scrollFit: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto' },
  tabs: { flexDirection: 'row', flex: 1, borderWidth: 1, borderRadius: Radius.pill, padding: 2, gap: 2, marginRight: Spacing.three },
  tab: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.pill },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heading: { fontSize: 24, lineHeight: 30 },
  sub: { marginTop: -Spacing.two },
  segment: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: Radii.slot,
    padding: 2,
    gap: 2,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: Spacing.two,
    alignItems: 'center',
    borderRadius: Radii.slotSmall + 2,
  },
  input: {
    borderWidth: 1,
    borderRadius: Radii.slot,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    fontSize: FontSize.md,
  },
  codeInput: {
    letterSpacing: 6,
    fontSize: FontSize.title,
    textAlign: 'center',
  },
  switchRow: { alignItems: 'center', paddingVertical: Spacing.one },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginVertical: Spacing.one,
  },
  divider: { flex: 1, height: StyleSheet.hairlineWidth },
  primaryBtn: {
    backgroundColor: Palette.accent,
    borderRadius: Radius.pill,
    paddingVertical: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  primaryBtnText: { color: Palette.accentText, fontWeight: Weight.bold, fontSize: FontSize.md },
  oauthBtn: {
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingVertical: Spacing.three,
    alignItems: 'center',
  },
  oauthBtnRow: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.two + 2 },
  oauthBtnTall: { paddingVertical: 0, minHeight: 48, justifyContent: 'center' },
  oauthLabelTall: { fontSize: FontSize.control },
  // --- KEEP (MIC-045 M1) ---------------------------------------------------------------------
  sheetBackdrop: { justifyContent: 'flex-end' },
  sheetWrap: { width: '100%' },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOpacity: 0.2,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: -10 },
    elevation: 12,
  },
  grab: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginTop: Spacing.two, marginBottom: -Spacing.one },
  cardWrapKeep: { maxWidth: 440 },
  cardKeep: {
    borderRadius: 16,
    shadowColor: '#000000',
    shadowOpacity: 0.28,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: 24 },
    elevation: 16,
  },
  keepForm: { paddingHorizontal: Spacing.four + 4, paddingTop: Spacing.three, paddingBottom: Spacing.four + 4, gap: Spacing.three },
  keepFormPhone: { paddingHorizontal: Spacing.three, paddingTop: 0, paddingBottom: Spacing.four, gap: Spacing.two + 4 },
  keepHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.three, minHeight: 52 },
  keepTabs: { flexDirection: 'row', flex: 1, maxWidth: 300, borderRadius: Radius.pill, padding: 3, gap: 2 },
  keepTabOn: {
    shadowColor: '#000000',
    shadowOpacity: 0.12,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  keepField: { gap: 6 },
  keepLabel: { fontSize: FontSize.label },
  keepInput: {
    borderWidth: 1,
    borderRadius: Radii.slot,
    paddingHorizontal: Spacing.three + 2,
    minHeight: 44,
    fontSize: FontSize.control,
  },
  // 16 px: iOS zooms the page into any field smaller than that (MIC-134, flag keyboard-box).
  keepInput16: { fontSize: FontSize.md } as object,
  keepInputFocus: { boxShadow: '0 0 0 3px rgba(59,130,246,0.18)' },
  keepPasswordRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  keepPasswordInput: { flex: 1, minHeight: 42, fontSize: FontSize.control, borderWidth: 0, outlineStyle: 'none' } as object,
  keepShow: { color: Palette.link, fontSize: FontSize.label },
  keepHelp: { fontSize: FontSize.base, lineHeight: 16 },
  keepCta: { marginTop: Spacing.one },
  keepFine: { textAlign: 'center', fontSize: FontSize.base, marginTop: -Spacing.one },
  pressed: { opacity: 0.7 },
  privacyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
  },
  privacyText: { flex: 1, gap: 2 },
  profileLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.two,
    borderBottomWidth: 1,
    borderBottomColor: Palette.hairline,
  },
  error: { color: Palette.danger, lineHeight: 20 },
  info: { color: Palette.success, lineHeight: 20 },
  flex: { flex: 1 },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarChange: { color: Palette.accent, fontWeight: Weight.semibold },
  bioBlock: { gap: Spacing.two },
  bioHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  bioInput: {
    minHeight: 72,
    borderWidth: 1,
    borderRadius: Radius.control,
    padding: Spacing.two,
    fontSize: FontSize.sm,
    textAlignVertical: 'top',
  },
  bioSave: {
    alignSelf: 'flex-end',
    backgroundColor: Palette.accent,
    borderRadius: Radius.pill,
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.three,
  },
  bioSaveText: { color: Palette.accentText },
  privacyBlock: { gap: Spacing.two },
  attestRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  attestBox: {
    width: 18,
    height: 18,
    borderRadius: Radius.xs,
    borderWidth: 1.5,
    borderColor: Palette.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  attestBoxOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  attestTick: { color: Palette.accentText, fontSize: 12, fontWeight: Weight.bold, lineHeight: 14 },
  attestLabel: { flex: 1, lineHeight: 18 },
  avatarText: { color: Palette.accentText, fontWeight: Weight.bold, fontSize: FontSize.lg },
  label: { marginBottom: -Spacing.two },
  readonlyField: { gap: 2 },
  signOut: {
    borderRadius: Radius.pill,
    paddingVertical: Spacing.three,
    alignItems: 'center',
  },
  signOutText: { color: Palette.danger },
  deleteLink: { alignItems: 'center', paddingVertical: Spacing.two },
  deleteLinkText: { color: Palette.danger, textDecorationLine: 'underline' },
  deleteError: { color: Palette.danger, textAlign: 'center' },
  // --- MIC-086 shell -------------------------------------------------------------------------
  v2Show: { minWidth: 44, minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  v2Count: { fontSize: FontSize.label, color: Palette.muted },
  v2Bio: { fontSize: FontSize.body, lineHeight: 20 },
  v2Attest: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.three, minHeight: 44, paddingVertical: Spacing.one },
  v2Box: { width: 22, height: 22 },
  v2Delete: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  v2PhotoBtns: { gap: Spacing.two },
});
