/**
 * MIC-086 round 4, batch A: the lab entries for /lab/modals. Each opens a surface standalone on the
 * picked binder, as it is today (`shell: false`) or on the one modal shell (`shell: true`). Every
 * handler that would write only says what it would do.
 *
 * Not here (they live on the editor's page and cannot open alone): the pocket popover, the phone
 * pocket sheet, the phone tool bar, the page bar and Arrange. They keep their own containers; see
 * the round 4 report for how to reach them.
 */
import type { ReactNode } from 'react';
import { useSharedValue } from 'react-native-reanimated';

import { AddArtSheet } from '@/components/binder/AddArtSheet';
import { CardPicker } from '@/components/binder/CardPicker';
import { CompletePageSheet } from '@/components/binder/CompletePageSheet';
import { CopyPickerSheet } from '@/components/binder/CopyPickerSheet';
import { HandOrPageSheet } from '@/components/binder/HandOrPageSheet';
import { HandSelectionSheet } from '@/components/binder/HandSelectionSheet';
import { VariantPickerSheet } from '@/components/binder/VariantPickerSheet';
import { occupiedCells, type DemoBinder, type DemoPage } from '@/data/binderTypes';
import type { OwnedEntry } from '@/data/ownedCopies';

type Ctx = { binder: DemoBinder; shell: boolean; close: () => void; say: (s: string) => void };

/** A page with a card on it (and room, when there is one), as the editor would have open. */
function pageOf(binder: DemoBinder): DemoPage {
  const withCard = binder.pages.filter((p) => p.slots.some((s) => s.cardId));
  return withCard.find((p) => occupiedCells(p).size < p.rows * p.cols) ?? withCard[0] ?? binder.pages[0];
}
const firstCard = (b: DemoBinder) => pageOf(b)?.slots.find((s) => s.cardId)?.cardId ?? b.pages.flatMap((p) => p.slots).find((s) => s.cardId)?.cardId ?? '';
const roomOf = (p: DemoPage) => p.rows * p.cols - occupiedCells(p).size;

/** Three made-up copies of one card, for Which copy (nothing is read from or written to the collection). */
function demoCopies(cardId: string): OwnedEntry[] {
  return [1, 2, 3].map((n) => ({ entryId: `lab-copy-${n}`, cardId, quantity: n === 2 ? 2 : 1, hasScan: false, scannedAt: null, variant: 'Normal' }) as OwnedEntry);
}

function CardPickerLab({ binder, shell, close, say }: Ctx) {
  const ghostOn = useSharedValue(0);
  const ghostX = useSharedValue(0);
  const ghostY = useSharedValue(0);
  const page = pageOf(binder);
  const slot = page.slots.find((s) => s.cardId) ?? null;
  return (
    <CardPicker
      visible
      shell={shell}
      docked={false}
      page={page}
      cell={slot ? { row: slot.row, col: slot.col } : { row: 0, col: 0 }}
      slot={slot}
      onClose={close}
      onPickCard={(id) => say(`Would place ${id} in this pocket.`)}
      onPickVUnion={(pieces) => say(`Would place a V-UNION (${pieces.length} pieces).`)}
      onPickCards={(ids) => say(`Would add ${ids.length} cards.`)}
      onPickArtwork={(_u, r, c) => say(`Would place a themed background, ${r}x${c}.`)}
      onSaveSlices={(sl) => say(`Would save ${sl.length} pieces.`)}
      onPickInsert={(color, r, c) => say(`Would place a ${color} insert, ${r}x${c}.`)}
      onPickPictureInsert={(_u, a, r, c) => say(`Would place a picture insert (${a.sourceName}), ${r}x${c}.`)}
      onClear={() => say('Would leave the pocket empty.')}
      ghostOn={ghostOn}
      ghostX={ghostX}
      ghostY={ghostY}
    />
  );
}

export const LAB_A: { key: string; label: string; note?: string; render: (ctx: Ctx) => ReactNode }[] = [
  {
    key: 'card-picker',
    label: 'Card picker',
    note: 'The narrow sheet (the docked column stays a column). Picking says what it would place.',
    render: (ctx) => <CardPickerLab {...ctx} />,
  },
  {
    key: 'complete',
    label: 'Complete page',
    note: 'Previews really run. A guest or free tap spends the fillPage sample; nothing is placed.',
    render: ({ binder, shell, close, say }) => (
      <CompletePageSheet visible shell={shell} page={pageOf(binder)} onClose={close} onPlaced={(pl, label) => say(`Would place ${pl.length} cards: ${label}.`)} onSimilarLocked={() => say('Would show the Find Similar wall.')} />
    ),
  },
  {
    key: 'hand-or-page',
    label: 'Hand or page',
    render: ({ binder, shell, close, say }) => (
      <HandOrPageSheet shell={shell} count={5} handRoom={Math.max(0, 24 - (binder.tray?.length ?? 0))} pageRoom={roomOf(pageOf(binder))} first="hand" onPick={(to) => say(`Would add 5 cards to the ${to}.`)} onClose={close} />
    ),
  },
  {
    key: 'hand-selection',
    label: 'Hand selection',
    note: 'Shell only here: today it is a DialogCard inside the editor (BinderScreen).',
    render: ({ binder, close, say }) => {
      const ids = binder.pages.flatMap((p) => p.slots).map((s) => s.cardId).filter((id): id is string => !!id).slice(0, 3);
      return <HandSelectionSheet cardIds={ids} count={ids.length || 1} pageRoom={roomOf(pageOf(binder))} onAddToPage={() => say('Would add them to this page.')} onRemove={() => say('Would remove them from the hand.')} onClose={close} />;
    },
  },
  {
    key: 'card-finish',
    label: 'Card finish',
    render: ({ binder, shell, close, say }) => (
      <VariantPickerSheet visible shell={shell} cardId={firstCard(binder)} current="Normal" quantity={2} onPick={(v) => say(`Would set the copy's finish to ${v}.`)} onClose={close} />
    ),
  },
  {
    key: 'which-copy',
    label: 'Which copy',
    note: 'Three made-up copies of the page’s first card.',
    render: ({ binder, shell, close, say }) => (
      <CopyPickerSheet visible shell={shell} cardId={firstCard(binder)} copies={demoCopies(firstCard(binder))} onPick={(id) => say(id ? `Would tie ${id} to this pocket.` : 'Would keep the catalogue image.')} onClose={close} />
    ),
  },
  {
    key: 'add-art',
    label: 'Add art',
    note: 'Upload and Load really save a copy to your account; picking only says what it would place.',
    render: ({ binder, shell, close, say }) => (
      <AddArtSheet
        shell={shell}
        cardIds={pageOf(binder).slots.map((s) => s.cardId).filter((id): id is string => !!id)}
        pageTitle={pageOf(binder).title}
        onPick={(_u, a) => say(`Would seat the picture (${a.sourceName}) on this page.`)}
        onAdvanced={() => say('Would open the Slice Studio.')}
        onClose={close}
      />
    ),
  },
];
