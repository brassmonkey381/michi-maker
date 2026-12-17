/**
 * "Browse all cards" — the full catalog browser (series → set → card, search, facets) on its
 * own route, moved off the Home feed where it sat as a heavy, collapsed accordion (expanding it
 * pays the ~25 MB catalog load). As a dedicated page the catalog loads on navigation, not on
 * home's first paint, and the browser gets the whole screen.
 *
 * There's no pocket to place into here, so a card tap offers "Add to a binder…" — the same
 * chooser the home feed used. Other surfaces (the Home recent feed, My collection) drive this
 * browser through the shared browse command bus: they sendBrowseCommand and navigate here, and
 * the pending command lands the moment this page's CatalogBrowser subscribes.
 */
import { useRouter, type Href } from 'expo-router';
import { affiliateConfigured, browseState, productUrl, type CardAction, type CardActionsFactory } from 'tcgscan-browse';
import { useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { trackAffiliateClick } from '@/lib/analytics';
import { cardPictureAction } from '@/lib/cardPicture';
import { ebayCardQuery, ebaySearchLink } from '@/lib/ebay';

import { AddToBinderSheet } from '@/components/binder/AddToBinderSheet';
import { CheatsheetButton } from '@/components/CheatsheetButton';
import { SimilarityModelPicker } from '@/components/SimilarityModelPicker';
import { CardBrowse } from '@/components/binder/CardBrowse';
import { EyedropperBanner } from '@/components/color/EyedropperBanner';
import { Toast, type ToastSpec } from '@/components/binder/Toast';
import { CapGateDialog } from '@/components/monetization/CapGateDialog';
import { useCapGate } from '@/hooks/use-cap-gate';
import { similarityWall } from '@/data/similarityGate';
import { themeSearchWall } from '@/data/themeGate';
import { CopyPickerSheet } from '@/components/binder/CopyPickerSheet';
import { catalogArtNote, type OwnedEntry } from '@/data/ownedCopies';
import { useAvailableCopies, useCopyAssigner, useOwnedCopies } from '@/hooks/use-owned-copies';
import { PageShell } from '@/components/layout/PageShell';
import { ThemedText } from '@/components/themed-text';
import { Breakpoints, Fonts, FontSize, MaxContentWidthWide, Palette, Spacing } from '@/constants/theme';
import { addAllTitle, cardsInBinder, newBinderPages, planAddAll } from '@/data/addAll';
import { pagesForCards } from '@/data/binderTypes';
import { binderLimitMessage, binderTrialMessage, limitCta, pageLimitMessage, pageTrialMessage } from '@/data/limitMessages';
import { useTrial } from '@/hooks/use-trial';

import { useCatalog } from '@/hooks/use-catalog';
import { useOwnedCards } from '@/hooks/use-owned-cards';
import { useBinders } from '@/store/binders';

export default function BrowseScreen() {
  const store = useBinders();
  // Which of the user's physical cards each placement claims (see use-owned-copies): every
  // add path resolves it the same way, so what a pocket costs no longer depends on the screen
  // it was added from.
  const assignCopies = useCopyAssigner();
  const availableCopies = useAvailableCopies();
  const ownedCopies = useOwnedCopies();
  // Aspirational-by-choice (never owned: no warning) vs ran-out-of-free-copies (say so).
  const ownsCard = (cardId: string) => !!ownedCopies?.some((c) => c.cardId === cardId);
  const router = useRouter();
  const { width } = useWindowDimensions();
  // Phone, not merely rail-less: a 1000px tablet has room for the full header, a 375px phone does
  // not, and the two questions have different answers.
  const phone = width < Breakpoints.phone;
  const openBinder = (id: string) => router.push(`/binder/${id}`);

  // A dedicated page loads the catalog on mount (the browser runs cold/server-search until it's in).
  const { catalog } = useCatalog(true);

  // The signed-in user's owned cards → collection overlays in the browser (tile checks, set
  // completion %, the Collection have: filter). Undefined for guests, so the UI stays off.
  const ownedIds = useOwnedCards();

  // One or many cards headed for a binder (single tap → [id]; multi-select → the whole set).
  const [addCardIds, setAddCardIds] = useState<string[] | null>(null);
  // MIC-091: the ids came from "Add all N cards" (every match), not a tap or a selection. The
  // chooser then previews the count and pages, and an existing binder skips what it holds.
  const [addAll, setAddAll] = useState<{ total: number; title: string } | null>(null);
  const closeAdd = () => {
    setAddCardIds(null);
    setAddAll(null);
  };
  const [toast, setToast] = useState<ToastSpec | null>(null);
  const toastId = useRef(0);
  const showToast = (message: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, message });
  };

  const showAdded = (binderId: string, title: string, count: number, note = '') => {
    toastId.current += 1;
    setToast({
      id: toastId.current,
      message: (count > 1 ? `Added ${count} cards to ${title}` : `Added to ${title}`) + note,
      link: { text: title, onPress: () => openBinder(binderId) },
    });
  };

  const cardActions: CardActionsFactory = (_card, builtins) => {
    const add: CardAction = {
      key: 'add',
      kind: 'primary',
      label: 'Add to a binder…',
      onPress: (c) => setAddCardIds([c.id]),
    };
    // Both affiliate destinations, every card: TCGPlayer (affiliate-deeplinked via
    // productUrl) for market/NM buying, eBay for singles + deals.
    // The click is recorded BEFORE the URL opens (lib/analytics trackAffiliateClick): afterwards the
    // app may already be in the background. The eBay campaign id is a constant in lib/ebay, so
    // every eBay link here is an affiliate link; TCGPlayer's depends on the deep-link template.
    const viewOnTcgplayer: CardAction = {
      key: 'tcgplayer',
      label: 'View on TCGPlayer ↗',
      onPress: (c) => {
        trackAffiliateClick('tcgplayer', 'browse', 'card', c.id, affiliateConfigured('tcgplayer'));
        void Linking.openURL(productUrl(c.id)).catch(() => {});
      },
    };
    const findOnEbay: CardAction = {
      key: 'ebay',
      label: 'Find on eBay ↗',
      onPress: (c) => {
        trackAffiliateClick('ebay', 'browse', 'card', c.id, true);
        void Linking.openURL(
          ebaySearchLink(ebayCardQuery(c.name, c.setName, c.number), 'michi-browse'),
        ).catch(() => {});
      },
    };
    // FIND SIMILAR IS PRO (see TierLimits.findSimilar), and the action stays in this list at
    // every tier. The lock is the kit's (CardBrowse passes `findSimilar` in lockedFeatures), which
    // is what makes the card picker obey it too — so there is nothing to wrap here: a locked tap
    // comes back through onSimilarLocked below.
    // THE CARD AS A PICTURE: one action wherever the card sheet opens (lib/cardPicture, MIC-032).
    const picture = cardPictureAction('browse', showToast);
    return [
      add,
      builtins.moreLikeThis,
      builtins.lessLikeThis,
      builtins.findSimilar,
      builtins.viewSet,
      builtins.viewIllustrator,
      picture,
      viewOnTcgplayer,
      findOnEbay,
    ].filter(Boolean) as CardAction[];
  };

  // Hitting a cap ends the action the user was mid-way through, so every cap toast gets the
  // prominent tone and a button out. Which way out depends on the tier (see limitCta): the plans
  // page for accounts that can pay, the auth sheet for guests, whose cap is lifted by the free
  // tier rather than by a plan.
  const trial = useTrial();
  const showLimitToast = (message: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, message, tone: 'limit', cta: limitCta(store.tier, trial.state === 'eligible') });
  };
  // One wall, one report: a dialog on its first hit today, the toast after that.
  const capGate = useCapGate(showLimitToast);

  // ONE card, and copies of it unplaced: the pocket could mean "my card" or "one I want", and
  // only the user knows which. A MULTI-card add resolves automatically instead - a sheet per card
  // for a selection of forty would be unusable, and every pocket can still be changed afterwards.
  const [copyChoice, setCopyChoice] = useState<{
    binderId: string;
    cardId: string;
    copies: OwnedEntry[];
  } | null>(null);

  const addToExisting = (binderId: string, entryIds?: (string | undefined)[]) => {
    if (!addCardIds?.length) return;
    const title = store.getBinder(binderId)?.title ?? 'binder';
    // MIC-091: add all skips the cards this binder already holds, and says how many.
    const plan = addAll ? planAddAll(addCardIds, cardsInBinder(store.getBinder(binderId)?.pages ?? [])) : null;
    if (plan && !plan.add.length) {
      closeAdd();
      showToast(`All ${plan.skipped} are already in ${title}`);
      return;
    }
    const skippedNote = plan?.skipped ? ` · ${plan.skipped} already in it, skipped` : '';
    const cardIds = plan ? plan.add : addCardIds;
    if (!entryIds && !plan && cardIds.length === 1) {
      const copies = availableCopies(addCardIds[0]);
      if (copies.length > 0) {
        setCopyChoice({ binderId, cardId: addCardIds[0], copies });
        return;
      }
    }
    // Claim one of the user's actual cards where they have a free one. Browsing used to place
    // a card you own without it costing anything, so the collection kept calling it free.
    const resolved = entryIds ?? assignCopies(cardIds);
    const { added, unplaced, droppedClaims } = store.addCardsToBinder(binderId, cardIds, {
      entryIds: resolved,
    });
    // Owned cards whose free copies ran out land as catalogue-art pockets - named in the toast,
    // never dropped in silence. Never-owned cards are aspirational by choice: no warning. And an
    // undefined that CopyPickerSheet handed in explicitly (entryIds present) is the user choosing
    // the catalogue image with copies free - counting it would scold the sanctioned choice, so
    // only assigner-resolved undefineds count. droppedClaims stays unconditional: a picked copy
    // the guard refused is a real shortfall whichever way it was chosen.
    const short =
      droppedClaims +
      (entryIds
        ? 0
        : cardIds.filter((id, i) => resolved[i] === undefined && ownsCard(id)).length);
    closeAdd();
    // Anything the binder's page cap left out is named, never dropped in silence.
    if (unplaced > 0) {
      capGate.hit({
        limit: 'pagesPerBinder',
        surface: 'browse',
        isGuest: store.tier === 'guest',
        title: 'This binder is full',
        message: pageLimitMessage(store.tier, store.limits),
        trialMessage: pageTrialMessage(store.limits),
        tier: store.tier,
        used: store.getBinder(binderId)?.pages.length ?? 0,
        cap: store.limits.pagesPerBinder,
      });
    } else if (added > 0) showAdded(binderId, title, added, catalogArtNote(short, added) + skippedNote);
  };
  const addToNew = () => {
    if (!addCardIds?.length) return;
    // The browser's multi-select is unbounded, but a new binder only gets the tier's page
    // allowance (pagesForCards lays 9 pockets a page) — trim to what fits and say so, rather
    // than seeding a binder over the cap. Unlimited tiers keep the whole selection.
    const ids = (addAll ? planAddAll(addCardIds).add : addCardIds).slice(0, store.limits.pagesPerBinder * 9);
    const short = (addAll ? planAddAll(addCardIds).add.length : addCardIds.length) - ids.length;
    const entryIds = assignCopies(ids);
    const binder = store.createBinder({
      title: addAll?.title ?? 'New binder',
      pages: pagesForCards(ids, entryIds),
    });
    closeAdd();
    // The store refuses past the binder cap — say so instead of silently doing nothing.
    if (!binder) {
      capGate.hit({
        limit: 'binders',
        surface: 'browse',
        isGuest: store.tier === 'guest',
        title: 'You are at your binder limit',
        message: binderLimitMessage(store.tier, store.limits),
        trialMessage: binderTrialMessage(store.limits),
        tier: store.tier,
        used: store.binderCount,
        cap: store.limits.binders,
      });
      return;
    }
    if (short > 0) {
      capGate.hit({
        limit: 'pagesPerBinder',
        surface: 'browse',
        isGuest: store.tier === 'guest',
        title: 'This binder is full',
        message: pageLimitMessage(store.tier, store.limits),
        trialMessage: pageTrialMessage(store.limits),
        tier: store.tier,
        used: binder.pages.length,
        cap: store.limits.pagesPerBinder,
      });
    } else {
      const ownedShort = ids.filter((id, i) => entryIds[i] === undefined && ownsCard(id)).length;
      showAdded(binder.id, binder.title, ids.length, catalogArtNote(ownedShort, ids.length));
    }
  };

  return (
    <>
    {/* THE SHARED FRAME (MIC-017, layout only). The card list scrolls itself, so the frame does
        not: it hands the page the height that is left. A top-level page: no way back. */}
    <PageShell maxWidth={MaxContentWidthWide} back={false} footer={false} scroll={false}>
        <View style={styles.shell}>
          {/*
            THE HEADER IS ONE LINE ON A PHONE, and it used to be three.
            Measured at 375px: eleven rows of chrome stood between the top of this page and the
            first card, which is 59% of the screen spent before any content. Two of those rows
            were this header, and neither was carrying its weight:

            - The 34pt serif title wrapped onto THREE lines to say what the search box under it
              already says ("Search 58,888 cards"). It stays, because a page needs a heading and
              a screen reader needs an h1, but at a size a phone can afford.
            - "‹ Home" is gone below the rail breakpoint. It existed because a phone had no
              navigation at all; it now has a drawer with every destination in it, so this was one
              link duplicating eleven. It also happened to be the element clipped off the right
              edge, which is how a redundant control became the only way off the page.
          */}
          <View style={styles.headerRow}>
            <ThemedText type="title" style={[styles.h1, phone && styles.h1Phone]} numberOfLines={phone ? 1 : undefined}>
              Browse All Cards
            </ThemedText>
            <View style={styles.headerRight}>
              <CheatsheetButton onPress={() => router.push('/search-guide' as Href)} />
              {/* The EN/JP toggle used to sit here. It now lives INSIDE the browser (kit
                  `showLanguageToggle`, on by default) so every entry point that opens a browser —
                  this page, the binder card picker, Slice Studio — has the same control in the
                  same place, instead of only the one surface whose header happened to carry it. */}
            </View>
          </View>

          {/* Admin-only, and renders nothing for everyone else. Above the browser rather than
              inside it: the kit owns the result list, and the control has to sit where it is
              visible BEFORE a find-similar action rather than appearing with the results.

              NO VERSION CAPTION HERE. "Similarity model 3.0.0 · updated 22 Aug 2026" was printed
              for every visitor, in the gap between the page title and the browser, where it read
              as a build stamp on the catalog rather than a note about one feature. The line still
              runs where it answers a live question — inside the fill sheet, next to the button
              that uses the model (AutoFillSheet) — and for an admin the picker chips below still
              name the selected candidate. */}
          {/* Not on a phone: the chips ("Live", "capG-e15") are an admin's model switch, and on a
              390pt screen they were the first row of nine above the first card. */}
          {phone ? null : <SimilarityModelPicker showVersion={false} />}

          {/* The browser owns the remaining height; its inner FlatList scrolls (no page ScrollView
              around it, so the list gets a bounded viewport). */}
          {/* The dropper can be armed here too (no binder pockets on this route — the tiles below
              are the only cards on screen), so its way out has to be here as well. */}
          <EyedropperBanner />
          <View style={styles.panel}>
            <CardBrowse
              touchControls
              compactHeader
              dock
              resultsAsPages
              dockExtra={
                <Pressable
                  onPress={() => typeof window !== 'undefined' && window.dispatchEvent(new Event('michi-open-menu'))}
                  accessibilityRole="button"
                  accessibilityLabel="Open the menu"
                  testID="dock-menu"
                  style={styles.dockMenu}>
                  <Text style={styles.dockMenuText}>☰</Text>
                </Pressable>
              }
              catalog={catalog}
              cardActions={cardActions}
              onSimilarLocked={() => capGate.hit(similarityWall(store.tier, 'browse'))}
              // "+N more matches" under a metered artwork search. It used to fall through to the
              // plans page; the cap gate is the better answer, because an eligible member can
              // start the free PRO trial from it without leaving the search they were running.
              onThemeLocked={() => capGate.hit(themeSearchWall(store.tier, 'browse'))}
              onPickCards={(cardIds) => setAddCardIds(cardIds)}
              onAddAllResults={(cardIds, _cards, total) => {
                // Named for what was searched, else the set on screen (MIC-091).
                const setName = browseState.setId ? catalog?.getSet(browseState.setId)?.name : null;
                setAddAll({ total, title: addAllTitle(browseState.similarTo ? '' : browseState.cardQuery, setName) });
                setAddCardIds(cardIds);
              }}
              // No `languages` pin: the browser reads the SHARED preference itself, which is the
              // same value this page used to thread through. Pinning it would suppress the
              // in-browser toggle (a pinned browser must not show a control that does nothing).
              ownedIds={ownedIds}
            />
          </View>
        </View>
    </PageShell>

      {addCardIds ? (
        <AddToBinderSheet
          binders={store.userBinders}
          onPick={addToExisting}
          onNew={addToNew}
          onClose={closeAdd}
          {...(addAll
            ? {
                title: `Add ${addCardIds.length} cards to a binder`,
                accessory: (
                  <Text style={styles.addAllPreview} testID="add-all-preview">
                    {`${addCardIds.length}${addAll.total > addCardIds.length ? ` of ${addAll.total}` : ''} cards, in the order shown. A new binder takes ${newBinderPages(addCardIds.length)} ${newBinderPages(addCardIds.length) === 1 ? 'page' : 'pages'} of 9; a binder you pick skips the cards it already has.`}
                  </Text>
                ),
                rowNote: (b) => {
                  const p = planAddAll(addCardIds, cardsInBinder(b.pages));
                  return p.skipped ? `adds ${p.add.length}, ${p.skipped} already in it` : `adds ${p.add.length}`;
                },
              }
            : {})}
        />
      ) : null}
      {/* Sits over the binder chooser: the binder is already decided, the copy is not. Closing it
          without answering cancels the add and leaves the chooser open behind it. */}
      {copyChoice ? (
        <CopyPickerSheet
          visible
          cardId={copyChoice.cardId}
          copies={copyChoice.copies}
          onClose={() => setCopyChoice(null)}
          onPick={(entryId) => {
            const c = copyChoice;
            setCopyChoice(null);
            addToExisting(c.binderId, [entryId ?? undefined]);
          }}
        />
      ) : null}
      <Toast spec={toast} onDismiss={() => setToast(null)} />
      <CapGateDialog wall={capGate.wall} onDismiss={capGate.dismissWall} onResolve={capGate.resolveWall} guestAuth={capGate.guestAuth} onCloseGuestAuth={capGate.closeGuestAuth} />
    </>
  );
}

