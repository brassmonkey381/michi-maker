/**
 * "Print placeholders" sheet — generates the placeholder-card PDF for a binder (see
 * src/data/placeholderPdf.ts): one gray, cut-to-card-size placeholder per card pocket,
 * labeled with its binder location (page + row/col) and the card's name / set / number.
 * Print, cut, and every pocket physically tells you which card it's waiting for.
 *
 * Card names come from the catalog, so this is a signed-in perk (guests get the standard
 * inline SignInPerk note, never a dead spinner). The PDF downloads in-browser on web; on
 * native we point at the web app for now (no share-sheet plumbing yet).
 */
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type ComponentType } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { SignInPerk, useSignInPerk } from '@/components/auth/SignInPerk';
import { Lede } from '@/components/ui/modal/parts/C';
import { LogoLoader } from '@/components/brand/LogoLoader';
import { ThemedText } from '@/components/themed-text';
import { PdfUnlockedModal } from '@/components/monetization/PdfUnlockedModal';
import { PrintPreview } from '@/components/binder/PrintPreview';
import { TrialCta } from '@/components/monetization/TrialCta';
import { PrintCodeNote } from '@/components/monetization/PrintCodeNote';
import { DialogCard } from '@/components/ui/DialogCard';
import { ModalShell, type ModalAction } from '@/components/ui/modal/ModalShell';
import { Checklist, Field, InlineButton, MoreOptions, PickerList, PriceLine, Segmented, ToggleRow, type CheckTone } from '@/components/ui/modal/ModalParts';
import { Image } from 'expo-image';
import { cardThumbUrl, useImageManifest } from '@/lib/catalogConfig';
import type { DemoPage } from '@/data/binderTypes';
import { flag } from '@/lib/flags';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import type { DemoBinder } from '@/data/binderTypes';
import { fetchUserCards } from '@/data/collectionRepo';
import { EXAMPLE_FILL_SHEET_BINDER, EXAMPLE_FILL_SHEET_OWNED } from '@/data/exampleFillSheetBinder';
import { createWebArtLoader } from '@/data/fillSheetArt';
import { fileStem, saveBytes, saveFillSheetFiles } from '@/data/fillSheetSave';
import { startCheckout } from '@/data/checkout';
import { checkoutResult, consumeCheckoutResult } from '@/lib/checkoutReturn';
import { Seg } from '@/components/binder/inspector/controls';
import { buildFillSheetPdfs, collectFillTiles, describeDownload, describeFiles, type FillSheetPdf, type MatColor, CARDSTOCK_SHEET_USD } from '@/data/placeholderPdf';
import { printCutWarningText, printCutWarnings } from '@/data/printFit';
import {
  binderFingerprint,
  downloadPurchasedPdf,
  purchaseStatus,
  spendPurchase,
  type PurchasedVersion,
  type PurchaseStatus,
} from '@/data/pdfSnapshot';
import { PrintCapExceededError, recordPrintEvent, type RecordedPrint } from '@/data/printRepo';
import { TRIAL_CTA_TEXT } from '@/data/holiday';
import { ANNUAL_POOL, BINDER_PDF_LOOKUP_KEY, BINDER_PDF_PRICE, CHECKOUT_OPEN } from '@/data/subscriptions';
import { useCatalog } from '@/hooks/use-catalog';
import { useCardsById } from '@/hooks/use-cards-by-id';
import { useFrames } from '@/hooks/use-frames';
import { getFrames } from '@/lib/frames';
import { printMatsForPage } from '@/lib/matPrintArt';
import { loadOtherGameCatalog, otherGameCard, otherGameCatalogFor, otherGameVersion, subscribeOtherGame } from '@/lib/otherGame';
import { track, trackProOfferDeclined } from '@/lib/analytics';
import { usePrintAllowance } from '@/hooks/use-print-allowance';
import { useTier } from '@/hooks/use-tier';
import { useAuth } from '@/store/auth';

/**
 * MATS ARE BACK (MIC-114, owner 2026-12-28), drawn as the screen draws them: the paper, the picture
 * (whole on each card or one across the page, page art included), the scrim, the ink, the face and
 * the lines a person chose (data/matPrint.ts, lib/matPrintArt). They were off from 2026-11-03
 * because the printed mat was still plain black or white: "a paid file that does not match the
 * preview is worse than no file". The preview is built by the same code, so it shows these mats.
 */
const MATS_PRINT = true;
/** MIC-086 ('dev'): the sheet on the one modal shell. */
const MODAL_SHELL = flag('modal-shell');
/** The mat choice on the print sheet. "Off" prints an art-view page as placeholders, as before. */
/**
 * Round 6 (40): the web preview takes a footer `primary`. The native stub (PrintPreview.tsx, which
 * tsc resolves) draws nothing and does not declare it, so the shell call site widens the type here.
 */
const ShellPrintPreview = PrintPreview as ComponentType<ComponentProps<typeof PrintPreview> & { primary?: ModalAction }>;
const MAT_OPTIONS = [
  { id: 'look', label: 'As on screen', blurb: 'Each mat as the page shows it: paper, picture, text and lines.' },
  { id: 'off', label: 'Off', blurb: 'Those pages print as placeholders.' },
] as const;

