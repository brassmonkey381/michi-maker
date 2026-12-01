/**
 * /lab/modals : the owner's modal comparison (MIC-086). Admins only; everyone else gets the
 * not-found page.
 *
 * Pick one of your binders (or paste a public binder's id) and open each remade surface as it is
 * today and on the one modal shell, on the same binder with the same data and handlers. On your own
 * binder Share's switches really save (exactly as in the editor); everything else here is wired to
 * say what it would do and change nothing. Binder settings live on the binder page itself (the
 * gear): compare it there with and without ?dev=1. Below, every shared part on its own to try.
 */
import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { AddToBinderSheet } from '@/components/binder/AddToBinderSheet';
import { AutoFillSheet } from '@/components/binder/AutoFillSheet';
import { BinderActionsMenu } from '@/components/binder/BinderActionsMenu';
import { ConfirmDialog } from '@/components/binder/ConfirmDialog';
import { MovePageSheet } from '@/components/binder/MovePageSheet';
import { PrintPlaceholdersSheet } from '@/components/binder/PrintPlaceholdersSheet';
import { ShareSheet } from '@/components/binder/ShareSheet';
import { LAB_EXTRA } from '@/components/lab/modalLabs';
import { LabButton, LabGate, LabInput, Line, Panel, labStyles } from '@/components/lab/LabUi';
import { DropdownSelect } from '@/components/ui/DropdownSelect';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import {
  Checklist,
  ChoiceCards,
  CopyField,
  Field,
  FiltersButton,
  Glyph,
  MoreOptions,
  PageToggles,
  PickerList,
  SearchField,
  Segmented,
  SwatchPicker,
  ToggleRow,
  UndoToast,
} from '@/components/ui/modal/ModalParts';
import { BinderSurface, FontSize, Palette, Spacing } from '@/constants/theme';
import { fetchBinder, searchBindersPage } from '@/data/binderRepo';
import type { DemoBinder } from '@/data/binderTypes';
import { useBinders } from '@/store/binders';

/** The surfaces this lab opens, each as it is today and on the shell. */
const SURFACES = [
  { key: 'share', label: 'Share' },
  { key: 'print', label: 'Print' },
  { key: 'add', label: 'Add to binder' },
  { key: 'move', label: 'Move page' },
  { key: 'fill', label: 'Fill page' },
  { key: 'confirm', label: 'Delete binder' },
  { key: 'actions', label: 'Binder actions' },
] as const;
type SurfaceKey = (typeof SURFACES)[number]['key'];
type Open = null | { key: SurfaceKey; shell: boolean };

export default function ModalsLabScreen() {
  return <LabGate title="Modal lab" lab="modals">{() => <ModalsLab />}</LabGate>;
}

