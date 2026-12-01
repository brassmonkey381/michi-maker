/**
 * The owner labs' building blocks (MIC-080): the admin gate, a 44 pt button, a panel, a 13 pt
 * monospace line and a fold. Theme tokens only.
 */
import { useRouter, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import NotFound from '@/app/+not-found';
import { PageShell } from '@/components/layout/PageShell';
import { ThemedText } from '@/components/themed-text';
import { FontSize, MaxContentWidthWide, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { useIsAdmin } from '@/lib/useIsAdmin';

export type LabKey = 'search' | 'colour' | 'card' | 'modals';
const LABS: readonly { value: LabKey; label: string }[] = [
  { value: 'search', label: 'Search' },
  { value: 'colour', label: 'Colour' },
  { value: 'card', label: 'Card' },
  { value: 'modals', label: 'Modals' },
];

/**
 * Admins see the page; everyone else gets the ordinary not-found page, and nothing is fetched.
 * `scroll` false: the page scrolls itself (the card lab's browser) and gets the height left.
 */
export function LabGate({ title, lab, scroll = true, children }: { title: string; lab: LabKey; scroll?: boolean; children: () => ReactNode }) {
  const router = useRouter();
  const ok = useIsAdmin();
  if (ok === null) {
    return (
      <PageShell title={title} maxWidth={MaxContentWidthWide}>
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      </PageShell>
    );
  }
  if (!ok) return <NotFound />;
  return (
    <PageShell title={title} maxWidth={MaxContentWidthWide} footer={false} scroll={scroll} keyboardShouldPersistTaps="handled">
      <View style={styles.headRow}>
        <Head1 text={title} />
        <Segmented value={lab} options={LABS} onChange={(v) => v !== lab && router.replace(`/lab/${v}` as Href)} testID="lab-nav" />
      </View>
      {children()}
    </PageShell>
  );
}

function Head1({ text }: { text: string }) {
  return (
    <ThemedText type="title" style={styles.h1}>
      {text}
    </ThemedText>
  );
}

export function LabButton({
  label,
  onPress,
  busy,
  disabled,
  tone = 'plain',
  testID,
  a11yLabel,
}: {
  label: string;
  /** What a screen reader says, when the visible label is short. */
  a11yLabel?: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  tone?: 'plain' | 'primary' | 'good' | 'bad';
  testID?: string;
}) {
  const off = disabled || busy;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel ?? label}
      testID={testID}
      style={({ pressed }) => [
        styles.btn,
        tone === 'primary' && styles.btnPrimary,
        tone === 'good' && styles.btnGood,
        tone === 'bad' && styles.btnBad,
        (pressed || off) && styles.dim,
      ]}>
      {busy ? <ActivityIndicator size="small" color={tone === 'plain' ? undefined : Palette.white} /> : null}
      <Text style={[styles.btnText, tone !== 'plain' && styles.btnTextOn]}>{label}</Text>
    </Pressable>
  );
}

export function LabInput(props: TextInputProps) {
  return (
    <TextInput
      placeholderTextColor={Palette.muted}
      autoCorrect={false}
      autoCapitalize="none"
      {...props}
      style={[styles.input, props.multiline && styles.inputMulti, props.style]}
    />
  );
}

export function Panel({ title, sub, children, testID }: { title: string; sub?: string; children?: ReactNode; testID?: string }) {
  return (
    <View style={styles.panel} testID={testID}>
      <ThemedText type="smallBold">{title}</ThemedText>
      {sub ? <Text style={styles.sub}>{sub}</Text> : null}
      {children}
    </View>
  );
}

/** A 13 pt line of monospace, selectable on the web. */
export function Mono({ children, tone }: { children: ReactNode; tone?: 'muted' | 'danger' | 'ok' }) {
  return (
    <Text selectable style={[styles.mono, tone === 'muted' && styles.muted, tone === 'danger' && styles.danger, tone === 'ok' && styles.ok]}>
      {children}
    </Text>
  );
}

export function Line({ children, bold, tone }: { children: ReactNode; bold?: boolean; tone?: 'muted' | 'danger' }) {
  return <Text selectable style={[styles.line, bold && styles.bold, tone === 'muted' && styles.muted, tone === 'danger' && styles.danger]}>{children}</Text>;
}

/** A fold: a 44 pt header that opens and closes its body. */
export function Fold({ title, children, initiallyOpen = false }: { title: string; children: () => ReactNode; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <View style={styles.fold}>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" style={({ pressed }) => [styles.foldHead, pressed && styles.dim]}>
        <Text style={[styles.line, styles.bold]}>{`${open ? 'Hide' : 'Show'} ${title}`}</Text>
      </Pressable>
      {open ? children() : null}
    </View>
  );
}