export function PrintPlaceholdersSheet({
  binder,
  previewAtOpen = false,
  returnPage,
  onClose,
  onDone,
  shell = MODAL_SHELL,
}: {
  /** MIC-086: draw it on the one modal shell (default: the 'modal-shell' flag; /lab/modals sets it). */
  shell?: boolean;
  binder: DemoBinder;
  /** Open with the preview of this binder already rendering (the P key). */
  previewAtOpen?: boolean;
  /** MIC-084: the one-based page Print was opened on; checkout comes back to it. */
  returnPage?: number;
  onClose: () => void;
  /** Fired after a successful download (for a host toast): the sheets and a line naming the files. */
  onDone?: (done: { sheets: number; files: number; summary: string }) => void;
}) {
  const { catalog: fullCatalog, guestGated, loading } = useCatalog(true);
  // A GUEST HAS NO CATALOGUE (use-catalog's tier gate), so the preview waited on it forever above
  // the price (MIC-118, print-d-01). The binder's own cards come by id instead, as on a public page.
  const binderCardIds = useMemo(() => binder.pages.flatMap((p) => p.slots.flatMap((s) => (s.cardId ? [s.cardId] : []))), [binder.pages]);
  const byIdCatalog = useCardsById(true, fullCatalog, binderCardIds);
  const catalog = fullCatalog ?? byIdCatalog;
  const cutWarnings = useMemo(() => printCutWarnings(binder), [binder]);
  // Printing your OWN binder is this binder's one-time purchase (`pdf_binder:<id>`). Before that,
  // everyone can PREVIEW their own binder: the real sheets, watermarked and at half resolution,
  // shown as pictures (PrintPreview). The premade example is now only for a binder with nothing
  // in it to preview.
  //
  // The one-time purchase is a SNAPSHOT license (see data/pdfSnapshot.ts): it covers the binder
  // as it is when the purchase is spent (first download), forever. Editing the binder afterwards
  // requires a new unlock (or a plan) to print the edited version — the purchased version stays
  // downloadable from its archive.
  const {
    hasFullPrint,
    products,
    limits,
    interval,
    periodStart,
    termAllocation,
    loading: entLoading,
    refresh,
  } = useTier();
  const purchased = products.includes(`pdf_binder:${binder.id}`);

  // Back from Stripe checkout ON THIS PAGE (?checkout=success): the webhook grant lags the
  // redirect by a few seconds and nothing else re-polls the tier read here (only
  // /subscriptions does) — so poll until the purchase shows up, or give up quietly.
  //
  // `cameFromCheckout` also drives the celebration: read ONCE at mount (the URL can't change
  // under this sheet), so the modal fires when the grant lands on this visit and never on a
  // later re-open of an already-purchased binder. Lazy state, not an effect — setting it in the
  // effect would be a cascading-render setState.
  // MIC-084: one-shot (lib/checkoutReturn). Consumed when the "ready" modal closes, so reopening
  // the sheet, or the binder later, says nothing.
  const [cameFromCheckout] = useState(() => Platform.OS === 'web' && checkoutResult() === 'success');
  const [celebrated, setCelebrated] = useState(false);
  useEffect(() => {
    if (!cameFromCheckout || purchased) return;
    let polls = 0;
    const id = setInterval(() => {
      refresh();
      if (++polls >= 10) clearInterval(id);
    }, 2000);
    return () => clearInterval(id);
  }, [cameFromCheckout, purchased, refresh]);
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [buying, setBuying] = useState(false);
  const [exBusy, setExBusy] = useState(false);
  // pdfPath of the purchased version currently downloading (one at a time), or null.
  const [archBusyPath, setArchBusyPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The pending consequential action awaiting the user's explicit CONFIRM (nothing spends a
  // credit, locks a snapshot, or leaves for checkout on first click):
  //  'credit' → subscriber spends 1 included print on this version
  //  'spend'  → a one-time purchase locks onto the binder's current version
  //  'buy'    → leave for Stripe checkout (the BINDER_PDF_PRICE unlock)
  //  'pool'   → yearly subscriber releases the whole year's prints at once (IRREVERSIBLE)
  const [confirming, setConfirming] = useState<null | 'credit' | 'spend' | 'buy' | 'pool'>(null);
  /** MIC-086 round 3: the free-code line stays folded behind a small 'Have a code?' link. */
  const [codeOpen, setCodeOpen] = useState(false);
  // Where this binder's printed/purchased VERSIONS stand (subscribers archive credit prints the
  // same way purchases archive spends, so both get free re-downloads); null while resolving.
  const [pStatus, setPStatus] = useState<PurchaseStatus | null>(null);
  useEffect(() => {
    // Any signed-in user can have archived versions (past purchases/credit prints survive
    // plan lapses and even binder edits) — always resolve them, so the list never vanishes.
    if (!isSignedIn) return;
    let live = true;
    purchaseStatus(binder)
      .then((s) => {
        if (live) setPStatus(s);
      })
      .catch(() => {
        if (live) setPStatus({ state: 'unspent', versions: [] }); // failure must not brick a paid unlock
      });
    return () => {
      live = false;
    };
  }, [isSignedIn, purchased, hasFullPrint, binder]);
  const pState = pStatus?.state ?? null;
  const versions = pStatus?.versions ?? [];
  // Binder currently matches an already-printed/purchased version → that document is paid for;
  // regenerating it is a FREE re-download for everyone (no credit, no purchase).
  const versionPaidFor = pState === 'current';


  // Subscriber print credits: the included allocation for the CURRENT window — normally this
  // billing month (PRO 1 / VIP 3), or the whole term at once (PRO 12 / VIP 36 on a full year,
  // less if they upgraded mid-term — see term_print_allocation) for a yearly
  // subscriber who released their pool. Only a CONFIRMED credit spend records usage. Infinity
  // (flag off) = no credit language at all.
  const allowance = usePrintAllowance({
    enabled: hasFullPrint,
    includedPerMonth: limits.includedPrintsPerMonth,
    interval,
    periodStart,
    termAllocation,
  });
  const { metered, left: creditsLeft, offer: poolOffer, window: printWindow } = allowance;
  const printsUsed = allowance.used;
  const allocation = printWindow?.allocation ?? limits.includedPrintsPerMonth;
  // Every "N left …" / "renews …" line has to name the right window or the numbers read as a bug.
  const periodWord = printWindow?.kind === 'year' ? 'this year' : 'this month';

  // Cards the user owns (My collection) — owned placeholders print green when the toggle is
  // on, so the cut sheet doubles as a pull-list (green = go grab it) + want-list (gray).
  const [ownedIds, setOwnedIds] = useState<Set<string> | null>(null);
  const [colorOwned, setColorOwned] = useState(true);
  useEffect(() => {
    if (!isSignedIn) return;
    let live = true;
    fetchUserCards()
      .then((rows) => {
        if (live) setOwnedIds(new Set(rows.filter((r) => r.quantity > 0).map((r) => r.cardId)));
      })
      .catch(() => {}); // no collection is fine, everything prints gray
    return () => {
      live = false;
    };
  }, [isSignedIn]);

  const effectiveOwned = colorOwned ? (ownedIds ?? undefined) : undefined;
  /**
   * MATS (owner, 2026-10-26): the pages shown in the art view can print their cards as mats, a
   * frame with the art window cut out that the real card slides in behind (placeholderPdf.ts
   * header). Offered only when the binder has such a page, and on by default then. The colour is
   * the mat's: black as on screen, or white for no ink.
   */
  // The binder's own view counts too (every page inherits it), and a pocket's (MIC-114).
  const hasArtView = useMemo(
    () => !!binder.pageStyle?.artView || binder.pages.some((p) => p.artView === 'window' || p.artView === 'connected' || p.slots.some((s) => s.artView === 'window')),
    [binder.pages, binder.pageStyle?.artView],
  );
  // On by default for a binder shown in the art view (owner, 2026-10-26: the Collect page's art
  // window choice is a choice to print mats); black as on screen, white a tap away.
  const [matChoice, setMatChoice] = useState<'off' | 'look'>(() => (hasArtView && MATS_PRINT ? 'look' : 'off'));
  const mats: MatColor | undefined = MATS_PRINT && hasArtView && matChoice !== 'off' ? matChoice : undefined;
  /**
   * EVERY GAME'S CARDS, NOT POKÉMON'S ALONE (2026-09-20). The builder asks one lookup for a name,
   * set and number, and it was handed Pokémon's catalog, so a One Piece or Lorcana pocket printed
   * as "Unknown card" on a sheet someone paid for. This is the same lookup with the app's other
   * games behind it (lib/otherGame), which is how those pockets are named everywhere else. The
   * version is a dependency on purpose: a miss starts that game's catalog loading, and the counts
   * have to be taken again when it lands.
   */
  const otherVersion = useSyncExternalStore(subscribeOtherGame, otherGameVersion, otherGameVersion);
  // The frame table (lib/frames): a mat's hole is the card's own frame. Only fetched once mats are on.
  const frames = useFrames(!!mats);
  const cardMeta = useMemo(
    () => (catalog ? { version: otherVersion, getCard: (id: string) => catalog.getCard(id) ?? otherGameCard(id, true) } : null),
    [catalog, otherVersion],
  );
  /** Before a file is built: make sure any game this binder needs has actually arrived. */
  const ensureOtherGames = useCallback(
    async (source: Pick<DemoBinder, 'pages'>) => {
      if (!catalog) return;
      const stranger = source.pages.some((p) =>
        p.slots.some((s) => s.cardId && /^\d+$/.test(s.cardId) && !catalog.getCard(s.cardId) && !otherGameCatalogFor(s.cardId)),
      );
      if (stranger) await loadOtherGameCatalog();
    },
    [catalog],
  );
  const collected = useMemo(
    () => (cardMeta ? collectFillTiles(binder, cardMeta, effectiveOwned, mats, frames) : null),
    [binder, cardMeta, effectiveOwned, mats, frames],
  );
  const counts = collected?.counts ?? null;
  const sheets = counts?.sheets ?? 0;
  // The PDFs the download holds (owner, 2026-10-27: say exactly how many and which), from the
  // counts, so the list is right before anything is built and matches the zip to the file.
  const fileList = useMemo(() => (counts ? describeFiles(counts) : []), [counts]);
  const downloadSummary = describeDownload(fileList);
  // The download that runs by itself back from checkout: started, then done (see the effect below `download`).
  const [autoStarted, setAutoStarted] = useState(false);
  const [autoDownloaded, setAutoDownloaded] = useState(false);

  const ownedCount = counts?.ownedCards ?? 0;

  /**
   * Generate + save the PDF. `credit: true` = a CONFIRMED subscriber credit spend (records
   * usage, archives the version); `spend: true` = a CONFIRMED one-time-purchase spend (archives
   * the version, no usage record). Free re-downloads of an already-paid version pass neither —
   * usage is only ever bumped by an explicit confirmation.
   */
  const download = async (opts: { credit?: boolean; spend?: boolean; stay?: boolean } = {}) => {
    if (!catalog || !counts || counts.total === 0 || busy) return;
    setConfirming(null);
    setBusy(true);
    setError(null);
    if (opts.stay) setAutoStarted(true);
    track('print.download', { credit: !!opts.credit, spend: !!opts.spend, pockets: counts.total });
    try {
      // A plain-paper placeholders PDF and a matte-cardstock art PDF (either omitted if the binder
      // has none of that kind), plus the instructions as their own PDF, last in the list.
      await ensureOtherGames(binder);
      const files = await buildFillSheetPdfs(binder, cardMeta ?? catalog, {
        ownedIds: effectiveOwned,
        mats,
        frames: frames ?? getFrames(),
        matArt: printMatsForPage,
        // Art pixels: direct CORS fetch → art-proxy edge fn fallback → webp/canvas convert.
        loadImage: createWebArtLoader(),
      });
      if (files.length === 0) throw new Error('This binder has nothing to print yet.');

      // Spend the included credit BEFORE handing over the file (record-then-download): the RPC
      // checks the window allowance and inserts the ledger row atomically, so a spent-out window is
      // refused HERE — preventing the download — instead of the refusal trailing a PDF the user
      // already has. Files are built first (a build failure must not burn a credit), but nothing is
      // saved until the credit is secured. Usage bumps ONLY on a confirmed credit spend — never on
      // free re-downloads or purchases ('spend' gates on the paid unlock, not credits).
      let recorded: RecordedPrint | null = null;
      if (opts.credit) {
        try {
          recorded = await recordPrintEvent({ binderId: binder.id, sheets });
        } catch (e) {
          if (e instanceof PrintCapExceededError) {
            // Out of credits for this window (e.g. another tab just spent the last one). Reconcile
            // the meter to the server's truth — reload re-resolves to 0 left and the sheet falls
            // back to the existing out-of-credits UI — and DON'T hand over the file.
            allowance.reload();
            return;
          }
          throw e; // unexpected failure → surfaced by the catch below as an error message
        }
        // A soft failure (network/other) returns null: fall through to the download rather than
        // block a paying customer over a transient blip — under-counting is the accepted soft-fail
        // direction (see 20260724040000_authoritative_metering.sql).
      }

      // Credit secured (or this isn't a metered spend) — hand over the file(s) now.
      await saveFillSheetFiles(files, fileStem(binder.title));
      // Confirmed spends (credit OR purchase) archive this version so it re-downloads free
      // forever — the version list below is the "print a previous version" surface. The snapshot
      // regenerates from stored content on re-download, so archiving the first file's bytes (a
      // PRINT file: the instructions come last) is a best-effort fallback; `sheets` stays the
      // TOTAL across the print files.
      if (opts.credit || opts.spend) {
        const v = await spendPurchase(binder, files[0].bytes, sheets).catch(() => null);
        setPStatus((prev) => ({
          state: 'current',
          versions: v
            ? [v, ...(prev?.versions ?? []).filter((p) => p.fingerprint !== v.fingerprint)]
            : (prev?.versions ?? []),
        }));
      }
      // Reflect the spend — the RPC's authoritative counts when we have them, else an optimistic bump.
      if (opts.credit) {
        allowance.noteSpent(recorded);
      }
      onDone?.({ sheets, files: files.length, summary: downloadSummary });
      // `stay`: the download that runs by itself back from checkout leaves the sheet up, under the
      // unlocked celebration, which says the files are already on disk.
      if (!opts.stay) onClose();
      else setAutoDownloaded(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /**
   * BACK FROM CHECKOUT, THE FILES COME BY THEMSELVES (owner, 2026-10-27). It took Print, then
   * closing the preview, then Download, then a confirm to get the thing just paid for. Now, when
   * the purchase lands on the visit back from Stripe and is unspent, the download runs once, locks
   * the unlock to this version, and the celebration says the files are on disk. Needs the catalog
   * and counts (the effect waits for them), and never runs for a purchase found on a later visit.
   */
  const autoRan = useRef(false);
  useEffect(() => {
    if (!cameFromCheckout || !purchased || pState !== 'unspent' || autoRan.current) return;
    if (!catalog || !counts || counts.total === 0 || busy) return;
    // Off the render path: the download sets state as it goes, which an effect body may not.
    const t = setTimeout(() => {
      if (autoRan.current) return;
      autoRan.current = true;
      track('print.auto_download', { binder_id: binder.id });
      void download({ spend: true, stay: true });
    }, 0);
    return () => clearTimeout(t);
    // `download` is recreated every render; the guards above are the real dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameFromCheckout, purchased, pState, catalog, counts, busy]);

  /** Download one purchased version (every spent purchase stays downloadable forever). We
   *  REGENERATE whenever the version's content is recoverable — from its frozen snapshot, or
   *  from the live binder when the fingerprint still matches — so the color-owned toggle
   *  always applies with the user's CURRENT collection. Only unrecoverable old rows fall back
   *  to the archived bytes. */
  const downloadArchived = async (version: PurchasedVersion) => {
    if (archBusyPath) return;
    setArchBusyPath(version.pdfPath ?? 'pending');
    setError(null);
    track('print.download', { archived: true });
    try {
      const stamp = new Date(version.spentAt).toISOString().slice(0, 10);
      const stem = `${fileStem(binder.title)} (purchased ${stamp})`;
      const source = version.content
        ? {
            ...binder,
            title: version.content.title ?? binder.title,
            layoutStyle: version.content.layoutStyle,
            pages: version.content.pages,
          }
        : (await binderFingerprint(binder)) === version.fingerprint
          ? binder // pre-column row, but the live binder IS this version, regenerate from it
          : null;
      if (source && catalog) {
        // Recoverable version → regenerate BOTH files (placeholders + art) with current options.
        await ensureOtherGames(source);
        const files = await buildFillSheetPdfs(source, cardMeta ?? catalog, {
          ownedIds: effectiveOwned,
          mats,
          frames: frames ?? getFrames(),
          matArt: printMatsForPage,
          loadImage: createWebArtLoader(),
        });
        if (files.length === 0) throw new Error('This purchased version has nothing to print.');
        await saveFillSheetFiles(files, stem);
      } else {
        // Unrecoverable legacy row: fall back to the single archived PDF from when it was bought.
        const blob = await downloadPurchasedPdf(version);
        if (!blob) throw new Error('Your purchased PDF couldn’t be found. Contact support and we’ll sort it out.');
        saveBytes(new Uint8Array(await blob.arrayBuffer()), `${stem}.pdf`);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setArchBusyPath(null);
    }
  };

  /** Launch the one-time purchase for THIS binder (first buy and buy-again after edits).
   *  Only ever called from a CONFIRMED 'buy' action — never straight off a button. */
  const buyBinderPdf = () => {
    if (buying) return;
    setConfirming(null);
    setBuying(true);
    setError(null);
    // MIC-084: come back to the page Print was opened from.
    startCheckout(BINDER_PDF_LOOKUP_KEY, { binderId: binder.id, surface: 'print_gate', returnParams: returnPage ? { page: String(returnPage) } : undefined })
      .catch((e) => setError((e as Error).message))
      .finally(() => setBuying(false));
  };

  /** The inline confirmation step for every consequential action (credit / spend / buy / pool). */
  const poolTotal = poolOffer.state === 'none' ? 0 : poolOffer.total;
  const confirmCopy: Record<
    'credit' | 'spend' | 'buy' | 'pool',
    { title: string; body: string; cta: string }
  > = {
    credit: {
      title: 'Use 1 included print?',
      body: `This spends 1 of your ${Number.isFinite(allocation) ? allocation : ''} included prints for ${periodWord} on this binder as it is right now. This version stays re-downloadable free, forever.`,
      cta: 'Use 1 print',
    },
    pool: {
      title: ANNUAL_POOL.title(poolTotal),
      body: ANNUAL_POOL.body(poolTotal, limits.includedPrintsPerMonth),
      cta: ANNUAL_POOL.cta(poolTotal),
    },
    spend: {
      title: 'Lock your unlock to this version?',
      body: `This download locks your ${BINDER_PDF_PRICE} unlock to the binder as it is right now. Download this version again anytime, forever. Printing future edits needs a new unlock.`,
      cta: 'Download and lock in',
    },
    buy: {
      title: `Unlock this binder for ${BINDER_PDF_PRICE}?`,
      body: 'You will be taken to secure Stripe checkout. The one-time unlock covers this binder as it is today, yours to re-download forever.',
      cta: 'Continue to checkout',
    },
  };
  const runConfirmed = () => {
    if (confirming === 'credit') void download({ credit: true });
    else if (confirming === 'spend') void download({ spend: true });
    else if (confirming === 'buy') buyBinderPdf();
    else if (confirming === 'pool') {
      // Stay on the sheet: releasing the pool re-resolves the window in place, so the button
      // below turns straight back into "Use 1 included print" with the year's count.
      setConfirming(null);
      void allowance.unlock();
    }
  };

  // Free teaser: the curated sample binder (4 placeholder pages + 2 art pages), so non-payers see
  // the exact format — and BOTH output files (plain-paper placeholders + matte-cardstock art) —
  // without printing their own binders. See src/data/exampleFillSheetBinder.ts.
  // Arm the example download. Generation is DEFERRED to the effect below so the free example is
  // never hidden behind a slow/cold catalog load — the button stays visible and just shows a
  // spinner ("Preparing…") until the catalog is ready, then generates and downloads.
  const downloadExample = () => {
    if (exBusy) return;
    track('demo.print', { surface: 'print_gate' });
    setError(null);
    setExBusy(true);
  };
  const exRunning = useRef(false);
  useEffect(() => {
    if (!exBusy || !catalog || exRunning.current) return;
    exRunning.current = true;
    let live = true;
    (async () => {
      try {
        // The example carries its own "owned" set so the colour option is demonstrated even for a
        // visitor with no collection; the toggle above still governs it.
        const files = await buildFillSheetPdfs(EXAMPLE_FILL_SHEET_BINDER, catalog, {
          loadImage: createWebArtLoader(),
          ownedIds: colorOwned ? EXAMPLE_FILL_SHEET_OWNED : undefined,
        });
        await saveFillSheetFiles(files, 'michi example');
      } catch (e) {
        if (live) setError((e as Error).message);
      } finally {
        exRunning.current = false;
        if (live) setExBusy(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [exBusy, catalog, colorOwned]);

  // PREVIEW YOUR PRINT (owner, 2026-09-21). The person's own binder, built by the real builder in
  // preview mode: watermarked, art at half the pixels, no instructions file. It is shown as
  // pictures and never handed over as a file (PrintPreview). Armed like the example above, so the
  // button is never hidden behind a cold catalog: the modal opens at once and says it is working.
  const [previewOpen, setPreviewOpen] = useState(previewAtOpen);
  const [previewFiles, setPreviewFiles] = useState<FillSheetPdf[] | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewTracked = useRef(false);
  useEffect(() => {
    if (!previewAtOpen || previewTracked.current) return;
    previewTracked.current = true;
    track('print.preview', { surface: 'print_key', binder_id: binder.id });
  }, [previewAtOpen, binder.id]);
  const openPreview = () => {
    track('print.preview', { surface: 'print_gate', binder_id: binder.id });
    setPreviewFiles(null);
    setPreviewError(null);
    setPreviewRun((n) => n + 1);
    setPreviewOpen(true);
  };
  /**
   * ONE BUILD PER OPEN (2026-10-23). The build used to be an effect on `cardMeta` and
   * `effectiveOwned`, and the first thing it does, `ensureOtherGames`, loads every other game's
   * catalog, bumping `cardMeta` once per game. Each bump re-ran the effect: the cleanup marked the
   * running build dead, the re-run bailed on the running flag, and the finished files were thrown
   * away with nothing left to start again. An eight-game binder spun forever. Now the open is the
   * only trigger (plus the catalog arriving), and the build reads the lookup, the owned set and the
   * binder through refs at the moment it needs them.
   */
  const previewInputs = useRef({ binder, cardMeta, effectiveOwned, mats, ensureOtherGames });
  useEffect(() => {
    previewInputs.current = { binder, cardMeta, effectiveOwned, mats, ensureOtherGames };
  }, [binder, cardMeta, effectiveOwned, mats, ensureOtherGames]);
  const [previewRun, setPreviewRun] = useState(0);
  const catalogReady = !!cardMeta;
  useEffect(() => {
    if (!previewOpen || !catalogReady) return;
    let live = true;
    (async () => {
      try {
        const { binder: source, ensureOtherGames: ensure } = previewInputs.current;
        await ensure(source);
        // Read again AFTER the other games landed: `cardMeta` is a new lookup by then.
        const { cardMeta: meta, effectiveOwned: owned, mats: matsNow } = previewInputs.current;
        if (!meta) throw new Error('The card catalog is not loaded yet. Try again in a moment.');
        const files = await buildFillSheetPdfs(source, meta, {
          ownedIds: owned,
          mats: matsNow,
          // The same holes and mats as the file (MIC-114: the preview shows what is bought).
          frames: getFrames(),
          matArt: printMatsForPage,
          loadImage: createWebArtLoader({ preview: true }),
          preview: true,
        });
        if (live) setPreviewFiles(files);
      } catch (e) {
        if (live) setPreviewError((e as Error).message);
      }
    })();
    return () => {
      live = false;
    };
  }, [previewOpen, previewRun, catalogReady]);

  // PRO-trial offer attribution for this surface. The offer (TrialCta) only renders for eligible
  // users; mark when it was actually shown, and when a start was initiated, so dismissing the sheet
  // records pro.offer_declined ONLY when a real, unstarted impression is being walked away from.
  const offerShown = useRef(false);
  const trialStarted = useRef(false);
  const markOfferShown = useCallback(() => {
    offerShown.current = true;
  }, []);
  const markTrialStarted = useCallback(() => {
    trialStarted.current = true;
  }, []);
  const closeWithDecline = useCallback(() => {
    if (offerShown.current && !trialStarted.current) {
      trackProOfferDeclined('print_gate');
    }
    onClose();
  }, [onClose]);

  // MIC-086 ('dev', ?dev=1): the same sheet on the one modal shell. Every hook, handler and money
  // rule above is shared; this only lays it out: the sheets first, status as a checklist, the price
  // in one line, ONE primary in the footer (the free preview beside it), rare options folded.
  if (shell) {
    const ready = Platform.OS === 'web' && !guestGated;
    const empty = !!counts && counts.total === 0;
    const sheetWord = `${sheets} ${sheets === 1 ? 'sheet' : 'sheets'}`;
    const noFile = busy || !counts || counts.total === 0;
    type Plan = { primary?: ModalAction; price?: { text: string; amount: string }; note?: string; extra?: 'trial' | 'code' | 'pool' };
    const plan: Plan = (() => {
      if (!ready || empty) return {};
      if (versionPaidFor) return { primary: { label: `Download ${sheetWord}`, onPress: () => void download(), disabled: noFile, testID: 'print-v2-primary' }, price: { text: 'Already yours · re-downloads free', amount: 'Free' } };
      if (purchased && pState === null) return { primary: { label: 'Checking your unlock', onPress: () => {}, busy: true } };
      if (purchased && pState === 'unspent')
        return { primary: { label: `Download ${sheetWord}`, onPress: () => setConfirming('spend'), disabled: noFile, testID: 'print-v2-primary' }, price: { text: 'Your unlock covers this version', amount: 'Paid' } };
      if (hasFullPrint && !metered) return { primary: { label: `Download ${sheetWord}`, onPress: () => void download(), disabled: noFile, testID: 'print-v2-primary' }, price: { text: 'Included in your plan', amount: 'Free' } };
      if (hasFullPrint && printsUsed === null) return { primary: { label: 'Checking your prints', onPress: () => {}, busy: true } };
      if (hasFullPrint && creditsLeft > 0)
        return {
          primary: { label: `Download ${sheetWord}`, onPress: () => setConfirming('credit'), disabled: noFile, testID: 'print-v2-primary' },
          price: { text: `1 included print · ${creditsLeft} of ${allocation} left`, amount: 'Free' },
          extra: poolOffer.state === 'available' ? 'pool' : undefined,
        };
      if (hasFullPrint) {
        if (poolOffer.state === 'available')
          return { primary: { label: `Use my ${poolOffer.total} prints for the year`, onPress: () => setConfirming('pool'), busy: allowance.unlocking, testID: 'print-v2-primary' }, note: `You’ve used your ${allocation} included ${allocation === 1 ? 'print' : 'prints'} ${periodWord}. ${poolOffer.total} are paid for this year.`, extra: 'code' };
        return {
          primary: CHECKOUT_OPEN ? { label: `Unlock this binder · ${BINDER_PDF_PRICE}`, onPress: () => setConfirming('buy'), busy: buying, testID: 'print-v2-primary' } : undefined,
          note:
            poolOffer.state === 'needsFirstPrint'
              ? ANNUAL_POOL.needsFirstPrint(poolOffer.total)
              : `You’ve used your ${allocation} included ${allocation === 1 ? 'print' : 'prints'} ${periodWord}. They renew ${printWindow?.kind === 'year' ? 'when your plan renews' : 'next billing month'}.`,
          extra: 'code',
        };
      }
      if (entLoading || ((purchased || hasFullPrint) && pState === null)) return { primary: { label: 'Checking', onPress: () => {}, busy: true } };
      if (purchased && pState === 'edited')
        return {
          primary: CHECKOUT_OPEN ? { label: `Unlock this version · ${BINDER_PDF_PRICE}`, onPress: () => setConfirming('buy'), busy: buying, testID: 'print-v2-primary' } : undefined,
          note: `This binder changed since you bought its PDF. Your bought ${versions.length === 1 ? 'version is' : 'versions are'} below.`,
          extra: 'code',
        };
      if (CHECKOUT_OPEN)
        return { primary: { label: `Unlock · ${BINDER_PDF_PRICE}`, onPress: () => setConfirming('buy'), busy: buying, testID: 'print-v2-primary' }, price: { text: 'One time · yours to keep', amount: BINDER_PDF_PRICE }, extra: 'trial' };
      return { note: `The print-ready PDF is ${BINDER_PDF_PRICE} a binder. Purchases aren’t open quite yet.` };
    })();
    // The confirm step takes the footer: Cancel on the left, the named spend on the right.
    const confirm = confirming ? confirmCopy[confirming] : null;
    const primary: ModalAction | undefined = confirm
      ? { label: confirm.cta, onPress: runConfirmed, busy: busy || buying || (confirming === 'pool' && allowance.unlocking), testID: 'print-v2-confirm' }
      : busy
        ? { label: 'Making your PDF', onPress: () => {}, busy: true }
        : plan.primary;
    const secondary: ModalAction | undefined = confirm
      ? { label: 'Cancel', onPress: () => setConfirming(null), testID: 'print-v2-cancel' }
      : !ready
        ? { label: 'Close', onPress: closeWithDecline }
        : empty
          ? { label: exBusy ? 'Making example' : 'Free example', onPress: downloadExample, busy: exBusy, testID: 'print-v2-example' }
          : { label: 'Free preview', onPress: openPreview, disabled: !counts, testID: 'print-v2-preview' };
    const checks: { tone: CheckTone; text: string; key: string }[] = [];
    if (counts && counts.total > 0) {
      const parts = [
        `${counts.cards} ${counts.cards === 1 ? 'placeholder' : 'placeholders'}`,
        counts.art ? `${counts.art} art ${counts.art === 1 ? 'piece' : 'pieces'}` : '',
        counts.inserts ? `${counts.inserts} ${counts.inserts === 1 ? 'insert' : 'inserts'}` : '',
        counts.mats ? `${counts.mats} ${counts.mats === 1 ? 'mat' : 'mats'}` : '',
      ].filter(Boolean);
      checks.push({ key: 'n', tone: 'ok', text: `${parts.join(', ')} on ${sheetWord}` });
      if (colorOwned && ownedCount > 0) checks.push({ key: 'own', tone: 'ok', text: `${ownedCount} cards you own print in green` });
      if (counts.art > 0 && counts.artSheetsSpaced > counts.artSheets)
        checks.push({ key: 'opt', tone: 'ok', text: `Packed onto ${counts.artSheets} cardstock ${counts.artSheets === 1 ? 'sheet' : 'sheets'} instead of ${counts.artSheetsSpaced}, about $${((counts.artSheetsSpaced - counts.artSheets) * CARDSTOCK_SHEET_USD).toFixed(2)} saved` });
      if (cutWarnings.length) checks.push({ key: 'cut', tone: 'warn', text: `${cutWarnings.length === 1 ? 'One art piece' : `${cutWarnings.length} art pieces`} won’t fit a pocket whole, so the sheet cuts ${cutWarnings.length === 1 ? 'it' : 'them'}` });
      checks.push({ key: 'scale', tone: 'info', text: 'Print at 100% scale, cut on the guides, slide into the sleeves' });
    }
    const facePages = binder.pages.filter((p) => p.slots.some((sl) => sl.cardId || sl.imageUrl)).slice(0, 3);
    const overlays = (
      <>
        {previewOpen ? (
          // Round 6 (40): the buy button is the preview shell's footer primary.
          <ShellPrintPreview
            files={previewFiles}
            preparing={!previewFiles && !previewError}
            error={previewError}
            onClose={() => setPreviewOpen(false)}
            primary={
              purchased && pState !== 'edited'
                ? undefined
                : CHECKOUT_OPEN
                  ? {
                      label: `Get the print-ready PDF · ${BINDER_PDF_PRICE}`,
                      onPress: () => {
                        setPreviewOpen(false);
                        setConfirming('buy');
                      },
                      busy: buying,
                      testID: 'print-preview-buy',
                    }
                  : undefined
            }
          />
        ) : null}
        <PdfUnlockedModal
          visible={cameFromCheckout && purchased && !celebrated}
          binderTitle={binder.title}
          files={fileList}
          downloaded={autoDownloaded}
          downloading={busy && autoStarted && !autoDownloaded}
          onClose={() => {
            setCelebrated(true);
            consumeCheckoutResult();
          }}
        />
      </>
    );
    // Round 6 (39): a guest gets the message as a Lede and the auth action as the footer's primary.
    if (guestGated) {
      return (
        <>
          <PrintGuestSheet
            subtitle={counts && counts.total > 0 ? `${sheetWord} at real card size, to slip into your sleeves.` : 'Cut-ready sheets at real card size.'}
            onClose={closeWithDecline}
          />
          {overlays}
        </>
      );
    }
    // Round 6 (39): "Sheet options" holds only settings; the download line and the footnote sit under it.
    const ownedOption = !!ownedIds && ownedIds.size > 0 && !!counts && counts.total > 0;
    const matsOption = MATS_PRINT && hasArtView && !!counts && counts.total > 0;
    return (
      <>
        <ModalShell
          title="Print fill sheets"
          subtitle={counts && counts.total > 0 ? `${sheetWord} at real card size, to slip into your sleeves.` : 'Cut-ready sheets at real card size.'}
          onClose={closeWithDecline}
          primary={primary}
          secondary={secondary}
          testID="print-v2">
          {Platform.OS !== 'web' ? (
            <Text style={pv.hint}>Printing is on the web app for now. Open michi-maker.com to print this binder.</Text>
          ) : (
            <>
              {facePages.length ? (
                <View style={pv.paper} testID="print-v2-paper">
                  {facePages.map((pg, i) => (
                    <View key={pg.id} style={[pv.sheet, facePages.length > 1 && i !== Math.floor(facePages.length / 2) && (i === 0 ? pv.tiltL : pv.tiltR)]}>
                      <PaperSheet page={pg} width={104} />
                    </View>
                  ))}
                </View>
              ) : null}
              {!catalog && loading ? <LogoLoader label="Loading the card catalog…" /> : null}
              {busy ? <LogoLoader label="Making your PDF…" variant="thinking" /> : null}
              {empty ? (
                <>
                  <Text style={pv.hint}>This binder’s pockets are empty. Nothing to print yet.</Text>
                  <InlineButton
                    label="View the example binder"
                    onPress={() => {
                      onClose();
                      router.push(`/binder/${EXAMPLE_FILL_SHEET_BINDER.id}`);
                    }}
                  />
                </>
              ) : null}
              {checks.length ? <Checklist items={checks} /> : null}
              {cutWarnings.length && counts && counts.total > 0 ? (
                <Field label="Pieces the sheet cuts">
                  {cutWarnings.map((w) => (
                    <Text key={`${w.page}-${w.row}-${w.col}`} style={[pv.hint, pv.bad]}>
                      {printCutWarningText(w)}
                    </Text>
                  ))}
                </Field>
              ) : null}
              {confirm ? (
                <View style={pv.confirm} testID="print-v2-confirm-box">
                  <Text style={pv.confirmTitle}>{confirm.title}</Text>
                  <Text style={pv.hint}>{confirm.body}</Text>
                </View>
              ) : (
                <>
                  {plan.price ? <PriceLine text={plan.price.text} amount={plan.price.amount} /> : null}
                  {plan.note ? <Text style={pv.hint}>{plan.note}</Text> : null}
                  {plan.extra === 'pool' ? <InlineButton label={`Use all ${poolOffer.state === 'none' ? 0 : poolOffer.total} of this year’s prints instead`} onPress={() => setConfirming('pool')} /> : null}
                  {plan.extra === 'trial' ? (
                    <TrialCta message={`New here? ${TRIAL_CTA_TEXT} and print this binder.`} surface="print_gate" onImpression={markOfferShown} onBeforeStart={markTrialStarted} />
                  ) : null}
                  {plan.extra === 'trial' || plan.extra === 'code' ? (
                    codeOpen ? (
                      <Text style={pv.hint} testID="print-v2-code-note">Enter it at checkout under “Add promotion code”. The total goes to $0.00.</Text>
                    ) : (
                      <InlineButton label="Have a code?" onPress={() => setCodeOpen(true)} testID="print-v2-code" />
                    )
                  ) : null}
                  {allowance.error ? <Text style={pv.hint}>{allowance.error}</Text> : null}
                </>
              )}
              {error ? <Text style={[pv.hint, pv.bad]}>{error}</Text> : null}

              {versions.length > 0 ? (
                <Field label="Your printed versions · free to re-download">
                  <PickerList
                    rows={versions.map((v) => {
                      const isBusy = archBusyPath != null && archBusyPath === (v.pdfPath ?? 'pending');
                      return {
                        key: v.fingerprint,
                        title: new Date(v.spentAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
                        detail: isBusy ? 'Downloading…' : `${v.sheets != null ? `${v.sheets} ${v.sheets === 1 ? 'sheet' : 'sheets'} · ` : ''}tap to download`,
                        thumb: <Text style={pv.verGlyph}>⤓</Text>,
                        onPress: () => void downloadArchived(v),
                      };
                    })}
                  />
                </Field>
              ) : null}

              {ownedOption || matsOption ? (
                <MoreOptions
                  title="Sheet options"
                  testID="print-v2-more"
                  summary={ownedOption ? (colorOwned ? 'Owned cards in green' : 'Owned cards in grey') : undefined}>
                  {ownedOption ? (
                    <ToggleRow label="Colour the cards I own" detail="Green on the sheet means go and grab it; grey is still wanted." value={colorOwned} onChange={setColorOwned} testID="print-v2-owned" />
                  ) : null}
                  {matsOption ? (
                    <Field label="Art-view pages" hint={MAT_OPTIONS.find((m) => m.id === matChoice)?.blurb}>
                      <Segmented value={matChoice} options={MAT_OPTIONS.map((m) => ({ value: m.id, label: m.label }))} onChange={setMatChoice} testID="print-v2-mats" />
                    </Field>
                  ) : null}
                </MoreOptions>
              ) : null}
              {fileList.length ? (
                <Field label="The download">
                  <Text style={pv.hint} numberOfLines={1}>{downloadSummary}</Text>
                </Field>
              ) : null}
              <Text style={pv.foot}>Made on your device, for your own collection.</Text>
            </>
          )}
        </ModalShell>
        {overlays}
      </>
    );
  }

  return (
    <DialogCard title="Print fill sheets" onClose={closeWithDecline}>
            {guestGated ? (
              <SignInPerk surface="print_sheet" message="Create a free account to preview your sheets and get the print-ready file." />
            ) : Platform.OS !== 'web' ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                PDF download is available on the web app for now. Open michi-maker.com to print
                this binder’s placeholders.
              </ThemedText>
            ) : (
              <>
                {/* SHORT (owner, 2026-09-17): what you get and what to do with it, in three lines.
                    The file's own cover carries the full instructions. */}
                <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                  Cut-ready PDFs at real card size (2.5″ × 3.5″): card placeholders on plain paper,
                  art on matte cardstock. Print at 100%, cut along the guides, slide in.
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.legalNote}>
                  Made on your device from art you supplied, for your own collection. The rights to
                  that art are yours to hold.
                </ThemedText>

                {!catalog && loading ? (
                  <View style={styles.center}>
                    <LogoLoader label="Loading the card catalog…" />
                  </View>
                ) : null}

                {counts ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    <ThemedText type="smallBold">{counts.cards}</ThemedText> placeholder
                    {counts.cards === 1 ? '' : 's'}
                    {counts.art > 0 ? (
                      <>
                        {' · '}
                        <ThemedText type="smallBold">{counts.art}</ThemedText> art piece
                        {counts.art === 1 ? '' : 's'}
                      </>
                    ) : null}
                    {counts.inserts > 0 ? (
                      <>
                        {' · '}
                        <ThemedText type="smallBold">{counts.inserts}</ThemedText> insert
                        {counts.inserts === 1 ? '' : 's'}
                      </>
                    ) : null}
                    {counts.mats > 0 ? (
                      <>
                        {' · '}
                        <ThemedText type="smallBold">{counts.mats}</ThemedText> mat
                        {counts.mats === 1 ? '' : 's'}
                      </>
                    ) : null}
                    {' · '}
                    <ThemedText type="smallBold">{sheets}</ThemedText> sheet
                    {sheets === 1 ? '' : 's'}
                    {colorOwned && ownedCount > 0 ? (
                      <>
                        {' · '}
                        <ThemedText type="smallBold" style={styles.good}>{ownedCount} owned</ThemedText>, in green
                      </>
                    ) : null}
                  </ThemedText>
                ) : null}
                {fileList.length > 0 ? (
                  // Exactly what the download is (owner, 2026-10-27): each PDF, its size, its paper.
                  <View style={styles.fileList} testID="print-file-list">
                    <ThemedText type="smallBold">
                      {fileList.length === 1 ? 'Your download is 1 PDF' : `Your download is ${fileList.length} PDFs in one zip`}
                    </ThemedText>
                    {fileList.map((f) => (
                      <ThemedText key={f.section} type="small" themeColor="textSecondary">
                        {'• '}
                        <ThemedText type="smallBold">{f.name}</ThemedText>
                        {` · ${f.size}${f.paper ? `, ${f.paper}` : ''}`}
                      </ThemedText>
                    ))}
                  </View>
                ) : null}
                {counts && counts.art > 0 && counts.artSheetsSpaced > counts.artSheets ? (
                  // The print space optimizer: art shares cut lines and folds share the sheets with
                  // the singles, so the cardstock bill is smaller than it was. Priced from
                  // CARDSTOCK_SHEET_USD, a colour print on cardstock rather than a blank sheet, and
                  // written in dollars because at that rate cents would read as a typo. GREEN: it
                  // is the good news on this sheet, as the cut list below is the caution.
                  <View style={styles.goodBox}>
                    <ThemedText type="small" style={styles.good}>
                      <ThemedText type="smallBold" style={styles.good}>Space optimizer:</ThemedText>{' '}
                      {counts.artSheets} cardstock sheet{counts.artSheets === 1 ? '' : 's'} instead of {counts.artSheetsSpaced}, about{' '}
                      <ThemedText type="smallBold" style={styles.good}>${((counts.artSheetsSpaced - counts.artSheets) * CARDSTOCK_SHEET_USD).toFixed(2)}</ThemedText> saved.
                    </ThemedText>
                  </View>
                ) : null}
                {/* WHAT A REAL POCKET MAKES OF THE ART (owner, 2026-09-17). The page may hold any
                    shape of art; a side-load pocket takes a single or a folded pair, so the sheet
                    cuts anything else down and this says which pieces, where, and into what. */}
                {cutWarnings.length > 0 ? (
                  <View style={styles.cutWarn} testID="print-cut-warnings">
                    <ThemedText type="smallBold" style={styles.bad}>
                      {cutWarnings.length === 1 ? 'One art piece' : `${cutWarnings.length} art pieces`} will not fit a real pocket as one piece, so the sheet cuts them:
                    </ThemedText>
                    {cutWarnings.map((w) => (
                      <ThemedText key={`${w.page}-${w.row}-${w.col}`} type="small" style={styles.bad}>
                        {printCutWarningText(w)}
                      </ThemedText>
                    ))}
                  </View>
                ) : null}
                {MATS_PRINT && hasArtView && counts && counts.total > 0 ? (
                  <View style={styles.matsBlock} testID="print-mats">
                    <ThemedText type="smallBold">Art-view pages as mats</ThemedText>
                    <Seg options={MAT_OPTIONS} value={matChoice} onChange={setMatChoice} />
                    <ThemedText type="small" themeColor="textSecondary">
                      A mat is cardstock with the art window cut out, printed as the page shows it. The card slides in behind it. No card art is printed. Mats come as their own file; the instructions name the paper.
                    </ThemedText>
                  </View>
                ) : null}
                {ownedIds && ownedIds.size > 0 && counts && counts.total > 0 ? (
                  <Pressable
                    onPress={() => setColorOwned((v) => !v)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: colorOwned }}
                    style={styles.toggleRow}
                    hitSlop={4}>
                    <View style={[styles.toggleBox, colorOwned && styles.toggleBoxOn]}>
                      {colorOwned ? <Text style={styles.toggleTick}>✓</Text> : null}
                    </View>
                    <ThemedText type="small" themeColor="textSecondary">
                      Color the cards I already own
                    </ThemedText>
                  </Pressable>
                ) : null}
                {counts && counts.total === 0 ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    This binder’s pockets are empty. Nothing to print yet.
                  </ThemedText>
                ) : null}

                {busy ? (
                  // PDF generation is the long processing funnel — brand the wait instead of a
                  // button spinner.
                  <View style={styles.center}>
                    <LogoLoader label="Generating your PDF…" variant="thinking" />
                  </View>
                ) : confirming ? (
                  // ── the confirmation step — nothing consequential happens on first click ──
                  <View style={styles.confirmBox}>
                    <ThemedText type="smallBold">{confirmCopy[confirming].title}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                      {confirmCopy[confirming].body}
                    </ThemedText>
                    <View style={styles.confirmRow}>
                      <Pressable
                        onPress={() => setConfirming(null)}
                        style={({ pressed }) => [styles.cancelBtn, pressed && styles.dim]}>
                        <Text style={styles.exampleBtnText}>Cancel</Text>
                      </Pressable>
                      <Pressable
                        onPress={runConfirmed}
                        disabled={busy || buying}
                        style={({ pressed }) => [styles.btn, styles.confirmBtn, (pressed || busy || buying) && styles.dim]}>
                        {busy || buying ? (
                          <ActivityIndicator color={Palette.accentText} />
                        ) : (
                          <Text style={styles.btnText}>{confirmCopy[confirming].cta}</Text>
                        )}
                      </Pressable>
                    </View>
                  </View>
                ) : versionPaidFor ? (
                  // Binder matches an already-paid version (credit print or purchase) — free.
                  <>
                    <Pressable
                      onPress={() => void download()}
                      disabled={busy || !counts || counts.total === 0}
                      style={({ pressed }) => [
                        styles.btn,
                        (pressed || busy || !counts || counts.total === 0) && styles.dim,
                      ]}>
                      {busy ? (
                        <ActivityIndicator color={Palette.accentText} />
                      ) : (
                        <Text style={styles.btnText}>Download PDF · already yours, free</Text>
                      )}
                    </Pressable>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                      You already printed this exact version, re-downloads are always free.
                    </ThemedText>
                  </>
                ) : purchased && pState === null ? (
                  // This binder was BOUGHT — resolve where the purchase stands before showing
                  // any credit/upgrade UI (a paid unlock always beats spending a credit).
                  <View style={styles.center}>
                    <ActivityIndicator />
                  </View>
                ) : purchased && pState === 'unspent' ? (
                  // An unspent (or re-armed) purchase for THIS binder: use it first — even for
                  // PRO/VIP, the unlock is already paid for and credits keep for other binders.
                  <>
                    <Pressable
                      onPress={() => setConfirming('spend')}
                      disabled={busy || !counts || counts.total === 0}
                      style={({ pressed }) => [
                        styles.btn,
                        (pressed || busy || !counts || counts.total === 0) && styles.dim,
                      ]}>
                      <Text style={styles.btnText}>Download</Text>
                    </Pressable>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                      Your unlock covers this binder as it is right now. Downloading locks in
                      this version, re-download it anytime, forever.
                    </ThemedText>
                  </>
                ) : hasFullPrint && !metered ? (
                  // Unlimited included prints (enforcement off) — the plain subscriber button.
                  <Pressable
                    onPress={() => void download()}
                    disabled={busy || !counts || counts.total === 0}
                    style={({ pressed }) => [
                      styles.btn,
                      (pressed || busy || !counts || counts.total === 0) && styles.dim,
                    ]}>
                    {busy ? (
                      <ActivityIndicator color={Palette.accentText} />
                    ) : (
                      <Text style={styles.btnText}>Download PDF</Text>
                    )}
                  </Pressable>
                ) : hasFullPrint && printsUsed === null ? (
                  <View style={styles.center}>
                    <ActivityIndicator />
                  </View>
                ) : hasFullPrint && creditsLeft > 0 ? (
                  // Subscriber with credits: spending one requires the confirm step above.
                  <>
                    <Pressable
                      onPress={() => setConfirming('credit')}
                      disabled={busy || !counts || counts.total === 0}
                      style={({ pressed }) => [
                        styles.btn,
                        (pressed || busy || !counts || counts.total === 0) && styles.dim,
                      ]}>
                      <Text style={styles.btnText}>
                        Use 1 included print · {creditsLeft} of {allocation} left {periodWord}
                      </Text>
                    </Pressable>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                      Each print covers this binder as it is right now, and that version stays
                      re-downloadable free, forever.
                    </ThemedText>
                    {/* Yearly subscribers who have already spent one print can release the rest
                        of the year here, at the moment the monthly pace is on their mind. */}
                    {poolOffer.state === 'available' ? (
                      <ThemedText
                        type="linkPrimary"
                        style={styles.poolLink}
                        onPress={() => setConfirming('pool')}>
                        Use all {poolOffer.total} of this year’s prints instead ›
                      </ThemedText>
                    ) : null}
                    {allowance.error ? (
                      <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                        {allowance.error}
                      </ThemedText>
                    ) : null}
                  </>
                ) : hasFullPrint ? (
                  // Subscriber out of credits for this window. A yearly subscriber has more
                  // prints already paid for — offer those BEFORE selling anything.
                  <View style={styles.lockedBox}>
                    <ThemedText type="smallBold">
                      You’ve used your {allocation} included print{allocation === 1 ? '' : 's'} {periodWord}
                    </ThemedText>
                    {poolOffer.state === 'available' ? (
                      <>
                        <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                          You have {poolOffer.total} prints paid for this year. Release the rest of
                          them now and print whenever you want.
                        </ThemedText>
                        <Pressable
                          onPress={() => setConfirming('pool')}
                          disabled={allowance.unlocking}
                          style={({ pressed }) => [
                            styles.btn,
                            (pressed || allowance.unlocking) && styles.dim,
                          ]}>
                          {allowance.unlocking ? (
                            <ActivityIndicator color={Palette.accentText} />
                          ) : (
                            <Text style={styles.btnText}>
                              Use my {poolOffer.total} prints for the year
                            </Text>
                          )}
                        </Pressable>
                      </>
                    ) : (
                      <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                        {poolOffer.state === 'needsFirstPrint'
                          ? ANNUAL_POOL.needsFirstPrint(poolOffer.total)
                          : `Included prints renew ${printWindow?.kind === 'year' ? 'when your plan renews' : 'at the start of your next billing month'}. Need this one now? Unlock just this binder once for ${BINDER_PDF_PRICE}. That version is yours to download again forever.`}
                      </ThemedText>
                    )}
                    {allowance.error ? (
                      <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                        {allowance.error}
                      </ThemedText>
                    ) : null}
                    {/* MIC-069: free print codes go in at checkout; say so beside the unlock. */}
                    <PrintCodeNote />
                    {CHECKOUT_OPEN ? (
                      <Pressable
                        onPress={() => setConfirming('buy')}
                        disabled={buying}
                        style={({ pressed }) => [
                          poolOffer.state === 'available' ? styles.cancelBtn : styles.btn,
                          (pressed || buying) && styles.dim,
                        ]}>
                        <Text
                          style={
                            poolOffer.state === 'available' ? styles.exampleBtnText : styles.btnText
                          }>
                          {`Unlock this binder · ${BINDER_PDF_PRICE}`}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : entLoading || ((purchased || hasFullPrint) && pState === null) ? (
                  <View style={styles.center}>
                    <ActivityIndicator />
                  </View>
                ) : purchased && pState === 'edited' ? (
                  // Purchases spent on earlier versions and the binder has changed since. Every
                  // bought version stays downloadable (list below); the edited one needs a new unlock.
                  <View style={styles.lockedBox}>
                    <ThemedText type="smallBold">This binder changed since you bought its PDF</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                      Your purchased version{versions.length === 1 ? ' is' : 's are'} below, 
                      download them anytime. Printing the edited version needs its own unlock.
                    </ThemedText>
                    {/* MIC-069: free print codes go in at checkout; say so beside the unlock. */}
                    <PrintCodeNote />
                    {CHECKOUT_OPEN ? (
                      <Pressable
                        onPress={() => setConfirming('buy')}
                        disabled={buying}
                        style={({ pressed }) => [styles.btn, (pressed || buying) && styles.dim]}>
                        <Text style={styles.btnText}>{`Unlock this version · ${BINDER_PDF_PRICE}`}</Text>
                      </Pressable>
                    ) : (
                      <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                        Purchases aren’t open quite yet; check back soon.
                      </ThemedText>
                    )}
                  </View>
                ) : CHECKOUT_OPEN ? (
                  <View style={styles.lockedBox}>
                    <ThemedText type="smallBold">{`The print-ready PDF is ${BINDER_PDF_PRICE}, once`}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                      Preview it free below. The unlock covers this binder as it is today, and that
                      version is yours to download again forever. Later edits need a new unlock.
                    </ThemedText>
                    {/* MIC-069: free print codes go in at checkout; say so beside the unlock. */}
                    <PrintCodeNote />
                    {/* Eligible free users see the trial first, start it and the sheet re-renders
                        to the subscriber Download button. Renders null when not eligible. */}
                    <TrialCta
                      message={`New here? ${TRIAL_CTA_TEXT} and print this binder.`}
                      surface="print_gate"
                      onImpression={markOfferShown}
                      onBeforeStart={markTrialStarted}
                    />
                    <Pressable
                      onPress={() => setConfirming('buy')}
                      disabled={buying}
                      style={({ pressed }) => [styles.btn, (pressed || buying) && styles.dim]}>
                      <Text style={styles.btnText}>{`Unlock this binder · ${BINDER_PDF_PRICE}`}</Text>
                    </Pressable>
                  </View>
                ) : (
                  // No dead purchase button while checkout isn't open — an honest note instead.
                  <View style={styles.lockedBox}>
                    <ThemedText type="smallBold">{`The print-ready PDF is ${BINDER_PDF_PRICE}, once`}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                      Preview it free below. The unlock covers this binder as it is at purchase, and
                      later edits need a new one. Purchases aren’t open quite yet; check back soon.
                    </ThemedText>
                  </View>
                )}

                {/* Every printed/purchased version, newest first, each downloadable forever,
                    whatever the binder looks like now ("print a previous version"). */}
                {versions.length > 0 ? (
                  <View style={styles.versionsBox}>
                    <ThemedText type="smallBold" themeColor="textSecondary" style={styles.versionsTitle}>
                      YOUR PURCHASED VERSIONS
                    </ThemedText>
                    {versions.map((v) => {
                      const isBusy = archBusyPath != null && archBusyPath === (v.pdfPath ?? 'pending');
                      const when = new Date(v.spentAt).toLocaleDateString(undefined, {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      });
                      return (
                        <View key={v.fingerprint} style={styles.versionRow}>
                          <ThemedText type="small" themeColor="textSecondary" style={styles.versionMeta}>
                            {when}
                            {v.sheets != null ? ` · ${v.sheets} sheet${v.sheets === 1 ? '' : 's'}` : ''}
                          </ThemedText>
                          <Pressable
                            onPress={() => void downloadArchived(v)}
                            disabled={archBusyPath != null}
                            style={({ pressed }) => [
                              styles.versionBtn,
                              (pressed || archBusyPath != null) && styles.dim,
                            ]}>
                            {isBusy ? (
                              <ActivityIndicator color={Palette.accent} />
                            ) : (
                              <Text style={styles.exampleBtnText}>Download</Text>
                            )}
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                ) : null}

                {/* PREVIEW YOUR PRINT, where "See a free example" used to be (owner, 2026-09-21). A
                    premade sample showed the format; this shows THEIR binder, which is the thing
                    they are deciding about. A binder with nothing to print has nothing to preview,
                    so it alone keeps the sample, and the way to look at the sample binder. */}
                {counts && counts.total > 0 ? (
                  <Pressable
                    onPress={openPreview}
                    accessibilityRole="button"
                    testID="print-preview-open"
                    style={({ pressed }) => [styles.exampleBtn, pressed && styles.dim]}>
                    <Text style={styles.exampleBtnText}>Preview your print (free, watermarked)</Text>
                  </Pressable>
                ) : exBusy ? (
                  <View style={styles.center}>
                    <LogoLoader
                      label={catalog ? 'Generating example…' : 'Preparing example…'}
                      variant="thinking"
                    />
                  </View>
                ) : (
                  <>
                    <Pressable
                      onPress={downloadExample}
                      style={({ pressed }) => [styles.exampleBtn, pressed && styles.dim]}>
                      <Text style={styles.exampleBtnText}>See a free example (2 sample PDFs)</Text>
                    </Pressable>
                    <ThemedText
                      type="linkPrimary"
                      style={styles.viewExampleLink}
                      onPress={() => {
                        onClose();
                        router.push(`/binder/${EXAMPLE_FILL_SHEET_BINDER.id}`);
                      }}>
                      View the example binder ›
                    </ThemedText>
                  </>
                )}

                {error ? (
                  <ThemedText type="small" style={styles.error}>
                    {error}
                  </ThemedText>
                ) : null}
              </>
            )}

      {previewOpen ? (
        <PrintPreview
          files={previewFiles}
          preparing={!previewFiles && !previewError}
          error={previewError}
          onClose={() => setPreviewOpen(false)}
          footer={
            purchased && pState !== 'edited' ? null : CHECKOUT_OPEN ? (
              <Pressable
                onPress={() => {
                  setPreviewOpen(false);
                  setConfirming('buy');
                }}
                disabled={buying}
                testID="print-preview-buy"
                style={({ pressed }) => [styles.btn, (pressed || buying) && styles.dim]}>
                <Text style={styles.btnText}>{`Get the print-ready PDF · ${BINDER_PDF_PRICE}`}</Text>
              </Pressable>
            ) : (
              <ThemedText type="small" themeColor="textSecondary" style={styles.sub}>
                {`The print-ready PDF, without the watermark and at full resolution, is ${BINDER_PDF_PRICE} a binder. Purchases aren’t open quite yet; check back soon.`}
              </ThemedText>
            )
          }
        />
      ) : null}
      {/* The unlock landed on this visit back from checkout — celebrate the document, once. */}
      <PdfUnlockedModal
        visible={cameFromCheckout && purchased && !celebrated}
        binderTitle={binder.title}
        files={fileList}
        downloaded={autoDownloaded}
        downloading={busy && autoStarted && !autoDownloaded}
        onClose={() => {
          setCelebrated(true);
          consumeCheckoutResult();
        }}
      />
    </DialogCard>
  );
}

const styles = StyleSheet.create({
  cutWarn: { gap: 4, padding: Spacing.three, borderRadius: Radius.control, backgroundColor: Palette.dangerBg },
  bad: { color: Palette.danger },
  goodBox: { marginTop: 6, padding: Spacing.three, borderRadius: Radius.control, backgroundColor: `${Palette.success}1A` },
  matsBlock: { gap: Spacing.two },
  fileList: { gap: 2, padding: Spacing.three, borderRadius: Radius.control, backgroundColor: Palette.selectionSoft },
  good: { color: Palette.success },
  sub: { lineHeight: 20 },
  legalNote: { lineHeight: 17, fontSize: FontSize.sm, fontStyle: 'italic' },
  center: { alignItems: 'center', gap: Spacing.one, paddingVertical: Spacing.two },
  btn: {
    backgroundColor: Palette.accent,
    borderRadius: Radius.pill,
    paddingVertical: Spacing.three,
    alignItems: 'center',
    minHeight: 44,
    justifyContent: 'center',
  },
  btnText: { color: Palette.accentText, fontSize: FontSize.md, fontWeight: Weight.semibold },
  exampleBtn: {
    borderWidth: 1,
    borderColor: Palette.accent,
    borderRadius: Radius.pill,
    paddingVertical: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
  },
  exampleBtnText: { color: Palette.accent, fontSize: FontSize.label, fontWeight: Weight.semibold },
  viewExampleLink: { fontSize: FontSize.label, textAlign: 'center', marginTop: 2 },
  versionsBox: {
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    borderRadius: Radius.lg,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  versionsTitle: { textTransform: 'uppercase', letterSpacing: 0.5, fontSize: FontSize.label },
  versionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.three },
  versionMeta: { flex: 1 },
  versionBtn: {
    borderWidth: 1,
    borderColor: Palette.accent,
    borderRadius: Radius.pill,
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.three,
    minWidth: 96,
    alignItems: 'center',
  },
  dim: { opacity: 0.6 },
  confirmBox: {
    borderWidth: 1.5,
    borderColor: Palette.accent,
    borderRadius: Radius.lg,
    padding: Spacing.three,
    gap: Spacing.two,
    backgroundColor: Palette.selectionSoft,
  },
  confirmRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  confirmBtn: { flex: 1 },
  cancelBtn: {
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    borderRadius: Radius.pill,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  error: { color: Palette.danger, lineHeight: 20 },
  poolLink: { fontSize: FontSize.label, marginTop: 2 },
  lockedBox: {
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    borderRadius: Radius.lg,
    padding: Spacing.three,
    gap: Spacing.one,
    backgroundColor: Palette.panel,
  },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  toggleBox: {
    width: 18,
    height: 18,
    borderRadius: Radius.xs,
    borderWidth: 1.5,
    borderColor: Palette.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleBoxOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  toggleTick: { color: Palette.accentText, fontSize: 12, fontWeight: Weight.bold, lineHeight: 14 },
});

/**
 * MIC-086 (owner, 2026-11-30: "the card images themselves should be the stars"): one printed sheet
 * in the preview as the page's own cards, edge to edge on white paper, a hair of gap between them,
 * not the binder page drawn small with its mat and margins.
 */
/**
 * Round 6 (39): the guest wall on the shell. Its own component so useSignInPerk's impression is
 * counted only when a guest actually meets the wall (the hook tracks on mount).
 */
function PrintGuestSheet({ subtitle, onClose }: { subtitle: string; onClose: () => void }) {
  const perk = useSignInPerk('print_sheet');
  return (
    <>
      <ModalShell title="Print fill sheets" subtitle={subtitle} onClose={onClose} primary={{ label: perk.label, onPress: perk.open, testID: 'print-v2-signin' }} testID="print-v2">
        <Lede>Create a free account to preview your sheets and get the print-ready file.</Lede>
      </ModalShell>
      {perk.sheet}
    </>
  );
}

function PaperSheet({ page, width }: { page: DemoPage; width: number }) {
  // The card pictures resolve through the image manifest, module state the React Compiler cannot
  // see: the URLs are taken in a memo keyed on the manifest's ready signal (as BinderGrid's slot
  // does), or the first empty answer is kept and the sheet stays blank.
  const manifestReady = useImageManifest();
  const cols = Math.max(1, page.cols);
  const rows = Math.max(1, page.rows);
  const pad = 3;
  const gap = 2;
  const cellW = (width - pad * 2 - gap * (cols - 1)) / cols;
  const cellH = (cellW * 88) / 63;
  const uris = useMemo(
    () => new Map(page.slots.map((sl) => [`${sl.row},${sl.col}`, sl.cardId ? cardThumbUrl(sl.cardId, 245) : (sl.imageUrl ?? '')])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page.slots, manifestReady],
  );
  const cells = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const uri = uris.get(`${r},${c}`);
      cells.push(
        uri ? (
          <Image key={`${r},${c}`} source={{ uri }} style={{ width: cellW, height: cellH, borderRadius: 2 }} contentFit="cover" />
        ) : (
          <View key={`${r},${c}`} style={[pv.blank, { width: cellW, height: cellH }]} />
        ),
      );
    }
  }
  return <View style={[pv.paperIn, { width, padding: pad, gap }]}>{cells}</View>;
}

/** MIC-086: the remade sheet's own few styles (the parts bring the rest). */
const pv = StyleSheet.create({
  paper: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: Spacing.two, backgroundColor: Palette.panelAlt, borderRadius: Radius.lg, paddingVertical: Spacing.four, paddingHorizontal: Spacing.three },
  paperIn: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: Palette.white },
  blank: { borderRadius: 2, borderWidth: 1, borderStyle: 'dashed', borderColor: Palette.hairlineStrong },
  sheet: { backgroundColor: Palette.white, borderRadius: 3, shadowColor: '#000000', shadowOpacity: 0.15, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  tiltL: { transform: [{ rotate: '-5deg' }, { translateY: 4 }], opacity: 0.9 },
  tiltR: { transform: [{ rotate: '5deg' }, { translateY: 4 }], opacity: 0.9 },
  hint: { fontSize: FontSize.label, lineHeight: 18, color: Palette.muted },
  foot: { fontSize: FontSize.label, lineHeight: 18, color: Palette.muted, fontStyle: 'italic' },
  bad: { color: Palette.danger },
  confirm: { gap: Spacing.one, padding: Spacing.three, borderRadius: Radius.lg, borderWidth: 1, borderColor: Palette.accent, backgroundColor: Palette.selectionSoft },
  confirmTitle: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink },
  verGlyph: { width: 30, textAlign: 'center', fontSize: 18, color: Palette.accent },
});
