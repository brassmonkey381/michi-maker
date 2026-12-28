/**
 * THE MAT CUSTOMIZER (owner, 2026-11-03; data/matStyle.ts): what the art view's stock card looks
 * like. The paper (a colour, or a picture from the presets, the artists shelf, an upload or a
 * link), the ink, the face, which lines of the card's data the mat carries, how each section
 * sits, and how the ink stays readable over a busy picture: an outline, a scrim, or an ink that
 * follows the picture (owner, 2026-11-03: "ship them all as options for the user to pick from").
 *
 * One panel at two levels: the binder's settings style every mat, and the page bar's Art view
 * popover styles one page's, whose dropdown hands the choice back. The panel never knows
 * which: it shows `value` and reports a patch, and the host decides where the patch lands.
 *
 * THE LAYOUT (MIC-092, owner 2026-12-20: "a mix between F and G"): three one-line groups, Paper,
 * Text and Lines, each saying what it is set to. One opens at a time, in place, onto a ruled table:
 * a setting's name and value on one line, two to a row (MatCells). It fits a phone with no scrolling.
 */
import { Image } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';
import { Image as RNImage, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ArtistShelf, useArtistShelf } from '@/components/binder/ArtistShelf';
import { ArtUploadButton } from '@/components/binder/ArtUploadButton';
import { ImageLinkField } from '@/components/binder/inspector/controls';
import { CellFace, CellRow, CellSwatch, CheckCell, SelectCell, cellStyles } from '@/components/binder/inspector/MatCells';
import { MatColorCell } from '@/components/binder/inspector/MatColorCell';
import { PageArtMaker, type PageArtPage } from '@/components/binder/inspector/PageArtMaker';
import { Palette, Radius } from '@/constants/theme';
import { DEFAULT_MAT_INK, DEFAULT_MAT_PAPER, MAT_ALIGNS, MAT_FIELDS, MAT_FONTS, MAT_LOOKS, MAT_SCRIMS, lookOf, lookPatch, linesSummary, matFields, paperSummary, spreadFits, spreadMinimum, spreadSoftNote, textSummary, type MatAlign, type MatName, type MatStyle, type MatStylePatch } from '@/data/matStyle';
import { presetFor, presetsOf } from '@/data/presetBackdrops';
import { useSuggestedBackgrounds } from '@/lib/suggestedBackgrounds';

type Group = 'paper' | 'text' | 'lines';

const MAT_NAMES: { id: MatName; label: string }[] = [
  { id: 'card', label: 'As printed' },
  { id: 'clean', label: 'Species only' },
  { id: 'none', label: 'None' },
];

const MAT_HALOS: { id: 'off' | 'thin' | 'wide'; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'thin', label: 'Thin' },
  { id: 'wide', label: 'Wide' },
];

const FITS: { id: 'card' | 'page'; label: string; hint: string }[] = [
  { id: 'card', label: 'Each card', hint: 'Every mat shows the whole picture.' },
  { id: 'page', label: 'Whole page', hint: 'One picture across the page, empty pockets too.' },
];

/** The scrim's choices in the panel: the three strengths, and Auto, set per card (MIC-108 adapt). */
const SCRIM_CHOICES: { id: 'off' | 'light' | 'heavy' | 'auto'; label: string }[] = [...MAT_SCRIMS.map((o) => ({ id: o.id, label: o.label })), { id: 'auto', label: 'Auto' }];

/** The picture a look uses when the mat has never had one (MIC-108): the Sunset preset. */
/** The picture Daylight and Midnight use when there has never been one (also MIC-113's start). */
export const LOOK_PICTURE = presetsOf('theme').find((p) => p.id === 'sunset')?.url;

/** The stock layout, then the three sides (matStyle.ts MatAlign). */
const SECTION_ALIGNS: { id: 'stock' | MatAlign; label: string }[] = [{ id: 'stock', label: 'Stock' }, ...MAT_ALIGNS];

/** What the settings mean; the page's panel keeps it behind its (i). */
export const MAT_HELP =
  'Species only cleans the name to the Pokémon it is a card of. Outline and Scrim keep the text readable over a busy picture. Stock is the card as it shipped: name left with HP and Rarity in the corner, each row\u2019s value at the far edge. Lines that do not fit a small pocket are left off.';

