/**
 * MIC-086 round 4, batch D: the surfaces that open standalone with a binder, for the modal lab.
 * Every write is a `say`: nothing here touches a real binder or the collection.
 */
import { useState, type ReactNode } from 'react';

import { CollectionBulkModal, CollectionCardModal } from '@/components/MyCollection';
import { BinderCoverSheet } from '@/components/binder/BinderCoverSheet';
import { MyBindersBar } from '@/components/binder/MyBindersBar';
import { PullListView } from '@/components/binder/PullListSheet';
import { TriColorUpsell } from '@/components/binder/TriColorUpsell';
import type { DemoBinder } from '@/data/binderTypes';
import type { PullPlan } from '@/data/pullList';
import type { BinderSort } from '@/data/viewPrefs';

type Ctx = { binder: DemoBinder; shell: boolean; close: () => void; say: (s: string) => void };

/** The card ids on the demo binder's pages (a fallback pair when it has none). */
function cardIdsOf(binder: DemoBinder): string[] {
  const ids = binder.pages.flatMap((p) => p.slots.map((s) => s.cardId).filter((id): id is string => !!id));
  return ids.length > 0 ? [...new Set(ids)] : ['517045', '610516'];
}

function SortBar({ say }: { say: (s: string) => void }) {
  const [owned, setOwned] = useState(true);
  const [prices, setPrices] = useState(false);
  const [sort, setSort] = useState<BinderSort>('recent');
  const [show, setShow] = useState<'all' | 'public' | 'private'>('all');
  return (
    <MyBindersBar<'all' | 'public' | 'private'>
      narrow={false}
      owned={owned}
      onOwned={setOwned}
      prices={prices}
      onPrices={setPrices}
      sort={sort}
      onSort={(s) => {
        setSort(s);
        say(`Sort: ${s}`);
      }}
      show={{
        value: show,
        options: [
          { id: 'all', label: 'All' },
          { id: 'public', label: 'Public' },
          { id: 'private', label: 'Private' },
        ],
        onPick: (v) => {
          setShow(v);
          say(`Show: ${v}`);
        },
      }}
    />
  );
}

function PullDemo({ binder, shell, close, say }: Ctx) {
  const ids = cardIdsOf(binder).slice(0, 5);
  const plan: PullPlan = {
    items: ids.map((cardId, i) => ({ slotId: `s${i}`, cardId, entryId: `lot-demo-${i}`, page: 1, pocket: i + 1, spot: i % 3 === 0 ? 'binder' : i % 2 ? 'box' : 'loose' })),
    short: 1,
  };
  const counts = { loose: plan.items.filter((i) => i.spot === 'loose').length, piles: plan.items.filter((i) => i.spot === 'box' || i.spot === 'stack').length, binder: plan.items.filter((i) => i.spot === 'binder').length };
  const [saved, setSaved] = useState<{ listId: string; kept: number; added: number } | null>(null);
  return (
    <PullListView
      shell={shell}
      title={binder.title}
      plan={plan}
      counts={counts}
      busy={false}
      saved={saved}
      error={null}
      onMake={() => {
        say('Would save the pull list');
        setSaved({ listId: 'demo', kept: 0, added: plan.items.length });
      }}
      onClose={close}
    />
  );
}

export const LAB_D: { key: string; label: string; note?: string; inline?: boolean; render: (ctx: Ctx) => ReactNode }[] = [
  {
    key: 'collection-card',
    label: 'Collection card',
    render: ({ binder, shell, close, say }) => (
      <CollectionCardModal
        shell={shell}
        card={{ cardId: cardIdsOf(binder)[0], condition: 'NM', quantity: 3, source: 'lab', updatedAt: new Date().toISOString() }}
        free={2}
        placed={1}
        catalogCard={null}
        onAddToBinder={() => say('Add to a binder')}
        onFindSimilar={() => say('Find similar')}
        onViewSet={() => say('View set')}
        onReclaim={() => say('Reclaim from a binder')}
        onClose={close}
      />
    ),
  },
  {
    key: 'sort-menu',
    label: 'Sort / show (My Binders bar)',
    note: 'Popover kept as its own container; on a desk Show and Sort are the house dropdown with the flag on (the shell switch here does nothing: the bar reads the flag). Opens the bar inside this tile.',
    inline: true,
    render: ({ say }) => <SortBar say={say} />,
  },
  {
    key: 'collection-bulk',
    label: 'Collection bulk',
    render: ({ binder, shell, close, say }) => {
      const ids = cardIdsOf(binder);
      return (
        <CollectionBulkModal
          shell={shell}
          cardIds={ids}
          placeable={Math.max(1, ids.length - 1)}
          onAdd={() => say('Add to a binder')}
          onFindSimilar={() => say('Find similar')}
          onReclaim={ids.length === 1 ? () => say('Reclaim') : undefined}
          onClose={close}
        />
      );
    },
  },
  {
    key: 'binder-cover',
    label: 'Binder cover',
    render: ({ binder, shell, close, say }) => <BinderCoverSheet shell={shell} binder={binder} onChange={(c) => say(c ? `Cover: ${c.modelId}` : 'No binder')} onClose={close} />,
  },
  {
    key: 'pull-list',
    label: 'Pull list',
    note: 'Demo plan; Make the pull list only says what it would do.',
    render: (ctx) => <PullDemo {...ctx} />,
  },
  {
    key: 'tricolor',
    label: 'Tri-colour pitch',
    note: 'Reads colour search (no writes); the last button goes to /plans.',
    render: ({ shell, close }) => <TriColorUpsell shell={shell} visible onClose={close} catalog={null} />,
  },
];
