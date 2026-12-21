/**
 * THE INSPECTOR'S CONTROLS: the rows every section is built from.
 *
 * These began life inside BinderScreen, spread across three modals (View, Binder details, Page
 * details) and the pocket colour dialog. They are here so the same rows can be laid out in a
 * modal today and in the docked inspector next (see the inspector plan, 2026-09-14), with no
 * layout of their own: a section is a column of rows, and whatever holds the section decides the
 * width, the scrolling and the chrome.
 */
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ArtistShelf } from '@/components/binder/ArtistShelf';
import { ArtUploadButton } from '@/components/binder/ArtUploadButton';
import { ColorField } from '@/components/binder/ColorField';
import { PresetPictureGrid } from '@/components/binder/PresetPictureGrid';
import { ThemedText } from '@/components/themed-text';
import { useInModalShell } from '@/components/ui/modal/ModalShell';
import { FontSize, Palette, Radius, Weight } from '@/constants/theme';
import { WEAR_NONE, isImageRef, resolveWear } from '@/data/pageStyle';
import { flag } from '@/lib/flags';

import { useTheme } from '@/hooks/use-theme';

/**
 * MIC-086 round 3 (?dev=1): group heads at the 13 px floor and 44 px tall (owner review, 2026-12-01).
 * Round 6 (same flag): the small labels and notes at 13, Seg 44 pt tall inside a ModalShell, 16 between a
 * section's rows, and a WearRow's label on its own line instead of an 86 px label column.
 */
const MODAL_SHELL = flag('modal-shell');

/**
 * A NAMED GROUP OF ROWS (owner, 2026-09-15: "improve groupings"). The settings sheet had grown to
 * nine rows in one column with nothing saying which belonged together, so Zipper sat under Page
 * style as if it were one. A group gives a run of rows a heading and a rule above it, and an
 * optional note for the one thing a heading cannot say (that the view rows are yours, not the
 * binder's).
 */