export function MatPanel({
  value,
  onChange,
  fieldKey,
  grid,
  cardIds = [],
  pageArt,
  testID,
}: {
  /** MIC-109: this page's cards in pocket order, for a picture drawn from them. One page only, never a binder. */
  pageArt?: PageArtPage;
  /** The cards the mat sits behind, for the suggested backgrounds (MIC-108). */
  cardIds?: readonly string[];
  /** The style in effect here (the page's own, or the binder's when the page has none). */
  value: MatStyle | undefined;
  onChange: (patch: MatStylePatch) => void;
  /** Re-keys the colour fields when the thing being styled changes. */
  fieldKey: string;
  /**
   * The pocket grid the picture would spread across: the page's own, or at the binder level the
   * largest page's. Decides the picture's minimum size (matStyle.ts spreadMinimum).
   */
  grid?: { rows: number; cols: number };
  testID?: string;
}) {
  // A picture put away by the Paper look (MIC-108) is kept, but the panel treats the mat as unpictured.
  const pictured = !!value?.picture && !value?.pictureOff;
  const [group, setGroup] = useState<Group | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [source, setSource] = useState<'artists' | 'link' | null>(null);
  const artists = useArtistShelf('mat');
  // SUGGESTED (MIC-108): the presets and artists' pictures nearest these cards' colours, read
  // only once the picture list is open.
  const suggested = useSuggestedBackgrounds(cardIds, artists, pickerOpen);
  const preset = presetFor(value?.picture);
  const shown = matFields(value);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [spreadNote, setSpreadNote] = useState<string | null>(null);
  // MIC-092: a picture smaller than the page's minimum is offered "Stretch to fill" instead of a
  // refusal, and keeps a soft note while it is stretched. The note is advice, never a block.
  const [small, setSmall] = useState<string | null>(null);
  const spreading = value?.spread === 'page';
  const picture = value?.picture;
  const rows = grid?.rows ?? 0;
  const cols = grid?.cols ?? 0;
  useEffect(() => {
    if (!spreading || !picture || !rows || !cols) return;
    let live = true;
    RNImage.getSize(picture, (w, h) => { if (live) setSmall(spreadSoftNote(w, h, rows, cols)); }, () => {});
    return () => {
      live = false;
    };
  }, [spreading, picture, rows, cols]);
  // Across the page: measured when the pill is pressed, so a picture from any source (preset,
  // shelf, upload, link) is judged the same way. Big enough spreads at once; smaller is offered a
  // stretch with the size it would want.
  const toggleSpread = () => {
    if (spreading) {
      setSpreadNote(null);
      setSmall(null);
      onChange({ spread: null });
      return;
    }
    if (!value?.picture || !grid) return;
    const min = spreadMinimum(grid.rows, grid.cols);
    RNImage.getSize(
      value.picture,
      (w, h) => {
        if (spreadFits(w, h, grid.rows, grid.cols)) {
          setSpreadNote(null);
          setSmall(null);
          onChange({ spread: 'page' });
        } else {
          setSpreadNote(`This picture is ${w}\u00d7${h}. A ${grid.rows}\u00d7${grid.cols} page looks sharpest at ${min.w}\u00d7${min.h} or more.`);
        }
      },
      () => setSpreadNote(`Could not measure this picture. A ${grid.rows}\u00d7${grid.cols} page looks sharpest at ${min.w}\u00d7${min.h} or more.`),
    );
  };
  const stretch = () => {
    setSpreadNote(null);
    onChange({ spread: 'page' });
  };
  const toggle = (id: (typeof MAT_FIELDS)[number]['id']) => {
    const next = shown.includes(id) ? shown.filter((f) => f !== id) : [...shown, id];
    onChange({ fields: next });
  };
  const id = (part: string) => (testID ? `${testID}-${part}` : undefined);
  const align = (section: 'name' | 'rows' | 'dex', side: 'stock' | MatAlign) =>
    onChange({ align: { [section]: side === 'stock' || (section === 'dex' && side === 'right') ? null : side } });
  const pick = (next: string) => {
    setUploadError(null);
    setSpreadNote(null);
    onChange({ picture: next, pictureOff: null });
  };
  const look = lookOf(value);
  // THE LOOKS (MIC-108): one tap sets a whole style; every setting below stays editable.
  const looksRow = (
    <View style={local.looks} testID={id('looks')}>
      <Text style={[local.foldTitle, local.looksTitle]}>Looks</Text>
      <View style={local.lookChips}>
        {MAT_LOOKS.map((l) => {
          const on = look === l.id;
          return (
            <Pressable key={l.id} onPress={() => onChange(lookPatch(l.id, value, LOOK_PICTURE))} accessibilityRole="button" aria-selected={on} accessibilityLabel={`${l.label}: ${l.blurb}`} testID={id(`look-${l.id}`)} style={({ pressed }) => [local.lookChip, on && local.lookChipOn, pressed && cellStyles.pressed]}>
              <Text style={[local.lookText, on && local.lookTextOn]} numberOfLines={1}>{l.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
  const sourceButton = (label: string, on: boolean, onPress: () => void, part: string) => (
    <Pressable onPress={onPress} accessibilityRole="button" aria-selected={on} testID={id(part)} style={({ pressed }) => [local.source, on && local.sourceOn, pressed && cellStyles.pressed]}>
      <Text style={local.sourceText}>{label}</Text>
    </Pressable>
  );
  const pictureSays = pictured ? (preset?.label ?? 'Yours') : 'None';

  const picker = (
    <View style={local.picker} testID={id('picker')}>
      {suggested.length ? (
        <>
          <Text style={local.note}>Suggested for these cards</Text>
          <View style={local.presets} testID={id('suggested')}>
            {suggested.map((p) => {
              const on = pictured && picture === p.url;
              return (
                <Pressable key={p.id} onPress={() => pick(p.url)} accessibilityRole="button" accessibilityLabel={`Suggested: ${p.label}`} aria-selected={on} testID={id(`suggested-${p.id}`)} style={[local.preset, on && local.presetOn]}>
                  <Image source={{ uri: p.thumb }} style={local.presetImage} contentFit="cover" cachePolicy="memory-disk" transition={0} />
                </Pressable>
              );
            })}
          </View>
          <Text style={local.note}>All pictures</Text>
        </>
      ) : null}
      <View style={local.presets} testID={id('presets')}>
        {presetsOf('texture').map((p) => {
          const on = preset?.id === p.id;
          return (
            <Pressable key={p.id} onPress={() => pick(p.url)} accessibilityRole="button" accessibilityLabel={`${p.label}, by ${p.author}`} aria-selected={on} testID={id(`presets-${p.id}`)} style={[local.preset, on && local.presetOn]}>
              <Image source={{ uri: p.thumb }} style={local.presetImage} contentFit="cover" cachePolicy="memory-disk" transition={0} />
            </Pressable>
          );
        })}
      </View>
      {preset ? (
        <Text style={local.note} numberOfLines={1}>
          {preset.label}, by{' '}
          <Text style={local.link} onPress={() => Linking.openURL(preset.page).catch(() => {})}>
            {preset.author}
          </Text>{' '}
          on {preset.provider === 'pexels' ? 'Pexels' : 'Pixabay'}
        </Text>
      ) : null}
      <View style={local.sources}>
        {artists.length ? sourceButton('Artists', source === 'artists', () => setSource((s) => (s === 'artists' ? null : 'artists')), 'artists-open') : null}
        {Platform.OS === 'web' ? (
          <View style={local.upload} testID={id('upload')}>
            <ArtUploadButton outlined onUploaded={pick} onError={setUploadError} />
          </View>
        ) : null}
        {sourceButton('Link', source === 'link', () => setSource((s) => (s === 'link' ? null : 'link')), 'link-open')}
        {pictured ? sourceButton('None', false, () => onChange({ picture: null }), 'no-picture') : null}
      </View>
      {uploadError ? <Text style={local.note}>{uploadError}</Text> : null}
      {source === 'artists' ? <ArtistShelf surface="mat" large value={picture} onPick={pick} testID={id('artists')} /> : null}
      {source === 'link' ? <ImageLinkField large value={picture} onChange={pick} testID={id('link')} /> : null}
    </View>
  );

  const fitted = pictured && !!grid;
  const paperCell = (left: boolean) => (
    <MatColorCell key={`${fieldKey}-paper`} label="Paper" left={left} value={value?.paper ?? DEFAULT_MAT_PAPER} onChange={(paper) => onChange({ paper })} testID={id('paper')} />
  );
  const paperGroup = (
    <>
      <CellRow>
        <Pressable onPress={() => setPickerOpen((v) => !v)} accessibilityRole="button" aria-expanded={pickerOpen} accessibilityLabel={`Picture: ${pictureSays}`} testID={id('picture')} style={({ pressed }) => [cellStyles.half, cellStyles.cell, pickerOpen && cellStyles.on, pressed && cellStyles.pressed]}>
          <CellFace label="Picture" value={pictureSays} picture={pictured ? (preset?.thumb ?? picture) : undefined} up={pickerOpen} />
        </Pressable>
        {fitted ? <SelectCell label="Fit" left value={spreading ? 'page' : 'card'} options={FITS} onChange={toggleSpread} testID={id('spread')} /> : paperCell(true)}
      </CellRow>
      {pickerOpen ? picker : null}
      {spreadNote && !spreading ? (
        <View style={local.stretch}>
          <Text style={[local.note, local.grow]} testID={id('spread-note')}>{spreadNote}</Text>
          <Pressable onPress={stretch} accessibilityRole="button" testID={id('stretch')} style={({ pressed }) => [local.stretchButton, pressed && cellStyles.pressed]}>
            <Text style={local.stretchText}>Stretch to fill</Text>
          </Pressable>
        </View>
      ) : null}
      {spreading && small ? (
        <View style={local.stretch}>
          <Text style={[local.note, local.grow]} testID={id('spread-on')}>{small}</Text>
        </View>
      ) : null}
      {pictured ? (
        <CellRow>
          {fitted ? paperCell(false) : null}
          <SelectCell
            label="Scrim"
            left={fitted}
            value={value?.adapt ? 'auto' : (MAT_SCRIMS.find((o) => o.value === (value?.scrim ?? 0)) ?? MAT_SCRIMS[value?.scrim ? 2 : 0]).id}
            options={SCRIM_CHOICES}
            onChange={(next) => {
              // Auto (MIC-108): set per card, as strong as each card's text needs; the strength chosen is its floor.
              if (next === 'auto') return onChange({ adapt: true, scrim: value?.scrim ?? 0.5 });
              const found = MAT_SCRIMS.find((o) => o.id === next);
              onChange({ scrim: found && found.value > 0 ? found.value : null, adapt: null });
            }}
            testID={id('scrim')}
          />
        </CellRow>
      ) : null}
    </>
  );

  const autoInk = pictured && !!value?.autoInk;
  const textGroup = (
    <>
      <CellRow>
        {/* Picking a colour is choosing it over the picture's, so it takes the ink back. */}
        <MatColorCell key={`${fieldKey}-ink`} label="Ink" value={value?.ink ?? DEFAULT_MAT_INK} display={autoInk ? 'Auto' : undefined} onChange={(ink) => onChange({ ink, autoInk: null })} testID={id('ink')} />
        <SelectCell label="Font" left value={value?.font ?? 'serif'} options={MAT_FONTS} onChange={(font) => onChange({ font: font === 'serif' ? null : font })} testID={id('font')} />
      </CellRow>
      <CellRow>
        <SelectCell label="Name" value={value?.name ?? 'card'} options={MAT_NAMES} onChange={(name) => onChange({ name: name === 'card' ? null : name })} testID={id('name')} />
        <SelectCell label="Name side" left value={value?.align?.name ?? 'stock'} options={SECTION_ALIGNS} onChange={(side) => align('name', side)} testID={id('align-name')} />
      </CellRow>
      <CellRow>
        <SelectCell label="Outline" value={value?.halo ?? 'off'} options={MAT_HALOS} onChange={(halo) => onChange({ halo: halo === 'off' ? null : halo })} testID={id('halo')} />
        {pictured ? (
          <CheckCell label="Ink from picture" left on={autoInk} onPress={() => onChange({ autoInk: autoInk ? null : true })} accessibilityLabel="Ink from picture: dark ink where the picture is light under the text, light ink where it is dark, mat by mat" testID={id('auto-ink')} />
        ) : null}
      </CellRow>
    </>
  );

  const linesGroup = (
    <View testID={id('fields')}>
      {[0, 2, 4, 6].map((i) => (
        <CellRow key={i}>
          {MAT_FIELDS.slice(i, i + 2).map((f, k) => (
            <CheckCell key={f.id} label={f.label} left={k === 1} on={shown.includes(f.id)} onPress={() => toggle(f.id)} accessibilityLabel={`${f.label}: ${f.blurb}`} testID={id(`field-${f.id}`)} />
          ))}
        </CellRow>
      ))}
      <CellRow>
        <SelectCell label="Rows side" value={value?.align?.rows ?? 'stock'} options={SECTION_ALIGNS} onChange={(side) => align('rows', side)} testID={id('align-rows')} />
        <SelectCell label="Dex side" left value={value?.align?.dex ?? 'right'} options={MAT_ALIGNS} onChange={(side) => align('dex', side)} testID={id('align-dex')} />
      </CellRow>
    </View>
  );

  const groups: { key: Group; title: string; says: string; mark?: ReactNode; body: ReactNode }[] = [
    { key: 'paper', title: 'Paper', says: paperSummary(value, preset?.label), mark: <CellSwatch colour={value?.paper ?? DEFAULT_MAT_PAPER} picture={pictured ? (preset?.thumb ?? picture) : undefined} />, body: paperGroup },
    { key: 'text', title: 'Text', says: textSummary(value), mark: <CellSwatch colour={value?.ink ?? DEFAULT_MAT_INK} />, body: textGroup },
    { key: 'lines', title: 'Lines', says: linesSummary(value), body: linesGroup },
  ];

  return (
    <View style={local.table} testID={testID}>
      {looksRow}
      {pageArt ? <PageArtMaker key={pageArt.pageId} page={pageArt} testID={id('page-art')} /> : null}
      {groups.map((g) => {
        const on = group === g.key;
        return (
          <View key={g.key} style={local.rule}>
            <Pressable onPress={() => setGroup(on ? null : g.key)} accessibilityRole="button" aria-expanded={on} accessibilityLabel={`${g.title}: ${g.says}`} testID={id(`group-${g.key}`)} style={({ pressed }) => [local.fold, on && local.foldOn, pressed && cellStyles.pressed]}>
              <Text style={local.foldTitle}>{g.title}</Text>
              {g.mark}
              <Text style={local.foldSays} numberOfLines={1}>{g.says}</Text>
              <Text style={cellStyles.chevron}>{on ? '▴' : '▾'}</Text>
            </Pressable>
            {on ? g.body : null}
          </View>
        );
      })}
    </View>
  );
}

const local = StyleSheet.create({
  table: { alignSelf: 'stretch', borderRadius: 12, borderWidth: 1, borderColor: Palette.hairlineStrong, backgroundColor: Palette.surface, overflow: 'hidden' },
  rule: { borderTopWidth: 1, borderTopColor: Palette.hairlineStrong },
  /** The Looks row (MIC-108): its title in the groups' column, four chips sharing the rest. */
  looks: { minHeight: 52, flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 10, paddingVertical: 4 },
  // Two rows on a phone (MIC-108 stills: five in one row cut 'Daylight' to 'Dayli...').
  lookChips: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  lookChip: { flexGrow: 1, flexBasis: '30%', minWidth: 0, minHeight: 44, borderRadius: Radius.control, borderWidth: 1, borderColor: Palette.controlBorder, backgroundColor: Palette.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  lookChipOn: { borderColor: Palette.accent, backgroundColor: Palette.accentSoft },
  lookText: { fontSize: 13, fontWeight: '600', color: Palette.ink },
  lookTextOn: { color: Palette.ink },
  fold: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10 },
  foldOn: { backgroundColor: Palette.panel },
  foldTitle: { width: 48, fontSize: 15, fontWeight: '700', color: Palette.ink },
  /** Level with the first row of chips. */
  looksTitle: { marginTop: 12 },
  foldSays: { flex: 1, minWidth: 0, fontSize: 14, color: Palette.muted },
  picker: { gap: 8, padding: 8, borderTopWidth: 1, borderTopColor: Palette.hairline, backgroundColor: Palette.panel },
  /** Ten textures, five to a row, all on screen. */
  presets: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 4 },
  preset: { width: '20%', height: 46, borderRadius: Radius.control, borderWidth: 2, borderColor: 'transparent', padding: 2 },
  presetOn: { borderColor: Palette.accent },
  presetImage: { flex: 1, borderRadius: Radius.control - 2, backgroundColor: Palette.surface },
  sources: { flexDirection: 'row', gap: 8 },
  upload: { flex: 1.3, minWidth: 0 },
  source: { flex: 1, minWidth: 0, minHeight: 44, borderRadius: Radius.control, borderWidth: 1, borderColor: Palette.controlBorder, backgroundColor: Palette.surface, alignItems: 'center', justifyContent: 'center' },
  sourceOn: { borderColor: Palette.accent, backgroundColor: Palette.accentSoft },
  sourceText: { fontSize: 14, fontWeight: '600', color: Palette.ink },
  stretch: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingHorizontal: 10, borderTopWidth: 1, borderTopColor: Palette.hairline, backgroundColor: Palette.panel },
  stretchButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: Radius.control, backgroundColor: Palette.accent },
  stretchText: { fontSize: 14, fontWeight: '600', color: Palette.accentText },
  grow: { flex: 1, minWidth: 0 },
  note: { fontSize: 13, lineHeight: 18, color: Palette.muted },
  link: { textDecorationLine: 'underline' },
});
