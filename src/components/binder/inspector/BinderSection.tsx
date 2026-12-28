/**
 * THE BINDER SECTION of the inspector: what the binder is called, and how the whole of it looks.
 *
 * Two halves, because today they are still shown in two places: `BinderFields` (title and
 * description) behind the title, and `BinderLook` (page size, background, page style, thread,
 * binder details, zip pull, sleeves, art backing, compact blanks, soundtrack) behind the gear.
 * The soundtrack moved from behind the title to the gear on 2026-10-14 (owner): a dialog opened
 * by tapping a name is for naming, and music is a setting of the whole binder, one per binder.
 *
 * Every row here is BINDER-WIDE. Page size was already; background became so because a binder is
 * one object, and letting each page carry its own colour let one drift into a patchwork nobody
 * chose, invisible until you flipped onto the odd page out.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BinderCoverSheet } from '@/components/binder/BinderCoverSheet';
import { SoundtrackField } from '@/components/binder/SoundtrackField';
import { GroupSummary, Group, LabeledInput, PillButton, Row, Seg, ToggleChip, WearRow, styles } from '@/components/binder/inspector/controls';
import { NameField } from '@/components/binder/inspector/NameField';
import { isFieldLocked } from '@/data/autoNames';
import { flag } from '@/lib/flags';
import { factsText } from '@/data/autoNames';
import { cardsOf, useNameCards } from '@/hooks/use-auto-names';
import { askNameIdeas } from '@/lib/nameIdeas';

/** MIC-034 auto names ('dev'): the fields lock on the first edit or Keep, and save debounced. */
const AUTO_NAMES = flag('auto-names');
import { LOOK_PICTURE, MAT_HELP, MatPanel } from '@/components/binder/inspector/MatPanel';
import { artWindowStartMat } from '@/data/matStyle';
import { REAL_PAGE_SIZES } from '@/data/binderPhysics';
import type { BinderTrack, DemoBinder, DemoPage } from '@/data/binderTypes';
import { BINDER_PRESETS, binderPreset } from '@/data/binderPresets';
import { coverForPreset, coverLabel } from '@/data/presetCovers';
import { reflowSummary } from '@/data/pageReflow';
import { Palette } from '@/constants/theme';
import { ART_VIEWS } from '@/data/artView';
import { SPINE_STYLES, WEAR_NONE } from '@/data/pageStyle';
import { hasArtViews } from '@/data/tiers';
import { canEditArtView } from '@/data/betaFeatures';
import { useAuth } from '@/store/auth';
import { isBlankPage, useBinders } from '@/store/binders';

const PAGE_SIZE_OPTIONS = REAL_PAGE_SIZES.map((s) => ({ id: s.label, label: s.label, rows: s.rows, cols: s.cols }));

export function BinderFields({ binder }: { binder: DemoBinder }) {
  const store = useBinders();
  const lookup = useNameCards(binder, AUTO_NAMES);
  if (AUTO_NAMES) {
    const filled = binder.pages.map((p) => cardsOf(p, lookup)).filter((c) => c.length);
    const facts = factsText(filled.flat(), filled.length);
    const ideasFor = (field: 'title' | 'description') => (facts ? () => askNameIdeas({ kind: 'binder', field, subjectId: binder.id, facts }) : undefined);
    return (
      <View style={styles.section}>
        <NameField
          label="Binder title"
          value={binder.title}
          onSave={(title) => store.updateBinder(binder.id, { title, titleLocked: true })}
          auto={!isFieldLocked(binder.titleLocked, binder.title)}
          onKeep={() => store.updateBinder(binder.id, { title: binder.title, titleLocked: true })}
          placeholder="Binder title"
          testID="binder-title-field"
          ideas={ideasFor('title')}
        />
        <NameField
          label="Binder description"
          value={binder.description ?? ''}
          onSave={(description) => store.updateBinder(binder.id, { description, descriptionLocked: true })}
          auto={!isFieldLocked(binder.descriptionLocked, binder.description)}
          onKeep={() => store.updateBinder(binder.id, { description: binder.description, descriptionLocked: true })}
          placeholder="What is this binder about?"
          multiline
          testID="binder-description-field"
          ideas={ideasFor('description')}
        />
      </View>
    );
  }
  return (
    <View style={styles.section}>
      <LabeledInput
        label="Binder title"
        value={binder.title}
        onChangeText={(title) => store.updateBinder(binder.id, { title })}
        placeholder="Binder title"
        testID="binder-title-field"
      />
      <LabeledInput
        label="Binder description"
        value={binder.description ?? ''}
        onChangeText={(description) => store.updateBinder(binder.id, { description })}
        placeholder="What is this binder about?"
        multiline
      />
    </View>
  );
}