const styles = StyleSheet.create({
  // MIC-017 piece 5: the menu button at the end of the Browse thumb dock.
  dockMenu: { width: 44, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: Palette.panel, borderWidth: 1, borderColor: Palette.hairline },
  dockMenuText: { fontSize: 20, color: Palette.ink },
  addAllPreview: { fontSize: FontSize.label, lineHeight: 20, color: Palette.ink, marginBottom: Spacing.two },
  // The shell sets the column's width and padding; the page only fills the height it is given.
  shell: { flex: 1, minHeight: 0 },
  // WRAPS RATHER THAN CLIPS. At 375px the 34pt title took three lines and pushed the row's right
  // half off the edge: the Cheatsheet button and the "Home" link, which on a phone with no rail
  // was the only way off this page at all. Wrapping lets the right half drop onto its own line
  // instead of leaving the screen.
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.two,
    gap: Spacing.two,
    flexWrap: 'wrap',
  },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, flexShrink: 0 },
  // flexShrink so the title yields to the controls beside it before anything is pushed off.
  h1: { fontFamily: Fonts?.brand, fontSize: FontSize.display, lineHeight: 40, flexShrink: 1 },
  /** A heading, not a hero: one line at a size that leaves the screen for cards. */
  h1Phone: { fontSize: FontSize.h2, lineHeight: 26 },
  panel: {
    flex: 1,
    borderWidth: 1,
    borderColor: Palette.hairline,
    borderRadius: 12,
    overflow: 'hidden',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    marginBottom: Spacing.four,
  },
});
