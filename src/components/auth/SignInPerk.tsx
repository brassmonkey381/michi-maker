/**
 * Inline "this is a signed-in feature" note for guests / signed-out visitors — shown wherever
 * guest access differs from a real account (card labels, ✨ auto-fill, anything catalog-backed).
 * A short message plus a Sign in link that opens the auth sheet in place, so upgrading is one
 * tap away from the feature that needed it.
 *
 * `useSignInPerk(surface)` is the same wall without the note (MIC-086 round 6): the button's word,
 * the open action and the sheet, so a modal can put the auth action in its footer primary and still
 * count the same impression and click.
 */
import { useEffect, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AuthSheet } from '@/components/auth/AuthSheet';
import { ThemedText } from '@/components/themed-text';
import { track } from '@/lib/analytics';
import { useAuth } from '@/store/auth';
import { FontSize, Palette, Radius, Spacing } from '@/constants/theme';
import { forgetAuthReturn, rememberAuthReturn } from '@/lib/authReturn';
import { flag } from '@/lib/flags';

/** MIC-086 round 6 (?dev=1): the button at 44 pt with 14 pt words. */
const MODAL_SHELL = flag('modal-shell');

/**
 * The perk's behaviour without its note: `label` ("Create account" for a guest, else "Sign in"),
 * `open` (tracks signin.perk_click, pins `returnTo`, opens the sheet) and `sheet` (render it once,
 * anywhere). Tracks signin.perk_shown once per mount, as the note does.
 */
export function useSignInPerk(surface: string = 'unknown', returnTo?: string): { label: string; open: () => void; sheet: ReactElement } {
  // A GUEST IS ASKED TO CREATE AN ACCOUNT, NOT TO SIGN IN (owner, 2026-10-29): a guest has no
  // account to sign in to, and the word sent people looking for a password they never set.
  const auth = useAuth();
  const [authOpen, setAuthOpen] = useState(false);
  // Seen once per mount: a guest wall used to leave no trace, so "hit a wall" was invisible.
  useEffect(() => {
    track('signin.perk_shown', { surface, guest: auth.isGuest });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one impression per mount
  }, []);
  const open = () => {
    track('signin.perk_click', { surface, guest: auth.isGuest });
    if (returnTo) rememberAuthReturn(returnTo, true);
    setAuthOpen(true);
  };
  const close = () => {
    if (returnTo) forgetAuthReturn();
    setAuthOpen(false);
  };
  return { label: auth.isGuest ? 'Create account' : 'Sign in', open, sheet: <AuthSheet visible={authOpen} onClose={close} /> };
}

export function SignInPerk({
  message,
  returnTo,
  surface = 'unknown',
}: {
  message: string;
  /**
   * Where a web OAuth round trip should land afterwards - this surface, with whatever query
   * reopens it (e.g. the binder with `fill=<slot>`). Pinned on press, dropped if the sheet closes
   * without leaving the page. See lib/authReturn.
   */
  returnTo?: string;
  /** Where this wall stands, for signin.perk_shown and signin.perk_click (analytics-studio, 2026-10-29). */
  surface?: string;
}) {
  const perk = useSignInPerk(surface, returnTo);
  // STACKED WHEN NARROW (MIC-039 p23): beside the button on a phone the message became a
  // five-line column. Below this width it takes the full width with the button under it.
  const [boxW, setBoxW] = useState(0);
  const stacked = boxW > 0 && boxW < STACK_BELOW;
  // CENTRED WHEN STACKED on ?dev=1 (MIC-086 round 6, owner's pick 2026-12-01): message over a
  // pill-sized button, both centred. The wide row (text left, button right) is unchanged.
  const centred = stacked && MODAL_SHELL;
  return (
    <>
      <View style={[styles.note, stacked && styles.noteStacked, centred && styles.noteCentred]} onLayout={(e) => setBoxW(Math.round(e.nativeEvent.layout.width))}>
        <ThemedText type="small" themeColor="textSecondary" style={[styles.text, stacked && styles.textStacked, centred && styles.textCentred]}>
          {message}
        </ThemedText>
        <Pressable
          onPress={perk.open}
          hitSlop={6}
          style={({ pressed }) => [styles.btn, MODAL_SHELL && styles.btnV2, pressed && styles.pressed]}>
          <ThemedText type="smallBold" style={[styles.btnText, MODAL_SHELL && styles.btnTextV2]}>
            {perk.label}
          </ThemedText>
        </Pressable>
      </View>
      {perk.sheet}
    </>
  );
}

const STACK_BELOW = 400;

const styles = StyleSheet.create({
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    backgroundColor: Palette.panel,
    maxWidth: 460,
  },
  noteStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: Spacing.two },
  text: { flex: 1, lineHeight: 18 },
  textStacked: { flex: 0 },
  noteCentred: { alignItems: 'center' },
  textCentred: { textAlign: 'center', alignSelf: 'stretch' },
  btn: {
    backgroundColor: Palette.accent,
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
  },
  btnText: { color: Palette.accentText, fontSize: FontSize.label },
  btnV2: { minHeight: 44, justifyContent: 'center', paddingVertical: 0, paddingHorizontal: Spacing.three },
  btnTextV2: { fontSize: FontSize.body, lineHeight: 20 },
  pressed: { opacity: 0.7 },
});