export function BinderLook({
  binder,
  page,
  showToast,
  binderLocked = false,
  onBinderLocked,
  tracksLocked,
  onTracksLocked,
}: {
  binder: DemoBinder;
  /** The page being looked at: its size and colour stand for the binder's. */
  page: DemoPage;
  showToast: (message: string, withUndo?: boolean) => void;
  /**
   * THE BINDER GROUP IS PRO'S (owner, 2026-09-21, after the tier rework): named binders, the
   * hardware, and the cover. Locked, the group still shows everything, dimmed, because it is the
   * best advert for itself; a tap says why instead of doing it. A binder dressed before this, or
   * during a trial, keeps its look. Nothing is taken off anyone.
   */
  binderLocked?: boolean;
  onBinderLocked?: () => void;
  /** Soundtracks are PRO's too; the row shows and the tap explains. */
  tracksLocked: boolean;
  onTracksLocked: () => void;
}) {
  const store = useBinders();
  const { user } = useAuth();
  const artViewBeta = canEditArtView(user?.id);
  const ps = binder.pageStyle;
  const [coverOpen, setCoverOpen] = useState(false);
  /** Run a change, or say why not. Every control in the Binder group goes through this. */
  const gated = (run: () => void) => () => {
    if (binderLocked) onBinderLocked?.();
    else run();
  };
  // The cover that goes with the named binder in use, offered when it is not already the one on.
  const match = coverForPreset(ps?.binder);
  const matchDue = !!match && (binder.cover?.modelId !== match.modelId || binder.cover?.colourway !== match.colourway);
  const sizeId = PAGE_SIZE_OPTIONS.find((s) => s.rows === page.rows && s.cols === page.cols)?.id ?? PAGE_SIZE_OPTIONS[0].id;
  const compact = binder.pages.some(isBlankPage) ? (
    <Row label="Blank pages">
      <PillButton
        label="Compact blanks"
        onPress={() => {
          const result = store.compactBlankPages(binder.id);
          if (!result) return;
          if (result.removed === 0) {
            showToast(result.kept > 0 ? 'Every blank page here keeps folded art on its pocket pairs.' : 'No blank pages to remove.');
            return;
          }
          showToast(
            `Removed ${result.removed} blank page${result.removed === 1 ? '' : 's'}${
              result.kept > 0 ? `. ${result.kept === 1 ? 'One stays' : `${result.kept} stay`} to keep folded art aligned.` : ''
            }`,
            true,
          );
        }}
      />
    </Row>
  ) : null;
  return (
    <View style={styles.groups}>
      {/* THREE GROUPS, BY WHAT THEY ARE MADE OF (owner, 2026-09-15): the pages, the binder round
          them, and the pockets on them. One column of nine rows said none of that. */}
      <Group title="Pages" testID="binder-group-pages" summary={<GroupSummary swatch={page.backgroundColor ?? '#FFFFFF'} text={sizeId} />}>
        <Row label="Page size">
          <Seg
            options={PAGE_SIZE_OPTIONS}
            value={sizeId}
            onChange={(id) => {
              const size = PAGE_SIZE_OPTIONS.find((s) => s.id === id);
              if (!size) return;
              const res = store.setBinderPageSize(binder.id, size.rows, size.cols);
              if (!res.ok) {
                if (res.reason) showToast(res.reason);
                return;
              }
              // Cards reflow into the new grid, so the toast says what MOVED — a reshape that
              // quietly re-laid half the binder should not read the same as one that changed nothing.
              if (binder.pages.length > 1 || res.moved || res.pageDelta) {
                showToast(
                  reflowSummary({ moved: res.moved ?? 0, pageDelta: res.pageDelta ?? 0 }, size.rows, size.cols),
                );
              }
            }}
          />
        </Row>
        {/* A COLOUR OR A PICTURE (owner, 2026-11-03, reversing 2026-09-15's colour-only): the
            presets, the artists shelf, an upload or a link, behind every page at once. */}
        <WearRow
          label="Background"
          // Re-keyed on the named binder, so picking one shows its cloth here at once.
          fieldKey={`${binder.id}-${ps?.binder ?? ''}-bg`}
          own={page.backgroundColor}
          surface="background"
          none={false}
          onChange={(backgroundColor) => store.setBinderBackground(binder.id, backgroundColor ?? undefined)}
          testID="binder-background"
        />
        {compact}
      </Group>
      {/* BINDER DETAILS (owner, 2026-09-14): the hardware of the binder round the page. A set, not
          a pick: a binder can have a zip AND a spine. The zip's colour and its pull's are the
          cover colour's (owner, 2026-09-15: zipCloth), as the stitching is; none of those is a setting. */}
      <Group
        title="Binder"
        note={binderLocked ? 'Named binders, hardware and covers come with PRO.' : undefined}
        summary={<GroupSummary swatch={binderPreset(ps?.binder)?.cloth ?? null} text={binderPreset(ps?.binder)?.label ?? 'Plain'} />}
        testID="binder-group-binder">
        {/* THE NAMED BINDERS (owner, 2026-09-15): one tap sets the cloth, the zip and the spine
            together, and fixes the zip's colours to the binder's own (the gold one). The rows
            under it still adjust; the name stays until another is picked. */}
        <Row label="Binder">
          {BINDER_PRESETS.map((preset) => {
            const on = ps?.binder === preset.id;
            return (
              <Pressable
                key={preset.id}
                onPress={gated(() => {
                  store.setBinderBackground(binder.id, preset.cloth);
                  store.setPageStyle(binder.id, { binder: preset.id, zip: preset.zipper ? {} : null, spine: preset.spine });
                })}
                accessibilityRole="button"
                accessibilityState={{ selected: on, disabled: !!binderLocked }}
                accessibilityLabel={`${preset.label} binder${binderLocked ? ', a PRO feature' : ''}`}
                testID={`binder-preset-${preset.id}`}
                style={[styles.chip, local.presetChip, on && styles.chipActive, binderLocked && local.locked]}>
                <View style={[local.presetSwatch, { backgroundColor: preset.cloth }, preset.zip ? { borderColor: preset.zip.pull, borderWidth: 2 } : null]} />
                <Text style={[styles.chipText, on && styles.chipTextActive]}>{preset.label}</Text>
              </Pressable>
            );
          })}
        </Row>
        {/* THE COVER, HERE (owner, 2026-09-21). It was chosen from the shelf's menu, a screen away
            from the named binder it belongs with, so nothing said that the inside and the outside
            are one object. The row names the cover in use, opens the same picker in place, and
            offers the cover that goes with the named binder when a different one is on. */}
        <Row label="Cover">
          <Pressable
            onPress={gated(() => setCoverOpen(true))}
            accessibilityRole="button"
            accessibilityLabel={`Binder cover: ${coverLabel(binder.cover) ?? 'none chosen'}. Choose a cover`}
            testID="binder-cover-open"
            style={[styles.chip, binderLocked && local.locked]}>
            <Text style={styles.chipText}>{coverLabel(binder.cover) ?? 'Choose a cover…'}</Text>
          </Pressable>
          {matchDue && match ? (
            <Pressable
              onPress={gated(() =>
                store.updateBinder(binder.id, {
                  cover: {
                    modelId: match.modelId,
                    colourway: match.colourway,
                    surfaces: binder.cover?.surfaces,
                    // On by default for a binder's first cover (owner, 2026-10-13).
                    showCover: binder.cover ? binder.cover.showCover : true,
                  },
                }),
              )}
              accessibilityRole="button"
              accessibilityLabel={`Use the ${match.label} cover, which goes with this binder`}
              testID="binder-cover-match"
              style={[styles.chip, binderLocked && local.locked]}>
              <Text style={styles.chipText}>{`Match: ${match.label}`}</Text>
            </Pressable>
          ) : null}
        </Row>
        <View style={binderLocked ? local.locked : undefined}>
        <Row label="Hardware">
          <ToggleChip
            label="Zipper"
            on={!!ps?.details?.zip}
            onPress={gated(() => store.setPageStyle(binder.id, { zip: ps?.details?.zip ? null : {} }))}
            accessibilityLabel="Zipper: a zip round the cover, with a coloured pull"
          />
          {SPINE_STYLES.map((sp) => {
            const on = ps?.details?.spine === sp.id;
            return (
              <ToggleChip
                key={sp.id}
                label={sp.label}
                on={on}
                onPress={gated(() => store.setPageStyle(binder.id, { spine: on ? null : sp.id }))}
                accessibilityLabel={`${sp.label}: ${sp.blurb}`}
              />
            );
          })}
        </Row>
        </View>
      </Group>
      {coverOpen ? (
        <BinderCoverSheet
          binder={binder}
          onChange={(cover) => store.updateBinder(binder.id, { cover })}
          onClose={() => setCoverOpen(false)}
        />
      ) : null}
      <Group
        title="Pockets"
        note="What every page's pockets wear unless a page or pocket says otherwise."
        summary={<GroupSummary swatch={ps?.sleeve && ps.sleeve !== WEAR_NONE ? ps.sleeve : null} text={ps?.sleeve && ps.sleeve !== WEAR_NONE ? 'Sleeves' : 'No sleeves'} />}
        testID="binder-group-pockets">
        <WearRow
          label="Sleeves"
          fieldKey={`${binder.id}-sleeve`}
          own={ps?.sleeve ?? WEAR_NONE}
          onChange={(sleeve) => store.setPageStyle(binder.id, { sleeve })}
          testID="binder-sleeve"
        />
        <WearRow
          label="Art backing"
          fieldKey={`${binder.id}-backing`}
          own={ps?.artBacking ?? WEAR_NONE}
          onChange={(artBacking) => store.setPageStyle(binder.id, { artBacking })}
          testID="binder-backing"
        />
        {/* THE ART VIEW FOR THE WHOLE BINDER (owner, 2026-10-27; artView.ts): every page shows
            its cards this way unless a page or a pocket says otherwise. PRO's, like the page's.
            In beta (betaFeatures.ts): offered to the testing accounts only. */}
        {artViewBeta ? (
        <Row label="Art view" testID="binder-art-view">
          <View style={hasArtViews(store.tier) || store.taste.active('artViews') ? undefined : local.locked}>
            <Seg
              options={ART_VIEWS}
              value={ps?.artView ?? 'card'}
              onChange={(id) => {
                // One free taste for a free account (store.taste): the first change goes through.
                if (!store.taste.pass('artViews', hasArtViews(store.tier), 'inspector')) return;
                // MIC-113: the art window starts on Daylight when the binder has no mat chosen yet.
                const start = id === 'window' && ps?.artView !== 'window' ? artWindowStartMat(ps?.mat, LOOK_PICTURE) : undefined;
                store.setPageStyle(binder.id, { artView: id === 'card' ? null : id, ...(start ? { mat: start } : {}) });
              }}
            />
          </View>
        </Row>
        ) : null}
      </Group>
      {/* THE MATS (owner, 2026-11-03; matStyle.ts): what every art window's stock card looks
          like. Shown whenever the binder or any page uses the art window, so the group is not a
          puzzle on a binder of plain cards. PRO's, as the art view is. In beta, as the art view is. */}
      {artViewBeta && (ps?.artView === 'window' || binder.pages.some((p) => p.artView === 'window' || p.slots.some((s) => s.artView === 'window'))) ? (
        <Group title="Art window mats" note="The card every art window sits on, on every page unless a page says otherwise." testID="binder-group-mats">
          <View style={hasArtViews(store.tier) || store.taste.active('artViews') ? undefined : local.locked}>
            <MatPanel
              value={ps?.mat}
              fieldKey={`${binder.id}-mat`}
              onChange={(mat) => {
                if (!store.taste.pass('artViews', hasArtViews(store.tier), 'inspector')) return;
                store.setPageStyle(binder.id, { mat });
              }}
              grid={{ rows: Math.max(1, ...binder.pages.map((p) => p.rows)), cols: Math.max(1, ...binder.pages.map((p) => p.cols)) }}
              cardIds={binder.pages.flatMap((p) => p.slots.flatMap((s) => (s.type === 'card' && s.cardId ? [s.cardId] : []))).slice(0, 60)}
              testID="binder-mat"
            />
          </View>
          <Text style={local.matHelp}>{MAT_HELP}</Text>
        </Group>
      ) : null}
      {/* ONE TRACK PER BINDER (owner, 2026-10-14). It plays from the first page to the last. */}
      <Group title="Soundtrack" note="Plays while anyone has this binder open." summary={<GroupSummary text={binder.track ? `♪ ${binder.track.name}` : 'None'} />} testID="binder-group-soundtrack">
        <SoundtrackField
          label="Track"
          track={binder.track}
          // `track` straight through: Remove hands over null, and null is what the repo needs to
          // write the column. `?? undefined` turned a removal into an absent field, which the
          // patch guard reads as "do not touch this column".
          onChange={(track: BinderTrack | null) => store.updateBinder(binder.id, { track })}
          locked={tracksLocked}
          onLocked={onTracksLocked}
        />
      </Group>
    </View>
  );
}

const local = StyleSheet.create({
  matHelp: { fontSize: 13, lineHeight: 18, color: Palette.muted },
  /** A PRO control seen from Free: all there, and visibly not yours yet. */
  locked: { opacity: 0.45 },
  presetChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 6 },
  /** The binder's cloth, and its zip's colour as the rim when it has one of its own. */
  presetSwatch: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: Palette.hairlineStrong },
});
