/**
 * THE ONE MODAL (MIC-086, owner 2026-11-30: "for consistency, we would want one type of modal
 * applied across the whole site"). Every action modal is the same four parts in the same places:
 *
 *   header  title, a one-line subtitle that says what happens, and a 44 pt ×
 *   body    scrolls; preview first, options after, rare ones under <MoreOptions>
 *   footer  pinned: a secondary on the left, ONE filled primary on the right that names the result
 *
 * Desktop: a centred card, 440 wide. Under 700 (Breakpoints.phone): the same content as a bottom
 * sheet with a grab handle. Same scrim, radius and shadow everywhere. Escape (onRequestClose) and a
 * tap on the scrim close it; on the web react-native-web's Modal traps focus while it is open.
 *
 * DialogCard (ui/DialogCard) is the older scaffold this grows out of: the same scrim and sheet, no
 * subtitle, no footer. Surfaces move over one at a time (the audit's catalogue lists them).
 */
import { Children, createContext, useContext, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Breakpoints, FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { keyboardBoxStyle, useKeyboardBox } from '@/hooks/use-keyboard-box';

export interface ModalAction {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Shows a spinner and takes no second press. */
  busy?: boolean;
  /** A destructive primary (delete a binder). */
  tone?: 'danger';
  testID?: string;
}

export const MODAL_WIDTH = 440;

const InShell = createContext(false);

/** True inside a ModalShell's header, top slot and body: parts shared with the docked inspector
 *  (inspector Seg) take their modal size only here. */
export function useInModalShell(): boolean {
  return useContext(InShell);
}

export function ModalShell({
  visible = true,
  title,
  subtitle,
  onClose,
  children,
  primary,
  secondary,
  footer,
  top,
  width = MODAL_WIDTH,
  testID,
}: {
  visible?: boolean;
  title: string;
  /** One line under the title: what this does, or the state it is in. */
  subtitle?: string;
  onClose: () => void;
  /** The scrolling body. Null or empty (a confirm with only a title): no body and no blank band. */
  children?: ReactNode;
  /** The one filled button, on the right. Name the result ("Download 3 sheets"), not "OK". */
  primary?: ModalAction;
  /** On the left: Done, Cancel, a free preview. */
  secondary?: ModalAction;
  /** Replaces the two-button footer when a surface needs something else there. */
  footer?: ReactNode;
  /** Between the header and the body, not scrolling: a search field over a list. */
  top?: ReactNode;
  width?: number;
  testID?: string;
}) {
  const { width: screenW } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const asSheet = screenW < Breakpoints.phone;
  // MIC-134: on a phone the sheet sits in the band the keyboard leaves visible, not under it.
  const kb = useKeyboardBox(visible !== false && asSheet);
  const hasFooter = !!(footer || primary || secondary);
  const hasBody = Children.toArray(children).length > 0;

  return (
    <InShell.Provider value>
    <Modal visible={visible} transparent animationType={asSheet ? 'slide' : 'fade'} onRequestClose={onClose}>
      <Pressable style={[styles.scrim, asSheet ? styles.scrimSheet : styles.scrimCentre, keyboardBoxStyle(kb)]} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          accessibilityRole={'dialog' as never}
          accessibilityLabel={title}
          testID={testID}
          style={[styles.card, asSheet ? styles.sheet : [styles.centred, { maxWidth: width }]]}>
          {asSheet ? <View style={styles.handle} /> : null}
          <View style={[styles.header, !hasBody && !top && styles.headerBare]}>
            <View style={styles.titles}>
              <Text style={styles.title} numberOfLines={2}>
                {title}
              </Text>
              {subtitle ? (
                <Text style={styles.subtitle} numberOfLines={2}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" testID="modal-close" style={({ pressed }) => [styles.x, pressed && styles.pressed]}>
              <Text style={styles.xGlyph}>×</Text>
            </Pressable>
          </View>
          {top ? <View style={[styles.top, !hasBody && styles.topAlone]}>{top}</View> : null}
          {hasBody ? (
            <ScrollView style={styles.body} contentContainerStyle={[styles.bodyIn, !!top && styles.bodyUnderTop]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator>
              {children}
            </ScrollView>
          ) : null}
          {hasFooter ? (
            footer ? (
              <View style={[styles.footer, asSheet && { paddingBottom: Spacing.three + insets.bottom }]} testID="modal-footer">
                {footer}
              </View>
            ) : (
              <ButtonFooter primary={primary} secondary={secondary} bottom={asSheet ? insets.bottom : 0} />
            )
          ) : asSheet ? (
            <View style={{ height: insets.bottom }} />
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
    </InShell.Provider>
  );
}

/**
 * Secondary on the left, primary filling the rest. When the two labels do not fit on one row
 * (a long offer on a phone), they stack full width with the primary on top. The fit is measured
 * from an invisible copy of the row at its natural width, so a label is never cut to "Add to th…".
 */
function ButtonFooter({ primary, secondary, bottom }: { primary?: ModalAction; secondary?: ModalAction; bottom: number }) {
  const [avail, setAvail] = useState(0);
  const [natural, setNatural] = useState(0);
  const both = !!(primary && secondary);
  const stacked = both && avail > 0 && natural > avail + 0.5;
  return (
    <View
      style={[styles.footer, (stacked || !both) && styles.footerStacked, bottom > 0 && { paddingBottom: Spacing.three + bottom }]}
      testID="modal-footer"
      onLayout={(e) => setAvail(e.nativeEvent.layout.width - 2 * Spacing.four)}>
      {both ? (
        <View style={styles.measure} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <View style={styles.measureRow} onLayout={(e) => setNatural(e.nativeEvent.layout.width)}>
            <FooterButton action={secondary!} measure />
            <FooterButton action={primary!} primary measure />
          </View>
        </View>
      ) : null}
      {stacked || !both ? (
        // Stacked, or a lone button: full width (a single small secondary on the left looks unfinished).
        <>
          {primary ? <FooterButton action={primary} primary stacked /> : null}
          {secondary ? <FooterButton action={secondary} stacked /> : null}
        </>
      ) : (
        <>
          {secondary ? <FooterButton action={secondary} /> : null}
          {primary ? <FooterButton action={primary} primary /> : null}
        </>
      )}
    </View>
  );
}

function FooterButton({ action, primary, stacked, measure }: { action: ModalAction; primary?: boolean; stacked?: boolean; measure?: boolean }) {
  if (measure) {
    return (
      <View style={[styles.btn, styles.noShrink, primary ? styles.btnFill : styles.btnSecondary]}>
        {action.busy ? <View style={styles.spinnerSpace} /> : null}
        <Text style={styles.btnText}>{action.label}</Text>
      </View>
    );
  }
  const off = action.disabled || action.busy;
  return (
    <Pressable
      onPress={off ? undefined : action.onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!action.busy }}
      testID={action.testID}
      style={({ pressed }) => [
        styles.btn,
        primary ? [styles.btnFill, !stacked && styles.btnGrow] : [styles.btnSecondary, !stacked && styles.btnShrink],
        primary && action.tone === 'danger' && styles.btnDanger,
        (pressed || off) && styles.pressed,
      ]}>
      {action.busy ? <ActivityIndicator size="small" color={primary ? Palette.accentText : Palette.accent} /> : null}
      <Text style={[styles.btnText, primary && styles.btnTextPrimary]} numberOfLines={1}>
        {action.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: Palette.scrim45 },
  scrimCentre: { alignItems: 'center', justifyContent: 'center', padding: Spacing.four },
  scrimSheet: { justifyContent: 'flex-end' },
  card: {
    backgroundColor: Palette.surface,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
  centred: { width: '100%', maxHeight: '100%', borderRadius: Radius.sheet },
  sheet: { width: '100%', maxHeight: '92%', borderTopLeftRadius: Radius.sheet, borderTopRightRadius: Radius.sheet },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: Palette.scrim30, marginTop: Spacing.two },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    paddingLeft: Spacing.four,
    paddingRight: Spacing.two,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
    borderBottomWidth: 1,
    borderBottomColor: Palette.hairline,
  },
  titles: { flex: 1, minWidth: 0, gap: 2, paddingTop: Spacing.one },
  title: { fontSize: FontSize.lg, lineHeight: 24, fontWeight: Weight.bold, color: Palette.ink },
  subtitle: { fontSize: FontSize.body, lineHeight: 20, color: Palette.muted },
  x: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.control },
  xGlyph: { fontSize: 26, lineHeight: 28, color: Palette.muted },
  headerBare: { borderBottomWidth: 0 },
  top: { paddingHorizontal: Spacing.four, paddingTop: Spacing.four },
  topAlone: { paddingBottom: Spacing.four },
  body: { flexShrink: 1 },
  bodyIn: { padding: Spacing.four, gap: Spacing.four },
  bodyUnderTop: { paddingTop: Spacing.three },
  footer: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    borderTopWidth: 1,
    borderTopColor: Palette.hairline,
    backgroundColor: Palette.surface,
  },
  footerStacked: { flexDirection: 'column', alignItems: 'stretch' },
  /** An invisible copy of the row at its natural width, for the fit test. */
  measure: { position: 'absolute', left: 0, top: 0, width: 4000, flexDirection: 'row', alignItems: 'flex-start', opacity: 0 },
  measureRow: { flexDirection: 'row', flexShrink: 0, gap: Spacing.two },
  noShrink: { flexShrink: 0 },
  spinnerSpace: { width: 20, height: 20 },
  btn: {
    minHeight: 44,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  btnSecondary: { borderWidth: 1, borderColor: Palette.controlBorder, backgroundColor: Palette.surface },
  btnShrink: { flexShrink: 1, minWidth: 0 },
  btnFill: { backgroundColor: Palette.accent },
  btnGrow: { flex: 1 },
  btnDanger: { backgroundColor: Palette.danger },
  btnText: { fontSize: FontSize.control, fontWeight: Weight.semibold, color: Palette.ink },
  btnTextPrimary: { color: Palette.accentText },
  pressed: { opacity: 0.6 },
});