function ModalsLab() {
  const store = useBinders();
  const mine = store.userBinders;
  const [pickedId, setPickedId] = useState<string>(mine[0]?.id ?? '');
  const [other, setOther] = useState<DemoBinder | null>(null);
  const [more, setMore] = useState<DemoBinder[]>([]);
  const [idText, setIdText] = useState('');
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [note, setNote] = useState<string | null>(null);
  // Round 4: the other batches' surfaces (src/components/lab/modalLabs.ts).
  const [extra, setExtra] = useState<{ key: string; shell: boolean } | null>(null);

  // The store's copy, so a switch flipped in Share shows at once (as it does in the editor).
  const own = mine.find((b) => b.id === pickedId) ?? null;
  const binder = other ?? own;
  const isOwn = !!binder && mine.some((b) => b.id === binder.id);
  const say = (m: string) => setNote(m);
  const notMine = () => say('Not your binder, so nothing was saved.');
  const page = binder?.pages.find((p) => p.slots.some((sl) => sl.cardId)) ?? binder?.pages[0];
  // Fill needs a seed card AND empty pockets, or it has nothing to offer (Triage, 2026-12-01).
  const fillPage = binder?.pages.find((p) => p.slots.some((sl) => sl.cardId) && p.slots.some((sl) => !sl.cardId && !sl.imageUrl)) ?? page;
  // The Add to binder list: your binders, or (signed out) a few public ones to look at.
  const addList = mine.length ? mine : binder ? [binder, ...more.filter((b) => b.id !== binder.id)] : more;

  const load = async () => {
    setLoadErr(null);
    try {
      const b = await fetchBinder(idText.trim());
      if (!b) setLoadErr('No binder you can read has that id.');
      setOther(b);
      if (!mine.length) setMore((await searchBindersPage('', { limit: 6 }).catch(() => ({ binders: [] as DemoBinder[] }))).binders);
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <View style={styles.page}>
      <Line tone="muted">Open each sheet as it is today and on the new shell. ?dev=1 anywhere else shows the new ones in place; Binder settings is the gear on any binder page.</Line>
      <Panel title="Binder">
        {mine.length ? (
          <DropdownSelect
            label="Your binder"
            value={pickedId}
            options={mine.map((b) => ({ id: b.id, label: b.title }))}
            onChange={(id) => {
              setOther(null);
              setPickedId(id);
            }}
            testID="lab-modals-binder"
          />
        ) : (
          <Line tone="muted">Sign in to pick one of your binders, or paste a public binder id below.</Line>
        )}
        <View style={labStyles.row}>
          <View style={[labStyles.grow, styles.box]}>
            <LabInput value={idText} onChangeText={setIdText} placeholder="Or a public binder id" testID="lab-modals-id" />
          </View>
          <LabButton label="Load" onPress={() => void load()} disabled={!idText.trim()} testID="lab-modals-load" />
        </View>
        {loadErr ? <Line tone="danger">{loadErr}</Line> : null}
        {binder ? <Line>{`${binder.title}${isOwn ? ' (yours: Share saves)' : ' (not yours: nothing saves)'}`}</Line> : null}
      </Panel>

      {binder ? (
        <View style={styles.grid}>
          {SURFACES.map((s) => (
            <View key={s.key} style={styles.cell}>
              <Panel title={s.label}>
                <View style={labStyles.row}>
                  <LabButton label="Today" onPress={() => setOpen({ key: s.key, shell: false })} testID={`lab-${s.key}-old`} />
                  <LabButton label="New shell" tone="primary" onPress={() => setOpen({ key: s.key, shell: true })} testID={`lab-${s.key}-new`} />
                </View>
              </Panel>
            </View>
          ))}
        </View>
      ) : null}
      {binder ? (
        <Panel title="Every other surface" sub="Round 4. Anything that would write says so instead." testID="lab-extra">
          <View style={styles.grid}>
            {LAB_EXTRA.map((s) => (
              <View key={s.key} style={styles.cell}>
                <Panel title={s.label} sub={s.note}>
                  <View style={labStyles.row}>
                    <LabButton label="Today" onPress={() => setExtra({ key: s.key, shell: false })} testID={`lab-${s.key}-old`} />
                    <LabButton label="New shell" tone="primary" onPress={() => setExtra({ key: s.key, shell: true })} testID={`lab-${s.key}-new`} />
                  </View>
                  {/* A bar, not an overlay: drawn in its own tile, or it lands below the gallery out of sight. */}
                  {'inline' in s && s.inline && extra?.key === s.key ? s.render({ binder, shell: extra.shell, close: () => setExtra(null), say }) : null}
                </Panel>
              </View>
            ))}
          </View>
        </Panel>
      ) : null}
      {note ? <Line tone="muted">{note}</Line> : null}

      <PartsGallery />
      {binder && extra
        ? LAB_EXTRA.find((s) => s.key === extra.key && !('inline' in s && s.inline))?.render({ binder, shell: extra.shell, close: () => setExtra(null), say })
        : null}

      {binder && open?.key === 'share' ? (
        <ShareSheet
          visible
          shell={open.shell}
          binder={binder}
          isPublic={!!binder.isPublic}
          onClose={() => setOpen(null)}
          onSetPublic={(v) => (isOwn ? store.updateBinder(binder.id, { isPublic: v }) : notMine())}
          onSetPagePublic={(pageId, v) => (isOwn ? store.updatePage(binder.id, pageId, { isPublic: v }) : notMine())}
          onSetSharePages={(ids) => (isOwn ? store.updateBinder(binder.id, { sharePageIds: ids }) : notMine())}
          onToast={say}
          onPicture={Platform.OS === 'web' ? () => say('The editor draws the open page here; the lab has no open page.') : undefined}
          // The editor hands Instagram the open page; the lab hands it the first page with cards.
          pictureInput={Platform.OS === 'web' && page ? () => ({ page, title: binder.title, pageNo: binder.pages.indexOf(page) + 1, mat: BinderSurface.mat }) : undefined}
        />
      ) : null}
      {binder && open?.key === 'print' ? (
        <PrintPlaceholdersSheet binder={binder} shell={open.shell} onClose={() => setOpen(null)} onDone={({ summary }) => say(`Downloaded: ${summary}`)} />
      ) : null}
      {binder && open?.key === 'add' ? (
        <AddToBinderSheet
          shell={open.shell}
          binders={addList}
          subtitle="It goes in the next empty pocket."
          onPick={(id) => say(`Picked ${id} (the lab adds nothing).`)}
          onNew={() => say('New binder (the lab makes nothing).')}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {binder && open?.key === 'move' ? (
        <MovePageSheet
          shell={open.shell}
          pages={binder.pages}
          current={Math.min(2, binder.pages.length - 1)}
          pageStyle={binder.pageStyle}
          onSwap={(t) => say(`Swap with page ${t + 1} (the lab moves nothing).`)}
          onMoveBefore={(t) => say(`Move before page ${t + 1} (the lab moves nothing).`)}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {binder && fillPage && open?.key === 'fill' ? (
        <AutoFillSheet
          visible
          shell={open.shell}
          page={fillPage}
          seedCardId={fillPage.slots.find((sl) => sl.cardId)?.cardId ?? null}
          onPlaced={(p, label) => say(`${label}: ${p.length} cards would be placed (the lab places nothing).`)}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {binder && open?.key === 'confirm' ? (
        <ConfirmDialog
          shell={open.shell}
          spec={{
            title: `Delete "${binder.title}"?`,
            message: 'This can’t be undone.',
            confirmLabel: 'Delete binder',
            destructive: true,
            requireText: binder.title,
            consequence: {
              title: `${binder.pages.length} pages and ${binder.pages.reduce((t, p) => t + p.slots.filter((x) => x.cardId).length, 0)} cards will be gone`,
              detail: 'Shared links stop working.',
            },
            onConfirm: () => say('Deleted (the lab deletes nothing).'),
          }}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {binder && open?.key === 'actions' ? (
        <BinderActionsMenu
          shell={open.shell}
          title={binder.title}
          canShare
          onRename={() => say('Rename')}
          onDuplicate={() => say('Duplicate')}
          onShare={() => say('Share')}
          onCover={() => say('Binder cover')}
          onPrint={() => say('Print')}
          onPull={() => say('Pull these cards')}
          onDelete={() => say('Delete')}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </View>
  );
}

/** The swatch picker's sample colours: background, accent, text. */
const LOOKS = {
  gallery: ['#f6f6f8', '#3B82F6', '#222222'],
  sunset: ['#f7efe3', '#d9822b', '#3b2f25'],
  night: ['#131417', '#5B8DF5', '#ececee'],
} as const;

/** Every shared part on its own, wired to local state only. */
function PartsGallery() {
  const [seg, setSeg] = useState<'a' | 'b' | 'c'>('b');
  const [look, setLook] = useState<'gallery' | 'sunset' | 'night'>('gallery');
  const [toggle, setToggle] = useState(true);
  const [pages, setPages] = useState([true, true, false, true, true]);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [lang, setLang] = useState<'en' | 'jp' | 'both'>('en');
  const [mineOnly, setMineOnly] = useState(true);
  const [toast, setToast] = useState(false);
  const [removed, setRemoved] = useState(false);
  const rows = ['Umbreon and friends', 'Pink page project', 'Night types'].filter((t) => t.toLowerCase().includes(q.toLowerCase()));
  return (
    <Panel title="The parts, on their own" sub="Nothing here saves." testID="lab-parts">
      <Field label="Segmented (2 to 4)">
        <Segmented
          value={seg}
          options={[
            { value: 'a', label: 'Only me' },
            { value: 'b', label: 'Anyone with link' },
            { value: 'c', label: 'Discover' },
          ]}
          onChange={setSeg}
          testID="parts-seg"
        />
      </Field>
      <Field label="Choice cards (they turn green)">
        <ChoiceCards
          choices={[
            { key: 'qr', label: 'QR code', icon: <Glyph>▦</Glyph>, onPress: () => 'QR ready' },
            { key: 'pic', label: 'Picture', icon: <Glyph>▣</Glyph>, onPress: () => 'Saved' },
            { key: 'story', label: 'Story 9:16', icon: <Glyph>◎</Glyph>, onPress: () => 'Saved' },
            { key: 'post', label: 'Post 4:5', icon: <Glyph>⧉</Glyph>, onPress: () => 'Saved' },
          ]}
        />
      </Field>
      <Field label="Swatch picker: choose a look" hint="For picking a colour scheme, such as the app's look in Settings. The sample below takes the picked colours.">
        <SwatchPicker
          value={look}
          onChange={setLook}
          options={[
            { value: 'gallery', label: 'Gallery', colours: ['#f6f6f8', '#3B82F6', '#222222'] },
            { value: 'sunset', label: 'Sunset', colours: ['#f7efe3', '#d9822b', '#3b2f25'] },
            { value: 'night', label: 'Night', colours: ['#131417', '#5B8DF5', '#ececee'] },
          ]}
        />
        <View style={[styles.sample, { backgroundColor: LOOKS[look][0] }]}>
          <Text style={[styles.sampleText, { color: LOOKS[look][2] }]}>Sample screen</Text>
          <View style={[styles.sampleBtn, { backgroundColor: LOOKS[look][1] }]}>
            <Text style={styles.sampleBtnText}>Button</Text>
          </View>
        </View>
      </Field>
      <CopyField value="https://michi-maker.com/binder/example" testID="parts-copy" />
      <Field label="Checklist: status in short lines">
        <Checklist
          items={[
            { tone: 'ok', text: 'Link ready to copy' },
            { tone: 'warn', text: 'One page is hidden from visitors' },
            { tone: 'info', text: 'The preview picture is still building' },
          ]}
        />
      </Field>
      <MoreOptions summary="Copies on · 4 of 5 pages shown" testID="parts-more">
        <ToggleRow label="Let people duplicate it" detail="Your art stays credited to you." value={toggle} onChange={setToggle} />
        <Field label="Pages shown">
          <PageToggles pages={pages.map((on, i) => ({ id: String(i), no: i + 1, on, held: i === 4 }))} onToggle={(id, next) => setPages((p) => p.map((v, i) => (String(i) === id ? next : v)))} />
        </Field>
      </MoreOptions>
      <Field label="Search and picker rows">
        <SearchField value={q} onChangeText={setQ} placeholder="Search your binders" />
        <PickerList
          rows={[
            ...rows.map((t) => ({ key: t, title: t, detail: '9 pages · 4 empty pockets', selected: picked === t, onPress: () => setPicked(t) })),
            { key: 'new', title: 'New binder', create: true, onPress: () => setPicked('new') },
          ]}
        />
      </Field>
      <FiltersButton summary={`${mineOnly ? 'My collection' : 'All cards'} · ${lang === 'en' ? 'English' : lang === 'jp' ? 'Japanese' : 'Both'}`} onPress={() => setFiltersOpen(true)} />
      <View style={labStyles.row}>
        <LabButton
          label={removed ? 'Page 2 removed' : 'Remove page 2 (Undo demo)'}
          disabled={removed}
          testID="parts-remove"
          onPress={() => {
            setRemoved(true);
            setToast(true);
          }}
        />
      </View>
      {toast ? (
        <UndoToast
          message="Page 2 removed. Its 9 cards went to the tray."
          duration={0}
          onUndo={() => setRemoved(false)}
          onClose={() => setToast(false)}
        />
      ) : null}
      <ModalShell
        visible={filtersOpen}
        title="Filters"
        subtitle="One sheet for every filter."
        onClose={() => setFiltersOpen(false)}
        secondary={{
          label: 'Reset',
          onPress: () => {
            setLang('en');
            setMineOnly(true);
          },
        }}
        primary={{ label: 'Show results', onPress: () => setFiltersOpen(false) }}>
        <ToggleRow label="Only cards in my collection" value={mineOnly} onChange={setMineOnly} />
        <Field label="Language">
          <Segmented
            value={lang}
            options={[
              { value: 'en', label: 'English' },
              { value: 'jp', label: 'Japanese' },
              { value: 'both', label: 'Both' },
            ]}
            onChange={setLang}
          />
        </Field>
        <Text style={styles.hint}>A real Filters sheet holds every filter of its surface; this one shows the shape.</Text>
      </ModalShell>
    </Panel>
  );
}

const styles = StyleSheet.create({
  page: { gap: Spacing.three, paddingBottom: Spacing.five },
  box: { minWidth: 200 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three, alignItems: 'stretch' },
  cell: { flexGrow: 1, flexBasis: 260 },
  hint: { fontSize: FontSize.label, color: Palette.muted },
  sample: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two, padding: Spacing.three, borderRadius: 12, borderWidth: 1, borderColor: Palette.hairline },
  sampleText: { fontSize: FontSize.body, fontWeight: '600' },
  sampleBtn: { minHeight: 36, paddingHorizontal: Spacing.three, borderRadius: 999, justifyContent: 'center' },
  sampleBtnText: { fontSize: FontSize.label, fontWeight: '600', color: '#ffffff' },
});
