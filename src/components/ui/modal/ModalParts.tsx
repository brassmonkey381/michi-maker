/**
 * THE PARTS INSIDE A MODAL (MIC-086). One of each, so every modal's selectors, folds and rows look
 * and behave the same. Michi tokens, 44 pt taps, 13 pt text floor.
 *
 *   Section        a short upper-case heading over a group of rows (16 between rows, 24 between sections)
 *   Field          a small upper-case label over its control; `info` puts the help behind an (i)
 *   Segmented      2 to 4 choices (one of many past 4 is a DropdownSelect)
 *   ChoiceCards    picture or icon cards that turn green with a "done" word after acting
 *   SwatchPicker   colour or look cards, one selected
 *   MoreOptions    the fold for rarely used options
 *   ToggleRow      a label, an optional line under it, and a drawn switch; the whole row taps
 *   CopyField      a link with its Copy button joined to it
 *   SearchField / PickerList   a search box and rows with a thumbnail (a "create" row last)
 *   FiltersButton  one button that opens one Filters sheet, with what is set written on it
 *   Checklist      status as a short list of ✓ and ! lines instead of stacked coloured boxes
 *   UndoToast      act first, then offer Undo (the kit Toast with an Undo action)
 *
 * Replaces, as surfaces move over: ui.ts Seg, inspector Seg, Arrange's own segmented, pill chips
 * used as one-choice selectors, and the hand-drawn checkboxes.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';

/**
 * A group of rows under a short upper-case heading (round 6, R4). Rows inside sit 16 apart; the
 * shell body's 24 then falls only between sections.
 */
export function Section({ title, children, testID }: { title: string; children: ReactNode; testID?: string }) {
  return (
    <View style={s.section} testID={testID}>
      <Text style={[s.label, s.sectionTitle]} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** A 44 pt (i). `on` draws it filled while the help it opens is showing. */
export function InfoButton({ onPress, on, label = 'More about this', testID }: { onPress: () => void; on?: boolean; label?: string; testID?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: !!on }} testID={testID} style={({ pressed }) => [s.infoBtn, pressed && s.dim]}>
      <View style={[s.infoRing, on && s.infoRingOn]}>
        <Text style={[s.infoGlyph, on && s.infoGlyphOn]}>i</Text>
      </View>
    </Pressable>
  );
}

/**
 * `action`: a small control on the label's own line (round 3: "Back to automatic" beside its label).
 * `info`: help behind a 44 pt (i) on the label line; tapping it shows or hides the text under the
 * label (round 6: replaces help in a MoreOptions fold or a hint blurb).
 */
export function Field({ label, hint, action, info, children, testID }: { label: string; hint?: string; action?: ReactNode; info?: ReactNode; children: ReactNode; testID?: string }) {
  const [showInfo, setShowInfo] = useState(false);
  return (
    <View style={s.field} testID={testID}>
      {action || info ? (
        <View style={s.labelRow}>
          <Text style={[s.label, info ? null : s.flex1]}>{label}</Text>
          {info ? <InfoButton onPress={() => setShowInfo((v) => !v)} on={showInfo} label={`About ${label}`} testID={testID ? `${testID}-info` : undefined} /> : null}
          {info ? <View style={s.flex1} /> : null}
          {action}
        </View>
      ) : (
        <Text style={s.label}>{label}</Text>
      )}
      {info && showInfo ? typeof info === 'string' ? <Text style={s.hint}>{info}</Text> : info : null}
      {children}
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
}

/** 2 to 4 choices in one pill track. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  testID,
}: {
  value: T;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  testID?: string;
}) {
  // Four labels at 390 px ("Inside front"): tighter padding, and a label may take two lines.
  const dense = options.length >= 4;
  return (
    <View style={s.segTrack} accessibilityRole="radiogroup" testID={testID}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            disabled={o.disabled}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled: !!o.disabled }}
            testID={testID ? `${testID}-${o.value}` : undefined}
            style={({ pressed }) => [s.segBtn, dense && s.segBtnDense, on && s.segOn, (pressed || o.disabled) && s.dim]}>
            <Text style={[s.segText, dense && s.segTextDense, on && s.segTextOn]} numberOfLines={dense ? 2 : 1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface Choice {
  key: string;
  label: string;
  /** A glyph or a small picture. */
  icon: ReactNode;
  /** Run the action; resolve with the word to show while it is "done" (default "Done"), or false for no done state. */
  onPress: () => void | string | false | Promise<void | string | false>;
  disabled?: boolean;
  testID?: string;
}