/** 2 to 4 choices in one row, 44 pt each (redesign rule: one-of-few is a segmented control). */
export function Segmented<T extends string>({ value, options, onChange, testID }: { value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; testID?: string }) {
  return (
    <View style={styles.seg} accessibilityRole="radiogroup" testID={testID}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={({ pressed }) => [styles.segItem, on && styles.segOn, pressed && styles.dim]}>
            <Text style={[styles.segText, on && styles.segTextOn]} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export type ChipTone = 'plain' | 'accent' | 'good' | 'warn' | 'bad' | 'muted';

/** A small label (not a button): 13 pt, one line. */
export function Chip({ text, tone = 'plain', dot }: { text: string; tone?: ChipTone; dot?: string }) {
  return (
    <View style={[styles.chip, chipTone[tone]]}>
      {dot ? <View style={[styles.chipDot, { backgroundColor: dot }]} /> : null}
      <Text style={[styles.chipText, tone !== 'plain' && tone !== 'muted' && styles.chipTextOn, tone === 'muted' && styles.muted]} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

/** A horizontal bar: the fill is value / max, the tick marks the bar to reach. */
export function Meter({ value, mark, max, colour, width }: { value: number; mark: number; max: number; colour: string; width: number }) {
  const at = (x: number) => Math.max(0, Math.min(1, x / max)) * width;
  return (
    <View style={[styles.meter, { width }]}>
      <View style={[styles.meterFill, { width: at(value), backgroundColor: colour }]} />
      <View style={[styles.meterTick, { left: Math.min(width - 2, at(mark)) }]} />
    </View>
  );
}

const chipTone = StyleSheet.create({
  plain: {},
  muted: {},
  accent: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  good: { backgroundColor: Palette.success, borderColor: Palette.success },
  warn: { backgroundColor: Palette.warning, borderColor: Palette.warning },
  bad: { backgroundColor: Palette.danger, borderColor: Palette.danger },
});

export const labStyles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, alignItems: 'center' },
  grow: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
});

const mono = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' });

const styles = StyleSheet.create({
  seg: { flexDirection: 'row', borderWidth: 1, borderColor: Palette.controlBorder, borderRadius: Radius.control, overflow: 'hidden', alignSelf: 'flex-start', maxWidth: '100%' },
  segItem: { minHeight: 44, minWidth: 44, paddingHorizontal: Spacing.three, alignItems: 'center', justifyContent: 'center', flexShrink: 1, backgroundColor: Palette.surface },
  segOn: { backgroundColor: Palette.accent },
  segText: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink },
  segTextOn: { color: Palette.white },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: Spacing.two, paddingVertical: 2, borderWidth: 1, borderColor: Palette.hairline, maxWidth: '100%' },
  chipDot: { width: 10, height: 10, borderRadius: 5 },
  chipText: { fontSize: FontSize.label, lineHeight: 18, color: Palette.ink, flexShrink: 1 },
  chipTextOn: { color: Palette.white, fontWeight: Weight.semibold },
  meter: { height: 10, borderRadius: 5, backgroundColor: Palette.hairline, overflow: 'visible' },
  meterFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 5 },
  meterTick: { position: 'absolute', top: -3, bottom: -3, width: 2, backgroundColor: Palette.ink },
  headRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two, marginBottom: Spacing.three },
  center: { paddingVertical: Spacing.five, alignItems: 'center' },
  h1: { fontSize: FontSize.title, lineHeight: 30 },
  btn: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.control,
    borderWidth: 1,
    borderColor: Palette.hairlineStrong,
    backgroundColor: Palette.panel,
    flexDirection: 'row',
    gap: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimary: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  btnGood: { backgroundColor: Palette.success, borderColor: Palette.success },
  btnBad: { backgroundColor: Palette.danger, borderColor: Palette.danger },
  btnText: { fontSize: FontSize.body, fontWeight: Weight.semibold, color: Palette.ink },
  btnTextOn: { color: Palette.white },
  dim: { opacity: 0.6 },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: Palette.controlBorder,
    borderRadius: Radius.control,
    paddingHorizontal: Spacing.three,
    fontSize: FontSize.md,
    color: Palette.ink,
    backgroundColor: Palette.surface,
  },
  inputMulti: { minHeight: 160, paddingVertical: Spacing.two, fontSize: FontSize.label, fontFamily: mono, textAlignVertical: 'top' },
  panel: {
    borderWidth: 1,
    borderColor: Palette.hairline,
    borderRadius: Radius.control,
    backgroundColor: Palette.panel,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  sub: { fontSize: FontSize.label, color: Palette.muted },
  mono: { fontFamily: mono, fontSize: FontSize.label, lineHeight: 19, color: Palette.ink2 },
  line: { fontSize: FontSize.body, lineHeight: 20, color: Palette.ink },
  bold: { fontWeight: Weight.semibold },
  muted: { color: Palette.muted },
  danger: { color: Palette.danger },
  ok: { color: Palette.success },
  fold: { gap: Spacing.two },
  foldHead: { minHeight: 44, justifyContent: 'center' },
});
