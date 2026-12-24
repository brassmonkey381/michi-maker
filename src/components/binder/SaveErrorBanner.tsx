/**
 * Says out loud that a save didn't land.
 *
 * Edits are optimistic: the pocket fills the moment you drop a card in, and the write to Supabase
 * goes out behind it. When that write fails, the screen keeps showing the card and the server has
 * nothing — and until now the only trace was a console warning. That silence is what made a lost
 * binder undiagnosable after the fact: by the time anyone reloaded and saw the gap, there was no
 * record of what had been there or when it went.
 *
 * So: one banner, at the moment it happens, offering the honest recovery. "Reload" pulls the
 * server's copy, which is what a refresh would have given anyway — better to see the real state
 * now than to keep editing a screen that is quietly fictional.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { FontSize, Palette, Radius, Spacing } from '@/constants/theme';
import {
  closeSaveErrorIncident,
  reportSaveErrorDismissed,
  reportSaveErrorReload,
  reportSaveErrorReloadFailed,
} from '@/lib/saveErrorReporter';
import { useBinders } from '@/store/binders';

export function SaveErrorBanner() {
  const { saveError, clearSaveError, refreshUserBinders } = useBinders();
  const [reloading, setReloading] = useState(false);
  // MIC-100: a reload that fails keeps the banner (it is still true) and says so; the button stays to try again.
  const [reloadFailed, setReloadFailed] = useState(false);

  if (!saveError) return null;

  const reload = () => {
    setReloading(true);
    reportSaveErrorReload();
    refreshUserBinders().then(
      () => {
        setReloading(false);
        setReloadFailed(false);
        closeSaveErrorIncident();
        clearSaveError();
      },
      (error: unknown) => {
        reportSaveErrorReloadFailed(error);
        setReloading(false);
        setReloadFailed(true);
      },
    );
  };
  const dismiss = () => {
    reportSaveErrorDismissed();
    setReloadFailed(false);
    clearSaveError();
  };

  return (
    <View style={styles.banner} testID="save-error-banner" accessibilityLiveRegion="polite">
      <View style={styles.textCol}>
        <ThemedText type="smallBold" style={styles.title}>
          A change didn’t save
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={styles.body}>
          {reloadFailed
            ? 'The reload didn’t work either. Check your connection, then try again.'
            : 'What you see here may not match what’s saved. Reload to see the version on the server.'}
        </ThemedText>
      </View>
      <Pressable
        onPress={reload}
        disabled={reloading}
        accessibilityRole="button"
        testID="save-error-reload"
        style={({ pressed }) => [styles.btn, pressed && styles.pressed, reloading && styles.pressed]}>
        <ThemedText type="smallBold" style={styles.btnText}>
          {reloading ? 'Reloading…' : reloadFailed ? 'Try again' : 'Reload'}
        </ThemedText>
      </Pressable>
      <Pressable onPress={dismiss} hitSlop={12} accessibilityLabel="Dismiss" accessibilityRole="button" testID="save-error-dismiss" style={styles.close}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          ✕
        </ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    marginBottom: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.danger,
    backgroundColor: Palette.dangerBg,
  },
  textCol: { flex: 1, gap: 2 },
  title: { color: Palette.danger },
  body: { lineHeight: 18 },
  close: { minWidth: 32, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  btn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.pill,
    backgroundColor: Palette.accent,
  },
  pressed: { opacity: 0.7 },
  btnText: { color: Palette.accentText, fontSize: FontSize.control },
});
