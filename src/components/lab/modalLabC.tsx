/**
 * MIC-086 round 4, batch C: the lab entries for the screenshot harness (src/app/lab/modals.tsx
 * wires LAB_C in). Each opens the real component; anything that would write is a `say` instead.
 * Left out on purpose (they write or cannot open alone): Keep binders (its confirm archives
 * binders), Trial prompt and Rights prompt (they open themselves on profile state), Instagram and
 * Print preview (they need a drawn page; reach them from the Share and Print entries).
 */
import type { ReactNode } from 'react';

import { FirstPageDoneSheet } from '@/components/binder/FirstPageDoneSheet';
import { LabelsHelpSheet } from '@/components/binder/LabelsHelp';
import { LikersSheet } from '@/components/binder/LikersSheet';
import { RightsPromptView } from '@/components/binder/RightsPrompt';
import { QrSheet } from '@/components/binder/ShareExtras';
import { QuickPreviewModal, SharePictureChooser } from '@/components/binder/SharePreview';
import { Toast } from '@/components/binder/Toast';
import { WantRestView } from '@/components/binder/WantRestButton';
import { CapGateDialog } from '@/components/monetization/CapGateDialog';
import { HolidayPopupView } from '@/components/monetization/HolidayPopup';
import { PdfUnlockedModal } from '@/components/monetization/PdfUnlockedModal';
import { WelcomeAboardModal } from '@/components/monetization/WelcomeAboardModal';
import type { DemoBinder } from '@/data/binderTypes';

type Ctx = { binder: DemoBinder; shell: boolean; close: () => void; say: (s: string) => void };

const pageCards = (b: DemoBinder) =>
  b.pages
    .flatMap((p) => p.slots.map((s) => s.cardId))
    .filter((id): id is string => !!id)
    .slice(0, 5);

export const LAB_C: { key: string; label: string; note?: string; render: (ctx: Ctx) => ReactNode }[] = [
  {
    key: 'c-capgate',
    label: 'Cap gate',
    note: 'Signed-in wall with the trial withheld, so the primary goes to /plans and starts nothing.',
    render: ({ binder, shell, close, say }) => (
      <CapGateDialog
        shell={shell}
        wall={{
          limit: 'pagesPerBinder',
          surface: 'binder_editor',
          isGuest: false,
          offersTrial: false,
          title: 'More pages with PRO',
          message: 'Free binders hold 16 pages. PRO lifts the limit.',
          preview: binder.pages[0] ? { page: binder.pages[0], nextNo: binder.pages.length + 1 } : undefined,
        }}
        onDismiss={(via) => {
          say(`dismissed: ${via}`);
          close();
        }}
        onResolve={() => {
          say('resolved');
          close();
        }}
      />
    ),
  },
  {
    key: 'c-capgate-guest',
    label: 'Cap gate (guest)',
    note: 'The primary opens the account sheet over it.',
    render: ({ shell, close, say }) => (
      <CapGateDialog
        shell={shell}
        wall={{ limit: 'binders', surface: 'my_binders', isGuest: true, title: 'Keep more binders', message: 'Guests keep one binder. A free account keeps more.' }}
        onDismiss={(via) => {
          say(`dismissed: ${via}`);
          close();
        }}
        onResolve={close}
      />
    ),
  },
  {
    key: 'c-holiday',
    label: 'Holiday promo',
    render: ({ shell, close, say }) => <HolidayPopupView shell={shell} variant="offer" codes={[]} onClose={close} onPrimary={() => say('holiday primary')} />,
  },
  {
    key: 'c-holiday-thanks',
    label: 'Holiday thanks',
    render: ({ shell, close, say }) => <HolidayPopupView shell={shell} variant="thanks" codes={['MICHI-DEMO1', 'MICHI-DEMO2']} onClose={close} onPrimary={() => say('see my codes')} />,
  },
  {
    key: 'c-pdf-unlocked',
    label: 'PDF unlocked',
    render: ({ binder, shell, close }) => <PdfUnlockedModal shell={shell} visible binderTitle={binder.title} files={[]} downloaded={false} downloading={false} onClose={close} />,
  },
  {
    key: 'c-welcome',
    label: 'Welcome aboard',
    render: ({ shell, close }) => <WelcomeAboardModal shell={shell} visible onClose={close} />,
  },
  {
    key: 'c-likers',
    label: 'Likers',
    note: 'Reads the like rows; the owner sees them all under RLS.',
    render: ({ binder, shell, close }) => <LikersSheet shell={shell} visible binderId={binder.id} onClose={close} />,
  },
  {
    key: 'c-first-page',
    label: 'First page done',
    render: ({ binder, shell, close, say }) => <FirstPageDoneSheet shell={shell} visible cardIds={pageCards(binder)} guest onAccount={() => say('create account')} onClose={close} />,
  },
  {
    key: 'c-want',
    label: 'Mark as WANT',
    render: ({ shell, close, say }) => (
      <WantRestView shell={shell} count={12} asking busy={false} done={null} onStart={() => {}} onCancel={close} onConfirm={() => say('mark all')} />
    ),
  },
  {
    key: 'c-labels-help',
    label: 'Labels help',
    note: 'Shell only (the old one is a panel inside the old Settings).',
    render: ({ close }) => <LabelsHelpSheet onClose={close} />,
  },
  {
    key: 'c-picture',
    label: 'Share picture chooser',
    render: ({ shell, close, say }) => <SharePictureChooser shell={shell} intent="download" onClose={close} onQuick={(o) => say(`quick ${o.style}/${o.artView}`)} onDownload={(o) => say(`download ${o.style}/${o.artView}`)} />,
  },
  {
    key: 'c-quick-look',
    label: 'Quick look',
    note: 'A lightbox (own container). A private profile shows the Public profile question instead.',
    render: ({ binder, shell, close }) => <QuickPreviewModal shell={shell} binder={binder} onClose={close} />,
  },
  {
    key: 'c-qr',
    label: 'QR code',
    render: ({ binder, shell, close, say }) => <QrSheet shell={shell} visible link={`https://michi-maker.com/binder/${binder.id}`} title={binder.title} onClose={close} onToast={say} />,
  },
  {
    key: 'c-toast',
    label: 'Toast',
    note: 'Follows the page flag (?dev=1), not the Today/New switch. The real "Added to" toast from the home browse (its binder name is the Open link).',
    render: ({ binder, close, say }) => <Toast spec={{ id: 1, message: `Added to ${binder.title}`, link: { text: binder.title, onPress: () => say('open binder') } }} onDismiss={close} />,
  },
  {
    key: 'c-rights',
    label: 'Rights prompt',
    note: 'The dialog alone: accepting is a `say`, nothing is written to the profile.',
    render: ({ binder, shell, close, say }) => (
      <RightsPromptView
        shell={shell}
        includesThis={!binder.isPublic}
        busy={false}
        onAccept={() => {
          say('turn on sharing');
          close();
        }}
        onClose={close}
      />
    ),
  },
];
