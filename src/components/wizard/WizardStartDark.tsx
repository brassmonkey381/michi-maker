/**
 * MIC-133 (owner pick 2026-12-30: look C, "dark stage"; behind ?dev=1, flag wizard-dark-start): the
 * wizard's first screen. A near-black stage leads with Pick 3 (headline, its line, a white button
 * and a fan of three cards); the other starts follow as a plain list. Same four starts, same order
 * of importance, same onPick as the old list, so nothing after this screen changes.
 */
import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { cardThumbUrl, useImageManifest } from '@/lib/catalogConfig';

// MIC-137: 'picture' (A picture I love) joins the list under the art-match flag.
type Kind = 'three' | 'pokemon' | 'set' | 'artist' | 'picture';
type KindRow = { key: Kind; title: string; body: string };

/**
 * The fan's three cards: Mewtwo ☆, Mew ☆ δ and Shining Tyranitar, the grails trio the owner chose
 * for the coverflow ads' seeded page (seedPages.ts), so an ad arrival sees the same cards. Swap here.
 */
export const DARK_START_SAMPLE = ['87427', '87408', '89171'] as const;

function Fan({ size }: { size: number }) {
  const ready = useImageManifest();
  const h = Math.round(size * 1.4);
  return (
    <View style={{ width: size * 2.1, height: h + 16, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {DARK_START_SAMPLE.map((id, i) => (
        <View
          key={id}
          style={[
            s.card,
            { width: size, height: h, left: i * size * 0.55, top: i === 1 ? 0 : 10, transform: [{ rotate: `${(i - 1) * 10}deg` }], zIndex: i === 1 ? 2 : 1 },
          ]}>
          {ready ? <Image source={{ uri: cardThumbUrl(id, 245) }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
        </View>
      ))}
    </View>
  );
}

export function WizardStartDark({ kinds, wide, onPick }: { kinds: KindRow[]; wide: boolean; onPick: (k: Kind) => void }) {
  const three = kinds.find((k) => k.key === 'three');
  const rest = kinds.filter((k) => k.key !== 'three');
  return (
    <View style={s.wrap} testID="wizard-start-dark">
      {three ? (
        <View style={[s.stage, wide && s.stageWide]}>
          <View style={s.stageText}>
            <Text style={s.h1} accessibilityRole="header">Start with three cards you love.</Text>
            <Text style={s.body}>{three.body}</Text>
            <Pressable
              onPress={() => onPick('three')}
              style={({ pressed }) => [s.cta, pressed && s.pressed]}
              accessibilityRole="button"
              testID="wizard-kind-three">
              <Text style={s.ctaText}>{three.title}  ›</Text>
            </Pressable>
          </View>
          <Fan size={wide ? 104 : 70} />
        </View>
      ) : null}
      <Text style={s.or}>OTHER WAYS TO START</Text>
      <View style={s.list}>
        {rest.map((k, i) => (
          <Pressable
            key={k.key}
            onPress={() => onPick(k.key)}
            style={({ pressed }) => [s.item, i > 0 && s.itemRule, pressed && s.pressed]}
            accessibilityRole="button"
            testID={`wizard-kind-${k.key}`}>
            <View style={s.itemText}>
              <Text style={s.itemTitle}>{k.title}</Text>
              <Text style={s.itemBody}>{k.body}</Text>
            </View>
            <Text style={s.chev}>›</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** The pick-3 step's head on the same dark band (title white, count white, line muted). */
export const darkBand = StyleSheet.create({
  head: { backgroundColor: Palette.chromeDeep, borderRadius: 20, padding: Spacing.three },
  title: { fontSize: FontSize.title, color: Palette.white },
  count: { color: Palette.white },
  sub: { color: Palette.onDarkMuted },
});

const s = StyleSheet.create({
  wrap: { gap: Spacing.three },
  stage: { borderRadius: 22, backgroundColor: Palette.chromeDeep, padding: Spacing.four, gap: Spacing.three, alignItems: 'center', overflow: 'hidden' },
  stageWide: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 40 },
  stageText: { flexShrink: 1, gap: 10, alignSelf: 'stretch' },
  h1: { fontSize: FontSize.display, lineHeight: 40, fontWeight: Weight.bold, color: Palette.white, maxWidth: 420 },
  body: { fontSize: FontSize.md, lineHeight: 22, color: Palette.onDarkMuted, maxWidth: 380 },
  cta: { alignSelf: 'flex-start', marginTop: 8, minHeight: 48, justifyContent: 'center', paddingHorizontal: 22, borderRadius: Radius.pill, backgroundColor: Palette.white },
  ctaText: { fontSize: FontSize.md, fontWeight: Weight.bold, color: Palette.ink },
  pressed: { opacity: 0.85 },
  card: { position: 'absolute', borderRadius: 6, overflow: 'hidden', backgroundColor: Palette.panel, borderWidth: 2, borderColor: Palette.surface, shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } },
  or: { fontSize: FontSize.label, fontWeight: Weight.bold, letterSpacing: 1.2, color: Palette.muted },
  list: { borderRadius: Radius.panel, borderWidth: 1, borderColor: Palette.hairline, backgroundColor: Palette.surface },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingHorizontal: Spacing.three, paddingVertical: 10, gap: Spacing.two },
  itemRule: { borderTopWidth: 1, borderTopColor: Palette.hairline },
  itemText: { flex: 1, gap: 2 },
  itemTitle: { fontSize: FontSize.md, fontWeight: Weight.bold, color: Palette.ink },
  itemBody: { fontSize: FontSize.label, color: Palette.ink2 },
  chev: { fontSize: 22, color: Palette.muted },
});