/** A row of picture or icon cards. Acting on one turns it green for a moment with a done word. */
export function ChoiceCards({ choices }: { choices: readonly Choice[] }) {
  const [done, setDone] = useState<{ key: string; word: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const press = async (c: Choice) => {
    if (busy) return;
    setBusy(c.key);
    try {
      const r = await c.onPress();
      if (r === false) return;
      setDone({ key: c.key, word: typeof r === 'string' ? r : 'Done' });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setDone(null), 1600);
    } finally {
      setBusy(null);
    }
  };
  return (
    <View style={s.choices}>
      {choices.map((c) => {
        const isDone = done?.key === c.key;
        return (
          <Pressable
            key={c.key}
            disabled={c.disabled}
            onPress={() => void press(c)}
            accessibilityRole="button"
            accessibilityLabel={c.label}
            testID={c.testID}
            style={({ pressed }) => [s.choice, isDone && s.choiceDone, (pressed || c.disabled || busy === c.key) && s.dim]}>
            <View style={[s.choiceIcon, isDone && s.choiceIconDone]}>{isDone ? <Text style={s.choiceTick}>✓</Text> : c.icon}</View>
            <Text style={[s.choiceText, isDone && s.choiceTextDone]} numberOfLines={2}>
              {isDone ? done.word : c.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A glyph for a ChoiceCard icon. */
export function Glyph({ children }: { children: string }) {
  return <Text style={s.glyph}>{children}</Text>;
}

/**
 * Equal columns for a wrapping grid: as many `min`-wide columns as fit, each the same width, so an
 * odd last item keeps its column instead of stretching across the row (round 6, C2). Until the
 * first layout the items keep their flexGrow fallback.
 */
function useColumns(min: number, gap: number) {
  const [w, setW] = useState(0);
  const cols = w > 0 ? Math.max(1, Math.floor((w + gap) / (min + gap))) : 0;
  const itemWidth = cols > 0 ? Math.floor(((w - gap * (cols - 1)) / cols) * 100) / 100 : 0;
  return {
    onLayout: (e: { nativeEvent: { layout: { width: number } } }) => setW(e.nativeEvent.layout.width),
    item: itemWidth > 0 ? { width: itemWidth, flexGrow: 0, flexShrink: 0, flexBasis: 'auto' as const } : null,
  };
}

/** Colour or look cards: a bar of colours and a name; one is selected (soft fill and an accent ✓). */
export function SwatchPicker<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly { value: T; label: string; colours: readonly string[] }[];
  onChange: (v: T) => void;
}) {
  // 140: two columns on a phone, so a full look name ("Gallery Neon") fits and 4 looks fill 2 rows.
  const cols = useColumns(140, Spacing.two);
  return (
    <View style={s.swatches} accessibilityRole="radiogroup" onLayout={cols.onLayout}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={({ pressed }) => [s.swatch, cols.item, on && s.swatchOn, pressed && s.dim]}>
            <View style={s.swatchBar}>
              {o.colours.map((c, i) => (
                <View key={i} style={[s.flex1, { backgroundColor: c }]} />
              ))}
            </View>
            <View style={s.swatchFoot}>
              <Text style={[s.swatchText, s.flex1]} numberOfLines={2}>
                {o.label}
              </Text>
              {on ? <Text style={s.tickAccent}>✓</Text> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The fold for rarely used options. Closed by default; the summary can say what is set inside. */
export function MoreOptions({ title = 'More options', summary, initiallyOpen = false, children, testID }: { title?: string; summary?: string; initiallyOpen?: boolean; children: ReactNode; testID?: string }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <View style={s.more} testID={testID}>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={({ pressed }) => [s.moreHead, pressed && s.dim]}>
        <View style={s.flex1}>
          <Text style={s.moreTitle}>{title}</Text>
          {summary && !open ? (
            <Text style={s.hint} numberOfLines={1}>
              {summary}
            </Text>
          ) : null}
        </View>
        <Text style={[s.chev, open && s.chevOpen]}>›</Text>
      </Pressable>
      {open ? <View style={s.moreIn}>{children}</View> : null}
    </View>
  );
}

/**
 * A setting that is on or off. The whole row is the tap target.
 *
 * Round 6: `onInfo` (open a help sheet) or `info` (help text shown and hidden under the row) draws
 * a 44 pt (i) between the label and the switch; the row then splits into the label and the switch
 * as two taps either side of it, so no button sits inside another. `children` are the options that
 * belong to this switch: indented under the row and drawn only while it is on (R5).
 */
export function ToggleRow({
  label,
  detail,
  value,
  onChange,
  disabled,
  testID,
  onInfo,
  info,
  children,
}: {
  label: string;
  detail?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  testID?: string;
  onInfo?: () => void;
  info?: string;
  children?: ReactNode;
}) {
  const [showInfo, setShowInfo] = useState(false);
  const hasInfo = !!(onInfo || info);
  const flip = () => {
    if (!disabled) onChange(!value);
  };
  const row = hasInfo ? (
    <View style={[s.toggle, s.toggleSplit, disabled && s.dim]}>
      <Pressable
        onPress={flip}
        accessibilityRole="switch"
        accessibilityState={{ checked: value, disabled: !!disabled }}
        accessibilityLabel={label}
        testID={testID}
        style={({ pressed }) => [s.toggleLabelTap, pressed && s.dim]}>
        <Text style={s.rowLabel}>{label}</Text>
        {detail ? <Text style={s.hint}>{detail}</Text> : null}
      </Pressable>
      <InfoButton onPress={onInfo ?? (() => setShowInfo((v) => !v))} on={!onInfo && showInfo} label={`About ${label}`} testID={testID ? `${testID}-info` : undefined} />
      <Pressable onPress={flip} accessible={false} importantForAccessibility="no-hide-descendants" style={({ pressed }) => [s.toggleSwitchTap, pressed && s.dim]}>
        <View style={[s.track, value && s.trackOn]}>
          <View style={[s.knob, value && s.knobOn]} />
        </View>
      </Pressable>
    </View>
  ) : (
    <ToggleRowPlain label={label} detail={detail} value={value} onChange={onChange} disabled={disabled} testID={testID} />
  );
  const infoText = info && !onInfo && showInfo ? <Text style={s.hint}>{info}</Text> : null;
  const nested = children && value ? <View style={s.nested}>{children}</View> : null;
  if (!infoText && !nested) return row;
  return (
    <View style={s.toggleGroup}>
      {row}
      {infoText}
      {nested}
    </View>
  );
}

function ToggleRowPlain({ label, detail, value, onChange, disabled, testID }: { label: string; detail?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable
      onPress={() => !disabled && onChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled: !!disabled }}
      accessibilityLabel={label}
      testID={testID}
      style={({ pressed }) => [s.toggle, (pressed || disabled) && s.dim]}>
      <View style={s.flex1}>
        <Text style={s.rowLabel}>{label}</Text>
        {detail ? <Text style={s.hint}>{detail}</Text> : null}
      </View>
      {/* Drawn, not the kit Switch: a switch inside the row's own press would nest a button in a button on the web. */}
      <View style={[s.track, value && s.trackOn]} importantForAccessibility="no-hide-descendants">
        <View style={[s.knob, value && s.knobOn]} />
      </View>
    </Pressable>
  );
}

/** A link with its Copy button. On a phone app, Share instead of Copy. */
/** `button={false}`: the link alone (selectable), when the footer already carries Copy (round 6, 33). */
export function CopyField({ value, onCopied, stale, button = true, testID }: { value: string; onCopied?: (how: 'copy' | 'native') => void; stale?: boolean; button?: boolean; testID?: string }) {
  const [copied, setCopied] = useState(false);
  const web = Platform.OS === 'web';
  const copy = async () => {
    if (stale) return;
    try {
      if (web && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
        onCopied?.('copy');
      } else {
        await Share.share({ message: value, url: value });
        onCopied?.('native');
      }
    } catch {
      /* cancelled or refused */
    }
  };
  return (
    <View style={s.copy} testID={testID}>
      <Text selectable numberOfLines={1} ellipsizeMode="head" style={[s.copyText, stale && s.dim]}>
        {value.replace(/^https?:\/\//, '')}
      </Text>
      {button ? (
        <Pressable onPress={() => void copy()} disabled={stale} accessibilityRole="button" testID={testID ? `${testID}-btn` : undefined} style={({ pressed }) => [s.copyBtn, copied && s.copyBtnDone, (pressed || stale) && s.dim]}>
          <Text style={[s.copyBtnText, copied && s.copyBtnTextDone]}>{stale ? 'Updating' : copied ? 'Copied ✓' : web ? 'Copy link' : 'Share'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function SearchField({ value, onChangeText, placeholder }: { value: string; onChangeText: (t: string) => void; placeholder: string }) {
  return (
    <View style={s.search}>
      <Text style={s.searchGlyph}>⌕</Text>
      <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={Palette.muted} autoCorrect={false} style={s.searchInput} accessibilityLabel={placeholder} />
    </View>
  );
}

export interface PickerRow {
  key: string;
  title: string;
  detail?: string;
  thumb?: ReactNode;
  /** Leave out for a read-only row (likers): drawn the same, not a button. */
  onPress?: () => void;
  /** The "create" row (last, in the accent colour). */
  create?: boolean;
  /** A destructive row (Delete): red words. */
  danger?: boolean;
  selected?: boolean;
  testID?: string;
}

/**
 * Rows with a thumbnail; tapping a row is the action. A selected row is tinted and carries a
 * trailing accent ✓. `limit`: show that many rows and one "Show all (N)" row last, only when two
 * or more would be hidden (hiding one row behind a row saves nothing). "create" rows always show.
 */
export function PickerList({ rows, limit, testID }: { rows: readonly PickerRow[]; limit?: number; testID?: string }) {
  const [all, setAll] = useState(false);
  const main = rows.filter((r) => !r.create);
  const cut = !all && limit != null && main.length >= limit + 2;
  const shown = cut ? [...main.slice(0, limit), ...rows.filter((r) => r.create)] : rows;
  const lastIdx = shown.length - 1;
  return (
    <View style={s.list} testID={testID}>
      {shown.map((r, i) => {
        const inner = (
          <>
            {r.thumb ?? (r.create ? <View style={s.plus}><Text style={s.plusText}>＋</Text></View> : null)}
            <View style={s.flex1}>
              <Text style={[s.rowLabel, r.create && s.createText, r.danger && s.dangerText]} numberOfLines={1}>
                {r.title}
              </Text>
              {r.detail ? (
                <Text style={s.hint} numberOfLines={1}>
                  {r.detail}
                </Text>
              ) : null}
            </View>
            {r.selected ? <Text style={s.tickAccent}>✓</Text> : null}
          </>
        );
        const last = i === lastIdx && !cut;
        return r.onPress ? (
          <Pressable
            key={r.key}
            onPress={r.onPress}
            accessibilityRole="button"
            accessibilityState={{ selected: !!r.selected }}
            testID={r.testID}
            style={({ pressed }) => [s.row, last && s.rowLast, r.selected && s.rowOn, pressed && s.rowPressed]}>
            {inner}
          </Pressable>
        ) : (
          <View key={r.key} style={[s.row, last && s.rowLast, r.selected && s.rowOn]} testID={r.testID}>
            {inner}
          </View>
        );
      })}
      {cut ? (
        <Pressable onPress={() => setAll(true)} accessibilityRole="button" testID={testID ? `${testID}-all` : undefined} style={({ pressed }) => [s.row, s.rowShort, s.rowLast, pressed && s.rowPressed]}>
          <Text style={[s.rowLabel, s.createText]}>Show all ({main.length})</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** One button for every filter; what is set is written on it. It opens one Filters sheet (a ModalShell). */
export function FiltersButton({ summary, onPress }: { summary: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Filters: ${summary}`} style={({ pressed }) => [s.filters, pressed && s.dim]}>
      <Text style={s.rowLabel}>Filters</Text>
      <Text style={[s.hint, s.flex1, s.right]} numberOfLines={1}>
        {summary} ›
      </Text>
    </Pressable>
  );
}

export type CheckTone = 'ok' | 'warn' | 'info';

/** Status as a short list, instead of stacked coloured boxes. */
export function Checklist({ items }: { items: readonly { tone: CheckTone; text: string; key?: string }[] }) {
  return (
    <View style={s.checks}>
      {items.map((it, i) => (
        <View key={it.key ?? i} style={s.check}>
          <Text style={[s.checkMark, it.tone === 'ok' && s.ok, it.tone === 'warn' && s.warn, it.tone === 'info' && s.info]}>{it.tone === 'ok' ? '✓' : it.tone === 'warn' ? '!' : 'i'}</Text>
          <Text style={[s.rowLabel, s.flex1, s.checkText]}>{it.text}</Text>
        </View>
      ))}
    </View>
  );
}

/** A price or allowance line: the words on the left, the amount on the right. */
export function PriceLine({ text, amount }: { text: string; amount: string }) {
  return (
    <View style={s.price}>
      <Text style={[s.hint, s.flex1]}>{text}</Text>
      <Text style={s.priceAmount}>{amount}</Text>
    </View>
  );
}

/**
 * Act first, then offer Undo. Its own bar rather than the kit Toast, whose action is 36 pt: Undo is
 * the one thing in it a person must hit in time, so it gets the full 44.
 */
export function UndoToast({ message, onUndo, onClose, duration = 6000, testID }: { message: string; onUndo: () => void; onClose: () => void; duration?: number; testID?: string }) {
  useEffect(() => {
    if (!duration) return;
    const t = setTimeout(onClose, duration);
    return () => clearTimeout(t);
  }, [duration, onClose]);
  return (
    <View style={s.toast} accessibilityRole="alert" testID={testID ?? 'undo-toast'}>
      <Text style={s.toastText} numberOfLines={3}>
        {message}
      </Text>
      <Pressable
        onPress={() => {
          onUndo();
          onClose();
        }}
        accessibilityRole="button"
        testID="undo-toast-undo"
        style={({ pressed }) => [s.toastUndo, pressed && s.dim]}>
        <Text style={s.toastUndoText}>Undo</Text>
      </Pressable>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss" style={({ pressed }) => [s.toastX, pressed && s.dim]}>
        <Text style={s.toastXText}>×</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  flex1: { flex: 1, minWidth: 0 },
  right: { textAlign: 'right' },
  dim: { opacity: 0.55 },
  field: { gap: Spacing.two },
  section: { gap: Spacing.three },
  sectionTitle: { marginBottom: -Spacing.two },
  infoBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.control },
  infoRing: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: Palette.muted, alignItems: 'center', justifyContent: 'center' },
  infoRingOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  infoGlyph: { fontSize: FontSize.label, lineHeight: 16, fontWeight: Weight.bold, color: Palette.muted, fontStyle: 'italic' },
  infoGlyphOn: { color: Palette.accentText },
  tickAccent: { fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.accent },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 44 },
  label: { fontSize: FontSize.label, fontWeight: Weight.semibold, color: Palette.muted, letterSpacing: 0.5, textTransform: 'uppercase' },
  hint: { fontSize: FontSize.label, lineHeight: 18, color: Palette.muted },
  segTrack: { flexDirection: 'row', backgroundColor: Palette.panel, borderRadius: Radius.pill, padding: 3, gap: 2 },
  segBtn: { flex: 1, minHeight: 44, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.two },
  segOn: { backgroundColor: Palette.surface, shadowColor: '#000000', shadowOpacity: 0.12, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segBtnDense: { paddingHorizontal: Spacing.one },
  segText: { fontSize: FontSize.body, fontWeight: Weight.medium, color: Palette.muted },
  segTextDense: { textAlign: 'center', lineHeight: 17 },
  segTextOn: { color: Palette.ink, fontWeight: Weight.semibold },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  choice: {
    flexGrow: 1,
    flexBasis: 80,
    minHeight: 84,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.controlBorder,
    backgroundColor: Palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: Spacing.two,
  },
  choiceDone: { borderColor: Palette.success, backgroundColor: Palette.panelAlt },
  choiceIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: Palette.accentSoft, alignItems: 'center', justifyContent: 'center' },
  choiceIconDone: { backgroundColor: Palette.success },
  choiceTick: { color: Palette.white, fontSize: 18, fontWeight: Weight.bold },
  choiceText: { fontSize: FontSize.label, fontWeight: Weight.medium, color: Palette.ink2, textAlign: 'center' },
  choiceTextDone: { color: Palette.success, fontWeight: Weight.semibold },
  glyph: { fontSize: 18, color: Palette.link },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  swatch: { flexGrow: 1, flexBasis: 100, minHeight: 44, borderWidth: 1.5, borderColor: Palette.controlBorder, borderRadius: Radius.lg, padding: Spacing.two, gap: 6, backgroundColor: Palette.surface },
  swatchOn: { borderColor: Palette.accent, backgroundColor: Palette.selectionSoft },
  swatchFoot: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  swatchBar: { flexDirection: 'row', height: 28, borderRadius: 6, overflow: 'hidden' },
  swatchText: { fontSize: FontSize.label, color: Palette.ink2, fontWeight: Weight.medium },
  more: { borderWidth: 1, borderColor: Palette.hairline, borderRadius: Radius.lg },
  moreHead: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.three, gap: Spacing.two },
  moreTitle: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink },
  chev: { fontSize: 20, color: Palette.muted, transform: [{ rotate: '90deg' }] },
  chevOpen: { transform: [{ rotate: '-90deg' }] },
  moreIn: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.three, gap: Spacing.three },
  toggle: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  toggleSplit: { gap: 0 },
  toggleLabelTap: { flex: 1, minWidth: 0, minHeight: 48, justifyContent: 'center' },
  toggleSwitchTap: { minHeight: 48, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center', paddingLeft: Spacing.two },
  toggleGroup: { gap: Spacing.two },
  nested: { paddingLeft: Spacing.three, gap: Spacing.three },
  track: { width: 44, height: 26, borderRadius: 13, backgroundColor: Palette.hairlineStrong, justifyContent: 'center' },
  trackOn: { backgroundColor: Palette.accent },
  knob: { width: 20, height: 20, borderRadius: 10, marginLeft: 3, backgroundColor: Palette.white, shadowColor: '#000000', shadowOpacity: 0.2, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  knobOn: { marginLeft: 21 },
  rowLabel: { fontSize: FontSize.body, lineHeight: 20, color: Palette.ink },
  copy: { flexDirection: 'row', minHeight: 44, borderWidth: 1, borderColor: Palette.controlBorder, borderRadius: Radius.control, overflow: 'hidden' },
  copyText: { flex: 1, minWidth: 0, alignSelf: 'center', paddingHorizontal: Spacing.three, fontSize: FontSize.body, color: Palette.ink2 },
  copyBtn: { paddingHorizontal: Spacing.three, justifyContent: 'center', backgroundColor: Palette.panel, borderLeftWidth: 1, borderLeftColor: Palette.controlBorder },
  copyBtnDone: { backgroundColor: Palette.panelAlt },
  copyBtnText: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink },
  copyBtnTextDone: { color: Palette.success },
  search: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 44, borderWidth: 1, borderColor: Palette.controlBorder, borderRadius: Radius.control, paddingHorizontal: Spacing.three },
  searchGlyph: { fontSize: 16, color: Palette.muted },
  searchInput: { flex: 1, minHeight: 42, fontSize: FontSize.md, color: Palette.ink },
  list: { borderWidth: 1, borderColor: Palette.hairline, borderRadius: Radius.lg, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 56, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderBottomWidth: 1, borderBottomColor: Palette.hairline, backgroundColor: Palette.surface },
  rowLast: { borderBottomWidth: 0 },
  rowShort: { minHeight: 48 },
  rowOn: { backgroundColor: Palette.selectionSoft },
  rowPressed: { backgroundColor: Palette.panelAlt },
  plus: { width: 30, height: 42, borderRadius: 5, borderWidth: 1.5, borderStyle: 'dashed', borderColor: Palette.hairlineStrong, alignItems: 'center', justifyContent: 'center' },
  plusText: { fontSize: 18, color: Palette.accent },
  createText: { color: Palette.link, fontWeight: Weight.semibold },
  dangerText: { color: Palette.danger, fontWeight: Weight.semibold },
  rowGlyph: { width: 30, textAlign: 'center', fontSize: 18, color: Palette.ink2 },
  filters: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 44, borderWidth: 1, borderColor: Palette.controlBorder, borderRadius: Radius.control, paddingHorizontal: Spacing.three },
  checks: { gap: Spacing.two },
  check: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' },
  checkMark: { width: 16, textAlign: 'center', fontSize: FontSize.body, lineHeight: 20, fontWeight: Weight.bold },
  checkText: { lineHeight: 20 },
  ok: { color: Palette.success },
  warn: { color: Palette.danger },
  info: { color: Palette.accent },
  price: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.two },
  toast: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 56, paddingLeft: Spacing.four, paddingRight: Spacing.one, borderRadius: Radius.lg, backgroundColor: Palette.chromeDeep, shadowColor: '#000000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  toastText: { flex: 1, fontSize: FontSize.body, lineHeight: 20, color: Palette.white, paddingVertical: Spacing.two },
  toastUndo: { minHeight: 44, minWidth: 64, paddingHorizontal: Spacing.three, borderRadius: Radius.pill, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center' },
  toastUndoText: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.white },
  toastX: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  toastXText: { fontSize: 22, color: Palette.onDarkMuted },
  priceAmount: { fontSize: FontSize.control, fontWeight: Weight.semibold, color: Palette.ink },
});

/** A 44 pt outlined button for an action inside the body (the footer keeps the one primary). */
export function InlineButton({ label, onPress, busy, disabled, testID }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean; testID?: string }) {
  const off = busy || disabled;
  return (
    <Pressable onPress={off ? undefined : onPress} accessibilityRole="button" accessibilityState={{ disabled: !!off, busy: !!busy }} testID={testID} style={({ pressed }) => [p.inline, (pressed || off) && p.dim]}>
      {busy ? <ActivityIndicator size="small" color={Palette.accent} /> : null}
      <Text style={p.inlineText}>{label}</Text>
    </Pressable>
  );
}

/**
 * Numbered pages that are each on or off (pages shown, pages in the preview). 44 pt each; off is
 * grey and struck through, a held page (image review) is flagged and cannot be switched.
 */
export function PageToggles({ pages, onToggle, testID }: { pages: readonly { id: string; no: number; on: boolean; held?: boolean }[]; onToggle: (id: string, next: boolean) => void; testID?: string }) {
  return (
    <View style={p.pages} testID={testID}>
      {pages.map((pg) => (
        <Pressable
          key={pg.id}
          disabled={pg.held}
          onPress={() => onToggle(pg.id, !pg.on)}
          accessibilityRole="switch"
          accessibilityState={{ checked: pg.on, disabled: !!pg.held }}
          accessibilityLabel={`Page ${pg.no}${pg.held ? ', held for image review' : pg.on ? ', on' : ', off'}`}
          style={({ pressed }) => [p.page, pg.on && !pg.held ? p.pageOn : p.pageOff, pressed && p.dim]}>
          <Text style={[p.pageText, pg.on && !pg.held ? p.pageTextOn : p.pageTextOff]}>{pg.held ? `⚑${pg.no}` : String(pg.no)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const p = StyleSheet.create({
  dim: { opacity: 0.55 },
  inline: { alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: Spacing.four, borderRadius: Radius.pill, borderWidth: 1, borderColor: Palette.controlBorder, backgroundColor: Palette.surface, flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  inlineText: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.link },
  pages: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  page: { width: 44, height: 44, borderRadius: Radius.control, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  pageOn: { borderColor: Palette.accent, backgroundColor: Palette.accent },
  pageOff: { borderColor: Palette.hairlineStrong, backgroundColor: Palette.panel },
  pageText: { fontSize: FontSize.body, fontWeight: Weight.semibold },
  pageTextOn: { color: Palette.accentText },
  pageTextOff: { color: Palette.muted2, textDecorationLine: 'line-through' },
});

/** Pick one number (a page). 44 pt each; `current` is greyed and not a choice. */
export function NumberGrid({ count, value, current, onChange, disabled, testID }: { count: number; value: number | null; current?: number; onChange: (n: number) => void; disabled?: boolean; testID?: string }) {
  return (
    <View style={[g.grid, disabled && g.dim]} accessibilityRole="radiogroup" testID={testID}>
      {Array.from({ length: count }, (_, i) => {
        const me = i === current;
        const on = i === value;
        return (
          <Pressable
            key={i}
            disabled={me || disabled}
            onPress={() => onChange(i)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled: me || !!disabled }}
            accessibilityLabel={`Page ${i + 1}${me ? ', this page' : ''}`}
            testID={testID ? `${testID}-${i + 1}` : undefined}
            style={({ pressed }) => [g.cell, on && g.on, me && g.me, pressed && g.dim]}>
            <Text style={[g.text, on && g.textOn, me && g.textMe]}>{i + 1}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const g = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  dim: { opacity: 0.45 },
  cell: { width: 44, height: 44, borderRadius: Radius.control, borderWidth: 1, borderColor: Palette.controlBorder, backgroundColor: Palette.surface, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  me: { backgroundColor: Palette.panel, borderColor: Palette.panel },
  text: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink2 },
  textOn: { color: Palette.accentText },
  textMe: { color: Palette.muted2 },
});

/**
 * Cards with a title and a line, one selected (a fill method). Selecting does not act: the footer does.
 * Round 6: equal columns (an odd last card keeps its column); selected = soft fill and an accent ✓.
 * When no option has a detail, the cards are one column of 48 pt rows (Report's reasons).
 */
export function OptionCards<T extends string>({
  value,
  options,
  onChange,
  testID,
}: {
  value: T | null;
  options: readonly { value: T; title: string; detail?: string; badge?: string }[];
  onChange: (v: T) => void;
  testID?: string;
}) {
  const titleOnly = options.every((opt) => !opt.detail);
  const cols = useColumns(150, Spacing.two);
  return (
    <View style={titleOnly ? o.stack : o.grid} accessibilityRole="radiogroup" testID={testID} onLayout={titleOnly ? undefined : cols.onLayout}>
      {options.map((opt) => {
        const on = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            onPress={() => onChange(opt.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            testID={testID ? `${testID}-${opt.value}` : undefined}
            style={({ pressed }) => [o.card, titleOnly ? o.cardRow : cols.item, on && o.on, pressed && o.dim]}>
            <View style={o.head}>
              <Text style={o.title} numberOfLines={2}>
                {opt.title}
              </Text>
              {opt.badge ? (
                <View style={o.badge}>
                  <Text style={o.badgeText}>{opt.badge}</Text>
                </View>
              ) : null}
              {on ? <Text style={o.tick}>✓</Text> : null}
            </View>
            {opt.detail ? (
              <Text style={o.detail} numberOfLines={3}>
                {opt.detail}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** A ChipToggles option: a bare word (its own value), or a value (or id) with a label. */
export type ChipOption = string | { value?: string; id?: string; label: string };

function chipKey(opt: ChipOption): string {
  return typeof opt === 'string' ? opt : (opt.value ?? opt.id ?? opt.label);
}

/**
 * Several words that are each on or off (energy types, card-label fields, facets). 44 pt each,
 * left-aligned; an "on" chip is accent-filled with a leading ✓. `value` holds the options' values.
 */
export function ChipToggles({ options, value, onChange, testID }: { options: readonly ChipOption[]; value: readonly string[]; onChange: (next: string[]) => void; testID?: string }) {
  return (
    <View style={o.chips} testID={testID}>
      {options.map((opt) => {
        const k = chipKey(opt);
        const label = typeof opt === 'string' ? opt : opt.label;
        const on = value.includes(k);
        return (
          <Pressable
            key={k}
            onPress={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            accessibilityLabel={label}
            testID={testID ? `${testID}-${k}` : undefined}
            style={({ pressed }) => [o.chip, on && o.chipOn, pressed && o.dim]}>
            <Text style={[o.chipText, on && o.chipTextOn]}>{on ? `✓ ${label}` : label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const o = StyleSheet.create({
  dim: { opacity: 0.55 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  stack: { gap: Spacing.two },
  // In a column the card's flexBasis 150 / flexGrow 1 would size the HEIGHT: reset both for rows.
  cardRow: { flexGrow: 0, flexBasis: 'auto', minHeight: 48, justifyContent: 'center', paddingVertical: Spacing.two },
  tick: { fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.accent },
  card: { flexGrow: 1, flexBasis: 150, minHeight: 64, borderWidth: 1.5, borderColor: Palette.controlBorder, borderRadius: Radius.lg, padding: Spacing.three, gap: 4, backgroundColor: Palette.surface },
  on: { borderColor: Palette.accent, backgroundColor: Palette.selectionSoft },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  title: { flex: 1, fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink },
  detail: { fontSize: FontSize.label, lineHeight: 18, color: Palette.muted },
  badge: { paddingHorizontal: Spacing.two, paddingVertical: 1, borderRadius: Radius.pill, borderWidth: 1, borderColor: Palette.hairlineStrong, backgroundColor: Palette.panel },
  badgeText: { fontSize: FontSize.label, fontWeight: Weight.bold, color: Palette.ink2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start', gap: Spacing.two },
  chip: { minHeight: 44, paddingHorizontal: Spacing.three, borderRadius: Radius.pill, borderWidth: 1, borderColor: Palette.controlBorder, backgroundColor: Palette.surface, justifyContent: 'center' },
  chipOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  chipText: { fontSize: FontSize.body, color: Palette.ink2, fontWeight: Weight.medium },
  chipTextOn: { color: Palette.accentText, fontWeight: Weight.semibold },
});

/** A row glyph for PickerList (an action menu's rows). */
export function RowGlyph({ children, danger }: { children: string; danger?: boolean }) {
  return <Text style={[s.rowGlyph, danger && s.dangerText]}>{children}</Text>;
}
