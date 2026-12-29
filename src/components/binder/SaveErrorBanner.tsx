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
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { FontSize, Palette, Radius, Spacing } from "@/constants/theme";
import { fetchCardsByIds } from "tcgscan-browse";

import { resolveCardWith } from "@/data/cardResolver";
import { useCatalog } from "@/hooks/use-catalog";
import {
  closeSaveErrorIncident,
  reportSaveErrorDismissed,
  reportSaveErrorReload,
  reportSaveErrorReloadFailed,
} from "@/lib/saveErrorReporter";
import { canTryAgain, putBackHeadline } from "@/lib/putBack";
import { summarize } from "@/lib/saveLoss";
import { useBinders } from "@/store/binders";

/**
 * MIC-100 (Brian, 2026-12-24): the banner names what the failed saves left behind, from the store's comparison of
 * the screen with the server's copy (src/lib/saveLoss.ts). At most 3 names, then "and N more" with Show all. The
 * list outlives a Reload, until dismissed, so the cards can be put back. No "save again": it could overwrite newer
 * work from another device.
 */
export function SaveErrorBanner() {
  const {
    saveError,
    clearSaveError,
    refreshUserBinders,
    saveLoss,
    settleSaveLoss,
    markReloaded,
    putBack,
    canEdit,
  } = useBinders();
  const [reloading, setReloading] = useState(false);
  // A reload that fails keeps the banner (it is still true) and says so; the button stays to try again.
  const [reloadFailed, setReloadFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const items = useMemo(() => saveLoss?.items ?? [], [saveLoss]);
  // Names: the full catalog when this screen already has it (passive, never forces the 25 MB load), else the same
  // by-id lookup guests use (fetchCardsByIds over the public columns), only for the ids on this list.
  const { catalog } = useCatalog(false);
  const [fetched, setFetched] = useState<Record<string, string>>({});
  const missingKey = useMemo(
    () =>
      [
        ...new Set(
          items
            .filter(
              (it) =>
                it.what === "card" &&
                it.cardId &&
                !resolveCardWith(catalog, it.cardId),
            )
            .map((it) => it.cardId!),
        ),
      ].join(","),
    [items, catalog],
  );
  useEffect(() => {
    if (!missingKey) return;
    let live = true;
    fetchCardsByIds(missingKey.split(","))
      .then((cards) => {
        if (live)
          setFetched((m) => ({
            ...m,
            ...Object.fromEntries(cards.map((c) => [c.id, c.name])),
          }));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [missingKey]);

  const checking = !!saveError && (!saveLoss || saveLoss.status === "checking");
  const allSaved =
    !checking &&
    saveLoss?.status === "done" &&
    saveLoss.basis === "server" &&
    items.length === 0;
  const reloaded = !saveError && !!saveLoss?.reloaded && items.length > 0;
  // MIC-103: the last "Put them back" press, and how many on the list it could still try.
  const restore = saveLoss?.restore;
  const restoring = !!restore?.running;
  const restorableCount = items.filter(canTryAgain).length;
  const restoredAll = !saveError && !!restore && !restore.running && !restore.error && items.length === 0 && restore.back > 0;
  if (!saveError && !reloaded && !restoredAll) return null;


  const nameOf = (id: string) =>
    resolveCardWith(catalog, id)?.name ?? fetched[id];
  const sum = items.length ? summarize(items, saveLoss!.basis, nameOf) : null;

  const reload = async () => {
    setReloading(true);
    reportSaveErrorReload();
    // Take the list BEFORE the screen is replaced: a comparison still running must finish against this screen.
    try {
      await settleSaveLoss();
    } catch {
      /* the reload still goes */
    }
    refreshUserBinders().then(
      () => {
        setReloading(false);
        setReloadFailed(false);
        closeSaveErrorIncident();
        markReloaded();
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
    setShowAll(false);
    clearSaveError();
  };

  if (restoredAll) {
    return (
      <View style={[styles.banner, styles.bannerOk]} testID="save-error-banner" accessibilityLiveRegion="polite">
        <View style={styles.head}>
          <ThemedText type="smallBold" style={[styles.title, styles.titleOk]} testID="save-error-title">
            {putBackHeadline(restore.back, restore.tried)}
          </ThemedText>
          <Pressable onPress={dismiss} hitSlop={12} accessibilityLabel="Dismiss" accessibilityRole="button" testID="save-error-dismiss" style={styles.close}>
            <ThemedText type="smallBold" themeColor="textSecondary">
              ✕
            </ThemedText>
          </Pressable>
        </View>
        <ThemedText type="small" themeColor="textSecondary" style={styles.body}>
          {restore.back === 1 ? "It’s saved again, in the same pocket." : "They’re saved again, each in the same pocket."}
        </ThemedText>
      </View>
    );
  }

  const afterPutBack = !!restore && !restore.running;
  const title = checking
    ? "A change didn’t save"
    : afterPutBack && restore!.error === "unreachable"
      ? sum?.headline ?? "A change didn’t save"
      : afterPutBack && restore!.tried > 0
        ? putBackHeadline(restore!.back, restore!.tried, items.length)
        : allSaved
      ? "Everything is saved"
      : sum
        ? sum.headline
        : "A change didn’t save";
  let body: string;
  if (afterPutBack && restore!.error === "unreachable")
    body = "Couldn’t reach the server, so nothing was changed. Try again in a moment.";
  else if (afterPutBack && restore!.tried > 0)
    body = restore!.error === "save" ? "Some didn’t save again. You can try again:" : "These couldn’t go back:";
  else if (reloadFailed)
    body =
      "The reload didn’t work either. Check your connection, then try again.";
  else if (checking) body = "Checking what was affected…";
  else if (allSaved)
    body =
      "A save reported an error, but the server has everything you see here.";
  else if (reloaded) body = "Now showing the saved copy. Put these back:";
  else if (saveLoss?.basis === "guess")
    body =
      "Couldn’t reach the server to check. Reload shows what’s saved; this list stays.";
  else
    body =
      "Reload shows what’s saved. This list stays so you can put them back.";
  const showReload = !reloaded && !allSaved;

  return (
    <View
      style={styles.banner}
      testID="save-error-banner"
      accessibilityLiveRegion="polite"
    >
      <View style={styles.head}>
        <ThemedText
          type="smallBold"
          style={styles.title}
          testID="save-error-title"
        >
          {title}
        </ThemedText>
        {showReload ? (
          <Pressable
            onPress={reload}
            disabled={reloading}
            accessibilityRole="button"
            testID="save-error-reload"
            style={({ pressed }) => [
              styles.btn,
              pressed && styles.pressed,
              reloading && styles.pressed,
            ]}
          >
            <ThemedText type="smallBold" style={styles.btnText}>
              {reloading ? "Reloading…" : reloadFailed ? "Try again" : "Reload"}
            </ThemedText>
          </Pressable>
        ) : null}
        <Pressable
          onPress={dismiss}
          hitSlop={12}
          accessibilityLabel="Dismiss"
          accessibilityRole="button"
          testID="save-error-dismiss"
          style={styles.close}
        >
          <ThemedText type="smallBold" themeColor="textSecondary">
            ✕
          </ThemedText>
        </Pressable>
      </View>
      {sum && !checking ? (
        <ThemedText type="small" style={styles.names} testID="save-error-names">
          {sum.names}
        </ThemedText>
      ) : null}
      <ThemedText type="small" themeColor="textSecondary" style={styles.body}>
        {body}
      </ThemedText>
      {sum && !checking && showAll ? (
        <ScrollView
          style={styles.list}
          nestedScrollEnabled
          testID="save-error-list"
        >
          {sum.lines.map((line, i) => (
            <ThemedText key={i} type="small" style={styles.line}>
              {"• "}
              {line}
            </ThemedText>
          ))}
        </ScrollView>
      ) : null}
      {sum && !checking && (sum.more > 0 || showAll || restorableCount > 0) ? (
        <View style={styles.actions}>
          {restorableCount > 0 && canEdit ? (
            <Pressable
              onPress={() => {
                setShowAll(true);
                void putBack();
              }}
              disabled={restoring || reloading}
              accessibilityRole="button"
              accessibilityState={{ disabled: restoring || reloading, busy: restoring }}
              testID="save-error-put-back"
              style={({ pressed }) => [styles.btn, (pressed || restoring) && styles.pressed]}
            >
              <ThemedText type="smallBold" style={styles.btnText}>
                {restoring ? "Putting back…" : restore?.error ? "Try again" : "Put them back"}
              </ThemedText>
            </Pressable>
          ) : null}
          {restorableCount > 0 && !canEdit ? (
            <ThemedText type="small" themeColor="textSecondary" style={styles.lockNote} testID="save-error-put-back-locked">
              Editing is open in another tab. Switch to it to put them back.
            </ThemedText>
          ) : null}
          {sum && !checking ? (
            <Pressable
              onPress={() => setShowAll((v) => !v)}
              accessibilityRole="button"
              testID="save-error-show-all"
              style={styles.link}
            >
              <ThemedText type="smallBold" style={styles.linkText}>
                {showAll ? "Hide list" : `Show all ${items.length}`}
              </ThemedText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    gap: Spacing.one,
    padding: Spacing.three,
    marginBottom: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.danger,
    backgroundColor: Palette.dangerBg,
  },
  head: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  title: { flex: 1, color: Palette.danger },
  names: { lineHeight: 20 },
  body: { lineHeight: 18 },
  list: { maxHeight: 180, marginTop: Spacing.one },
  line: { lineHeight: 20 },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: Spacing.three,
    marginTop: Spacing.one,
  },
  lockNote: { flexBasis: "100%", lineHeight: 18 },
  bannerOk: { borderColor: Palette.success, backgroundColor: `${Palette.success}1A` },
  titleOk: { color: Palette.success },
  link: { minHeight: 44, justifyContent: "center" },
  linkText: { color: Palette.accent },
  close: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  btn: {
    minHeight: 44,
    justifyContent: "center",
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.pill,
    backgroundColor: Palette.accent,
  },
  pressed: { opacity: 0.7 },
  btnText: { color: Palette.accentText, fontSize: FontSize.control },
});
