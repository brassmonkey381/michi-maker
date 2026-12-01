/**
 * MIC-086 round 4, batch E: the surfaces that open standalone with a binder, for /lab/modals.
 * Everything that would write says what it would do instead. The lead wires LAB_E into the lab.
 */
import type { ReactNode } from 'react';

import { AuthSheet } from '@/components/auth/AuthSheet';
import { ReportSheet } from '@/components/binder/ReportSheet';
import { ColorSearchSheet } from '@/components/ColorSearchSheet';
import { EnergyColorSheet } from '@/components/EnergyColorSheet';
import { ScanCardsPrompt } from '@/components/nav/ScanCardsPrompt';
import { FeaturedCardsPicker } from '@/components/people/FeaturedCardsPicker';
import { PeopleSearch } from '@/components/people/PeopleSearch';
import { SettingsSheet } from '@/components/settings/SettingsSheet';
import type { DemoBinder } from '@/data/binderTypes';

type Ctx = { binder: DemoBinder; shell: boolean; close: () => void; say: (s: string) => void };

/** The first three card ids in the binder, for Featured cards' starting picks. */
function firstCards(binder: DemoBinder): string[] {
  const ids: string[] = [];
  for (const p of binder.pages) for (const s of p.slots) if (s.cardId && !ids.includes(s.cardId) && ids.length < 3) ids.push(s.cardId);
  return ids;
}

export const LAB_E: { key: string; label: string; note?: string; render: (ctx: Ctx) => ReactNode }[] = [
  {
    key: 'auth',
    label: 'Sign in / Account',
    note: 'Signed in, this is the Account view, and its switches, bio and photo save for real. The sign-in form: open ?dev=1 signed out (a private window) and press Sign in.',
    render: ({ shell, close }) => <AuthSheet visible shell={shell} onClose={close} />,
  },
  {
    key: 'color-search',
    label: 'Colour search',
    render: ({ shell, close, say }) => <ColorSearchSheet shell={shell} onClose={close} onResults={(ids, label) => say(`Would show ${ids.length} cards: ${label}`)} />,
  },
  {
    key: 'color-type',
    label: 'Colour by type',
    note: 'A swatch closes the sheet (no browser here to search). The PRO row opens the real upsell.',
    render: ({ shell, close }) => <EnergyColorSheet shell={shell} catalog={null} onClose={close} />,
  },
  {
    key: 'scan',
    label: 'Scan cards',
    note: 'Open BiBoScan really opens biboscan.com in a new tab.',
    render: ({ shell, close }) => <ScanCardsPrompt visible shell={shell} onClose={close} />,
  },
  {
    key: 'settings',
    label: 'Settings',
    note: 'Picking a look really switches the theme (it reloads the page).',
    render: ({ shell, close }) => <SettingsSheet visible shell={shell} onClose={close} />,
  },
  {
    key: 'people',
    label: 'Find people',
    note: 'A row opens that profile.',
    render: ({ shell, close }) => <PeopleSearch visible shell={shell} onClose={close} />,
  },
  {
    key: 'featured',
    label: 'Featured cards',
    render: ({ binder, shell, close, say }) => (
      <FeaturedCardsPicker
        shell={shell}
        initial={firstCards(binder)}
        onClose={close}
        onSave={async (ids) => {
          say(`Would save featured cards: ${ids.join(', ')}`);
          return true;
        }}
      />
    ),
  },
  {
    key: 'report',
    label: 'Report',
    render: ({ binder, shell, close, say }) => (
      <ReportSheet
        shell={shell}
        target={{ binderId: binder.id }}
        onClose={close}
        submitReport={async (_t, reason, details) => {
          say(`Would file a ${reason} report${details ? `: ${details}` : ''}`);
        }}
      />
    ),
  },
];