export function Group({
  title,
  note,
  children,
  testID,
  summary,
  defaultOpen = false,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
  testID?: string;
  /**
   * FOLDED BY DEFAULT, WITH A GLIMPSE (owner, 2026-11-05: "every thing involving a picker needs
   * to be collapsable, collapsed by default ... showing just a small image / ui element next to
   * it"). The summary is that glimpse: a swatch, the chosen name, the track; it sits beside the
   * title while the group is folded and gives way to the note when it is open.
   */
  summary?: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View style={styles.group} testID={testID}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${title}: ${open ? 'fold' : 'open'}`}
        testID={testID ? `${testID}-head` : undefined}
        style={[styles.groupHead, MODAL_SHELL && styles.groupHeadV2]}>
        {/* The words wrap inside their own column, so the chevron keeps the row's end and never
            drops to a line of its own under a long note (MIC-039 p33). */}
        <View style={styles.groupWords}>
          <Text style={[styles.groupTitle, MODAL_SHELL && styles.groupTitleV2]}>{title}</Text>
          {open ? (note ? <Text style={[styles.groupNote, MODAL_SHELL && styles.groupNoteV2]}>{note}</Text> : null) : summary ? <View style={styles.groupSummary}>{summary}</View> : null}
        </View>
        <Text style={styles.groupChevron}>{open ? '▾' : '▸'}</Text>
      </Pressable>
      {open ? <View style={styles.section}>{children}</View> : null}
    </View>
  );
}

/** The glimpse a folded group shows: a swatch (a colour, a picture, or nothing) and a few words. */
export function GroupSummary({ swatch, text }: { swatch?: string | null; text?: string }) {
  const picture = isImageRef(swatch) ? swatch : undefined;
  return (
    <>
      {swatch === undefined ? null : picture ? (
        <Image source={{ uri: picture }} style={styles.swatch} contentFit="cover" />
      ) : (
        <View style={[styles.swatch, { backgroundColor: swatch ?? 'transparent' }]} />
      )}
      {text ? (
        <Text style={[styles.summaryText, MODAL_SHELL && styles.groupNoteV2]} numberOfLines={1}>
          {text}
        </Text>
      ) : null}
    </>
  );
}

/** A labelled row: the name on the left, its controls wrapping after it. */
export function Row({ label, children, testID }: { label: string; children: React.ReactNode; testID?: string }) {
  return (
    <View style={styles.inlineRow} testID={testID}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.inlineLabel}>
        {label}
      </ThemedText>
      {children}
    </View>
  );
}

/** A segmented control: one of a short list, the chosen one lifted. */
export function Seg<T extends string>({
  options,
  value,
  onChange,
  labelOf,
  wrap,
  tall,
}: {
  options: readonly { id: T; label: string; blurb?: string; disabled?: boolean }[];
  value: T;
  onChange: (id: T) => void;
  /** The accessible name when the label alone does not say enough. */
  labelOf?: (o: { id: T; label: string; blurb?: string }) => string;
  /** Lets a long row fold onto more lines instead of running out of its panel (the game row). */
  wrap?: boolean;
  /** A 44 pt touch target with 15 pt text, for a page on a phone (MIC-020). The editor's inspector keeps the snug one.
   *  Round 6: defaults to tall inside a ModalShell (only drawn under the modal-shell flag); pass
   *  `tall={false}` there for the snug one. Outside a shell the default stays snug. */
  tall?: boolean;
}) {
  const inShell = useInModalShell();
  const isTall = tall ?? inShell;
  return (
    <View style={[styles.segGroup, wrap && styles.segGroupWrap]}>
      {options.map((o) => {
        const active = o.id === value;
        return (
          <Pressable
            key={o.id}
            onPress={() => onChange(o.id)}
            accessibilityRole="button"
            accessibilityState={{ selected: active, disabled: !!o.disabled }}
            accessibilityLabel={labelOf ? labelOf(o) : o.blurb ? `${o.label}: ${o.blurb}` : o.label}
            style={[styles.seg, isTall && styles.segTall, active && styles.segActive, o.disabled && styles.segDisabled]}>
            <Text style={[styles.segText, isTall && styles.segTextTall, active && styles.segTextActive]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A chip that is on or off, for a set where several can be on at once. */
export function ToggleChip({ label, on, onPress, accessibilityLabel }: { label: string; on: boolean; onPress: () => void; accessibilityLabel?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={accessibilityLabel ?? label}>
      <View style={[styles.chip, on && styles.chipActive]}>
        <Text style={[styles.chipText, on && styles.chipTextActive]}>{label}</Text>
      </View>
    </Pressable>
  );
}

export function PillButton({
  label,
  onPress,
  tone = 'default',
  disabled = false,
  active = false,
  testID,
}: {
  label: string;
  onPress: () => void;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  /** The pill names the current state (a chosen option), not an action: outlined in the brand colour. */
  active?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      style={({ pressed }) => [
        styles.pill,
        tone === 'danger' && styles.pillDanger,
        active && styles.pillActive,
        pressed && styles.pressed,
        disabled && styles.pillDisabled,
      ]}>
      <Text style={[styles.pillText, tone === 'danger' && styles.pillTextDanger, active && styles.pillTextActive]}>{label}</Text>
    </Pressable>
  );
}

/** A colour swatch in the width every colour row shares, so the rows line up. */
export function ColorBox({ fieldKey, value, onChange }: { fieldKey: string; value?: string; onChange: (hex: string) => void }) {
  return (
    <View style={styles.colorFieldBox}>
      <ColorField key={fieldKey} value={value} onChange={onChange} />
    </View>
  );
}

/**
 * ONE ROW OF WHAT A POCKET WEARS: a sleeve colour, or an art backing, at the binder, the page or
 * the pocket. Three states (owner, 2026-09-14): a colour of its own, "None" (bare here even if the
 * layer above wears one), or nothing set, which inherits. The colour swatch always shows what is
 * in effect so the picker opens on it; `inherit` is the pill that hands the choice back up (absent
 * at the binder, which has nothing above it, so there "None" and clearing are the same thing).
 */
/**
 * A PICTURE BY LINK (owner, 2026-09-15). A field for an image address; it hands over the address
 * once it is one (http or https), on Enter or when the field is left, and never anything else, so
 * a half-typed link changes nothing. Shows the current picture's address when there is one.
 */
export function ImageLinkField({ value, onChange, large = false, testID }: { value?: string; onChange: (url: string) => void; /** A 44 px field and a 13 px note. */ large?: boolean; testID?: string }) {
  const theme = useTheme();
  const [text, setText] = useState(isImageRef(value) ? value : '');
  // WHAT HAPPENED TO THE LINK (owner, 2026-09-15: "how do we know if it worked?"). The address is
  // applied the moment it is a complete http(s) link, with no Enter needed (a popover that closes
  // on an outside tap never got the blur), and a small preview of it reports whether the picture
  // loads: a page address or a host that refuses hotlinks fails here, in words, not in silence.
  // What the preview learned about an address, remembered with the address it is about, so a
  // result for the previous link never describes the next one.
  const [loaded, setLoaded] = useState<{ uri: string; ok: boolean } | null>(null);
  const trimmed = text.trim();
  const usable = isImageRef(trimmed);
  const status: 'idle' | 'loading' | 'ok' | 'failed' = !trimmed
    ? 'idle'
    : !usable
      ? 'failed'
      : loaded?.uri === trimmed
        ? loaded.ok
          ? 'ok'
          : 'failed'
        : 'loading';
  useEffect(() => {
    if (!usable || trimmed === value) return;
    const t = setTimeout(() => onChange(trimmed), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- apply once per typed address
  }, [trimmed]);
  const note =
    status === 'ok'
      ? 'Picture loaded. It is in use.'
      : status === 'failed'
        ? trimmed && !usable
          ? 'Paste a full link that starts with https://'
          : 'That link did not load. It needs to point straight at an image (a .jpg or .png address), and some sites refuse to be linked.'
        : status === 'loading'
          ? 'Loading the picture…'
          : 'Paste a direct link to an image.';
  return (
    <View style={styles.linkBox}>
      <View style={styles.linkRow}>
        {usable ? (
          <View style={styles.linkPreview}>
            <ColorPreview uri={trimmed} onLoad={() => setLoaded({ uri: trimmed, ok: true })} onError={() => setLoaded({ uri: trimmed, ok: false })} />
          </View>
        ) : null}
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="https://… image link"
          placeholderTextColor={theme.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          testID={testID}
          style={[styles.fieldInput, styles.linkInput, large && styles.linkInputLarge, { color: theme.text, borderColor: theme.backgroundSelected, backgroundColor: theme.backgroundElement }]}
        />
      </View>
      <Text style={[styles.linkNote, large && styles.linkNoteLarge, status === 'failed' && styles.linkNoteBad, status === 'ok' && styles.linkNoteGood]} testID={testID ? `${testID}-status` : undefined}>
        {note}
      </Text>
    </View>
  );
}

/** The link's picture, small, only to learn whether it loads. */
function ColorPreview({ uri, onLoad, onError }: { uri: string; onLoad: () => void; onError: () => void }) {
  return <Image source={{ uri }} style={styles.linkPreviewImg} contentFit="cover" cachePolicy="memory-disk" transition={0} onLoad={onLoad} onError={onError} />;
}

export function WearRow({
  label,
  fieldKey,
  own,
  above,
  inherit,
  onChange,
  testID,
  surface,
  none = true,
  extra,
}: {
  label: string;
  fieldKey: string;
  /** This layer's own value: a colour, a picture, WEAR_NONE, or nothing. */
  own: string | null | undefined;
  /** What the layers above resolve to, already reduced. */
  above?: string;
  /** Label of the hand-it-back pill, e.g. "Use binder's". Omit at the top layer. */
  inherit?: string;
  /** A colour, a picture, WEAR_NONE, or null to inherit. */
  onChange: (value: string | null) => void;
  testID?: string;
  /** Which artists shelf this row offers (data/artists.ts). Read from the fieldKey when omitted. */
  surface?: 'sleeve' | 'backing' | 'background';
  /** Whether "None" is a state here. A page background has no none: the page is always some colour. */
  none?: boolean;
  /** More controls on the first row, after the pills (the page bar's "All pages"). */
  extra?: React.ReactNode;
}) {
  // Which artists shelf this row offers: a sleeve or a backing (data/artists.ts surfaces), named
  // in its fieldKey or testID even when the label is just "Colour" (the page bar's popover), or
  // a page background when the host says so. A picked piece is an ordinary picture address here.
  const artistSurface = surface ?? (/sleeve/i.test(`${fieldKey} ${testID ?? ''} ${label}`) ? 'sleeve' : 'backing');
  const isNone = own === WEAR_NONE;
  const [uploadError, setUploadError] = useState<string | null>(null);
  const inEffect = resolveWear(own, above);
  const pictured = isImageRef(inEffect);
  // The link field shows when the value in effect IS a picture, or when asked for.
  const [linkOpen, setLinkOpen] = useState(false);
  const showLink = pictured || linkOpen;
  return (
    <View style={styles.wearRows}>
      {MODAL_SHELL ? (
        <>
          <Text style={styles.wearLabelV2} testID={testID ? `${testID}-label` : undefined}>
            {label}
          </Text>
          <ColorBox fieldKey={`${fieldKey}-${isNone ? 'none' : pictured ? 'picture' : 'colour'}`} value={pictured ? undefined : (inEffect ?? '#ffffff')} onChange={onChange} />
        </>
      ) : (
        <Row label={label}>
          <ColorBox fieldKey={`${fieldKey}-${isNone ? 'none' : pictured ? 'picture' : 'colour'}`} value={pictured ? undefined : (inEffect ?? '#ffffff')} onChange={onChange} />
        </Row>
      )}
      {/* THE OPTIONS ON ONE LEFT EDGE (MIC-039 p34): wrapped after the colour field, Picture landed
          at the far right and the next option on a line of its own, indented. They now take a row
          of their own, starting under the colour field, evenly spaced. */}
      <View style={[styles.wearOptions, MODAL_SHELL && styles.wearOptionsV2]}>
        <PillButton label="Picture" active={pictured} onPress={() => setLinkOpen((v) => !v)} testID={testID ? `${testID}-picture` : undefined} />
        {none ? <PillButton label="None" active={isNone} onPress={() => onChange(inherit ? WEAR_NONE : null)} testID={testID ? `${testID}-none` : undefined} /> : null}
        {inherit && own ? <PillButton label={inherit} onPress={() => onChange(null)} testID={testID ? `${testID}-inherit` : undefined} /> : null}
        {extra}
      </View>
      {/* PRESETS FIRST (owner, 2026-10-13): a row of textures to tap, then the link field for a
          picture of your own. Both store an address; the row only makes the common case one tap. */}
      {showLink ? <PresetPictureGrid kind="texture" value={pictured ? inEffect : undefined} onPick={onChange} testID={testID ? `${testID}-presets` : undefined} /> : null}
      {showLink ? <ArtistShelf surface={artistSurface} value={pictured ? inEffect : undefined} onPick={(url) => onChange(url)} testID={testID ? `${testID}-artists` : undefined} /> : null}
      {/* AN UPLOAD (owner, 2026-11-03): a picture of your own, beside the link for one elsewhere. */}
      {showLink ? (
        <View style={styles.uploadRow} testID={testID ? `${testID}-upload` : undefined}>
          <ArtUploadButton
            onUploaded={(url) => {
              setUploadError(null);
              onChange(url);
            }}
            onError={setUploadError}
          />
          <Text style={[styles.groupNote, styles.uploadNote]}>{uploadError ?? 'A picture of your own.'}</Text>
        </View>
      ) : null}
      {showLink ? <ImageLinkField value={pictured ? inEffect : undefined} onChange={onChange} testID={testID ? `${testID}-link` : undefined} /> : null}
    </View>
  );
}

export function LabeledInput({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
  style,
  testID,
  onBlur,
  labelRow,
}: {
  label: string;
  /** Round 6: drawn in place of the plain label (NameField's label line with ✨ Ideas on it). */
  labelRow?: React.ReactNode;
  value: string;
  onChangeText: (text: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  multiline?: boolean;
  style?: object;
  testID?: string;
}) {
  const theme = useTheme();
  return (
    <View style={style}>
      {labelRow ?? <Text style={[styles.fieldMiniLabel, { color: theme.textSecondary }]}>{label}</Text>}
      <TextInput
        accessibilityLabel={labelRow ? label : undefined}
        value={value}
        onChangeText={onChangeText}
        onBlur={onBlur}
        placeholder={placeholder}
        placeholderTextColor={theme.textSecondary}
        multiline={multiline}
        testID={testID}
        style={[
          styles.fieldInput,
          multiline && styles.fieldInputMulti,
          { color: theme.text, borderColor: theme.backgroundSelected, backgroundColor: theme.backgroundElement },
        ]}
      />
    </View>
  );
}

export const styles = StyleSheet.create({
  /** A section: rows down a column, the same gap the modals used. */
  section: { gap: MODAL_SHELL ? 16 : 10, alignSelf: 'stretch' },
  /** Groups down a column: each brings its own rule, so nothing sits between them. */
  groups: { alignSelf: 'stretch' },
  /** A group: a rule, its name, then its rows. Groups stack with no extra gap; the rule is the gap. */
  group: { alignSelf: 'stretch', gap: 8, paddingTop: 10, paddingBottom: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Palette.hairline },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  groupWords: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8, rowGap: 2 },
  groupTitle: { fontSize: FontSize.xs, fontWeight: Weight.semibold, textTransform: 'uppercase', letterSpacing: 0.6, color: Palette.muted },
  groupChevron: { fontSize: 14, color: Palette.muted },
  groupHeadV2: { minHeight: 44 },
  groupTitleV2: { fontSize: 15, textTransform: 'none', letterSpacing: 0, color: Palette.ink },
  groupNoteV2: { fontSize: 13 },
  groupSummary: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, minWidth: 0 },
  summaryText: { fontSize: FontSize.sm, color: Palette.ink2 },
  swatch: { width: 16, height: 16, borderRadius: 4, borderWidth: 1, borderColor: Palette.hairlineStrong },
  groupNote: { fontSize: MODAL_SHELL ? FontSize.label : FontSize.xs, color: Palette.muted },
  inlineRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  /** A fixed column, so every row's first control starts at the same x whatever its name's length. */
  inlineLabel: { minWidth: 76, marginRight: 2 },
  /** Starts where a Row's first control does: the label column plus the row's gap. */
  wearOptions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginLeft: 86 },
  /** Round 6: the label has its own line, so the options start at the row's left edge. */
  wearOptionsV2: { marginLeft: 0 },
  wearLabelV2: { fontSize: FontSize.label, lineHeight: 18, fontWeight: Weight.semibold, color: Palette.muted },
  colorFieldBox: { width: 170 },
  segGroup: { flexDirection: 'row', alignItems: 'center', backgroundColor: Palette.panel, borderRadius: Radius.pill, padding: 2 },
  segGroupWrap: { flexWrap: 'wrap', alignSelf: 'flex-start', borderRadius: Radius.control },
  seg: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: Radius.pill },
  segTall: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14 },
  segTextTall: { fontSize: 15 },
  /** An option that cannot be taken right now; the press still fires so the screen can say why. */
  segDisabled: { opacity: 0.4 },
  segActive: {
    backgroundColor: Palette.surface,
    shadowColor: '#000000',
    shadowOpacity: 0.1,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segText: { fontSize: FontSize.label, color: Palette.muted, fontWeight: Weight.medium },
  segTextActive: { color: Palette.ink, fontWeight: Weight.semibold },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: Radius.pill, backgroundColor: Palette.panel },
  chipActive: { backgroundColor: Palette.accent },
  chipText: { fontSize: FontSize.label, color: Palette.ink2 },
  chipTextActive: { color: Palette.accentText, fontWeight: Weight.semibold },
  pill: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: Radius.pill, backgroundColor: Palette.panel },
  pillDisabled: { opacity: 0.4 },
  pillDanger: { backgroundColor: Palette.dangerBg },
  pillActive: { backgroundColor: Palette.surface, borderWidth: 1.5, borderColor: Palette.accent, paddingVertical: 6.5, paddingHorizontal: 12.5 },
  pillText: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink2 },
  pillTextDanger: { color: Palette.dangerAlt },
  pillTextActive: { color: Palette.accent },
  pressed: { opacity: 0.7 },
  fieldMiniLabel: { fontSize: MODAL_SHELL ? FontSize.label : FontSize.xs, fontWeight: Weight.semibold, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 3 },
  fieldInput: { borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 10, paddingVertical: 6, fontSize: FontSize.control },
  fieldInputMulti: { minHeight: 36, textAlignVertical: 'top' },
  /** A wear row and, under it, its picture link when one is wanted. */
  wearRows: { gap: 6, alignSelf: 'stretch' },
  uploadRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  uploadNote: { flex: 1 },
  linkBox: { gap: 4, alignSelf: 'stretch' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  linkInput: { flex: 1, minWidth: 0, fontSize: FontSize.label },
  linkInputLarge: { height: 44 },
  linkNoteLarge: { fontSize: FontSize.label, lineHeight: 18 },
  linkPreview: { width: 36, height: 36, borderRadius: Radius.control, overflow: 'hidden', backgroundColor: Palette.panel, borderWidth: 1, borderColor: Palette.hairline },
  linkPreviewImg: { width: 36, height: 36 },
  linkNote: { fontSize: MODAL_SHELL ? FontSize.label : FontSize.xs, color: Palette.muted, lineHeight: MODAL_SHELL ? 18 : 15 },
  linkNoteBad: { color: Palette.dangerAlt },
  linkNoteGood: { color: Palette.ink2 },
});
