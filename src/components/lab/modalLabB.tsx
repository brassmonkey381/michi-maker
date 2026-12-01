/**
 * MIC-086 round 4, batch B: the surfaces that open standalone with a binder, for /lab/modals.
 * Each opens as it is today (shell: false) or on the one modal shell (shell: true). Nothing here
 * writes: every handler that would change a binder or the tray says what it would do instead.
 */
import type { ReactNode } from 'react';
import { Text } from 'react-native';

import { AboutPopup, BINDER_DESCRIPTION_PLACEHOLDER } from '@/components/binder/AboutPopup';
import { ComposeAllSheet } from '@/components/binder/ComposeAllSheet';
import { SlotMultiActions } from '@/components/binder/SlotMultiActions';
import { TidyUpSheet } from '@/components/binder/TidyUpSheet';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import type { DemoBinder } from '@/data/binderTypes';
import { useSavedSlices } from '@/data/savedSlices';
import { useCatalog } from '@/hooks/use-catalog';

type Ctx = { binder: DemoBinder; shell: boolean; close: () => void; say: (s: string) => void };

const NO_USE: ReadonlySet<string> = new Set();

/** Tidy up on this account's real tray, with nothing counted as used, so every piece is offered. */
function TidyLab({ shell, close, say }: Ctx) {
  const slices = useSavedSlices();
  return <TidyUpSheet shell={shell} slices={slices} usedSignatures={NO_USE} onDelete={(gone) => say(`Would delete ${gone.length} piece${gone.length === 1 ? '' : 's'} (the lab deletes nothing).`)} onClose={close} />;
}

/** Compose all, seeded with the binder's first card, on the shape of its first page. */
function ComposeLab({ binder, shell, close, say }: Ctx) {
  const { catalog } = useCatalog(true);
  const page = binder.pages[0];
  const seedId = binder.pages.flatMap((p) => p.slots).find((s) => s.cardId)?.cardId;
  const seed = seedId && catalog ? catalog.getCard(seedId) : undefined;
  if (!page || !seedId) {
    return (
      <ModalShell title="Pages around this card" onClose={close}>
        <Text>This binder has no card to build around. Pick one with cards.</Text>
      </ModalShell>
    );
  }
  if (!seed) {
    return (
      <ModalShell title="Pages around this card" onClose={close}>
        <Text>Loading the card catalog…</Text>
      </ModalShell>
    );
  }
  return (
    <ComposeAllSheet
      key={seed.id}
      visible
      shell={shell}
      seed={seed}
      page={page}
      pool={null}
      onClose={close}
      onKeep={(kept) => say(`Would add ${kept.length} page${kept.length === 1 ? '' : 's'}: ${kept.map((k) => k.title).join(', ')} (the lab adds nothing).`)}
    />
  );
}

export const LAB_B: { key: string; label: string; note?: string; render: (ctx: Ctx) => ReactNode }[] = [
  {
    key: 'about',
    label: 'About binder',
    note: 'Title tap, reading',
    render: ({ binder, shell, close }) => <AboutPopup shell={shell} kicker={binder.title || 'This binder'} text={binder.description?.trim() || BINDER_DESCRIPTION_PLACEHOLDER} onClose={close} />,
  },
  {
    key: 'multi',
    label: 'Bulk pocket actions',
    note: 'Ctrl/Cmd-click pockets',
    render: ({ shell, close, say }) => (
      <SlotMultiActions
        shell={shell}
        count={3}
        onDuplicate={() => say('Duplicate 3 pockets (the lab changes nothing).')}
        onRemove={() => say('Remove 3 pockets (the lab changes nothing).')}
        onFindSimilar={() => say('Find similar to all')}
        onAddToBinder={() => say('Add to another binder')}
        mergeHint="Merging needs two neighbouring pieces of one picture."
        onStyle={() => say('Sleeves & backing')}
        onClose={close}
      />
    ),
  },
  {
    key: 'tidy',
    label: 'Tidy up',
    note: 'Your tray; nothing is deleted',
    render: (ctx) => <TidyLab {...ctx} />,
  },
  {
    key: 'compose',
    label: 'Compose all',
    note: 'Unreached in the editor today',
    render: (ctx) => <ComposeLab {...ctx} />,
  },
];
