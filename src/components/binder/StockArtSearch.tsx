/**
 * STOCK ART SEARCH — Pexels photographs and Pixabay photographs or illustrations, inside the Art
 * dock (cover art) and the Slice Studio. Type a phrase, pick a picture; the caller re-hosts it into
 * the user's bucket and stamps the credit (`stockAttribution`), exactly as the story builder does.
 *
 * Search runs through the `stock-art` edge function so the provider keys never reach the client.
 * Only the picture the user PICKS is downloaded; browsing shows the providers' own thumbnails.
 *
 * This returns to the dock a source that was once removed for looking too photographic beside the
 * cards. It comes back as an opt-in search with an Illustrations mode (Pixabay), and every result
 * shows who made it.
 */
import { Image } from 'expo-image';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { FontSize, Palette, Radius, Weight } from '@/constants/theme';
import { flatChip } from '@/constants/ui';
import { track } from '@/lib/analytics';
import { searchStockArt, type StockHit, type StockKind, type StockOrientation } from '@/lib/stockArt';
import { flag } from '@/lib/flags';
import { Segmented } from '@/components/ui/modal/ModalParts';

/**
 * MIC-086 (?dev=1): text at the 13 px floor. Round 6 (14): the kinds as one Segmented, a 44 pt
 * input and Search button, and the providers' credit on its own line under the results.
 */
const MODAL_SHELL = flag('modal-shell');

export function StockArtSearch({
  onPick,
  orientation,
  disabled = false,
  busyId = null,
  testID = 'stock-art',
  initialQuery = '',
}: {
  /** The user chose a picture. The caller imports it and reports progress via `busyId`. */
  onPick: (hit: StockHit) => void;
  /** Bias the search to a shape (a wide banner, a tall rail). Omit for any. */
  orientation?: StockOrientation;
  disabled?: boolean;
  /** `${provider}:${id}` of the hit being imported, to spin its tile. */
  busyId?: string | null;
  testID?: string;
  /** A phrase to start from (the page's subject). Followed until the person types their own. */
  initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [touched, setTouched] = useState(false);
  // The lead can land after mount (it waits on the catalog); adopt it during render, React's own
  // idiom for folding a prop into state, until the person has typed something themselves.
  const [seenLead, setSeenLead] = useState(initialQuery);
  if (initialQuery !== seenLead) {
    setSeenLead(initialQuery);
    if (!touched) setQuery(initialQuery);
  }
  const [kind, setKind] = useState<StockKind>('any');
  const [hits, setHits] = useState<StockHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const run = async (k: StockKind = kind) => {
    const q = query.trim();
    if (!q || searching) return;
    setSearching(true);
    setNote(null);
    try {
      const res = await searchStockArt(q, { orientation, kind: k, per: 18 });
      setHits(res.hits);
      // The phrase itself is never sent: a count and the kind say whether the tool is finding things.
      track('art.search', { kind: k, orientation, hits: res.hits.length });
      if (res.hits.length === 0) {
        const off = Object.entries(res.providers).filter(([, s]) => s === 'no-key' || s === 'error');
        setNote(off.length ? 'Nothing came back. The search service may be unavailable right now.' : 'Nothing for that phrase. Try fewer, plainer words.');
      }
    } catch (e) {
      setHits([]);
      setNote(e instanceof Error ? e.message : 'The search failed.');
    } finally {
      setSearching(false);
    }
  };

  const pickKind = (k: StockKind) => {
    setKind(k);
    if (hits) void run(k);
  };
  const KINDS = [
    ['any', 'Any'],
    ['photo', 'Photos'],
    ['illustration', 'Illustrations'],
  ] as const;

  return (
    <View style={styles.wrap} testID={`${testID}-section`}>
      <View style={styles.row}>
        <TextInput
          value={query}
          onChangeText={(t) => {
            setTouched(true);
            setQuery(t);
          }}
          onSubmitEditing={() => void run()}
          placeholder="Search photos: snowy forest, sunset over water…"
          placeholderTextColor={Palette.muted}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          editable={!disabled}
          testID={`${testID}-query`}
          style={[styles.input, MODAL_SHELL && styles.inputV2]}
        />
        <Pressable
          onPress={() => void run()}
          disabled={disabled || searching || !query.trim()}
          accessibilityRole="button"
          testID={`${testID}-go`}
          style={({ pressed }) => [flatChip.base, styles.go, MODAL_SHELL && styles.goV2, (disabled || searching || !query.trim()) && styles.dim, pressed && styles.pressed]}>
          {searching ? <ActivityIndicator size="small" color={Palette.accentText} /> : <Text style={[flatChip.text, styles.goText]}>Search</Text>}
        </Pressable>
      </View>
      {MODAL_SHELL ? (
        <Segmented<StockKind>
          value={kind}
          options={KINDS.map(([k, label]) => ({ value: k, label, disabled }))}
          onChange={pickKind}
          testID={`${testID}-kind`}
        />
      ) : (
      <View style={styles.kinds}>
        {KINDS.map(([k, label]) => (
          <Pressable
            key={k}
            onPress={() => pickKind(k)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityState={{ selected: kind === k }}
            style={({ pressed }) => [styles.kind, kind === k && styles.kindOn, pressed && styles.pressed]}>
            <Text style={[styles.kindText, kind === k && styles.kindTextOn]}>{label}</Text>
          </Pressable>
        ))}
        <Text style={styles.powered}>Pexels · Pixabay</Text>
      </View>
      )}

      {note ? <Text style={styles.hint}>{note}</Text> : null}
      {hits && hits.length > 0 ? (
        <View style={styles.tiles}>
          {hits.map((h) => {
            const key = `${h.provider}:${h.id}`;
            const busy = busyId === key;
            return (
              <Pressable
                key={key}
                onPress={() => onPick(h)}
                disabled={disabled || !!busyId}
                accessibilityRole="button"
                accessibilityLabel={`Use this picture by ${h.author} from ${h.provider === 'pexels' ? 'Pexels' : 'Pixabay'}`}
                testID={`${testID}-hit-${h.provider}-${h.id}`}
                style={({ pressed }) => [styles.tile, pressed && styles.pressed, disabled && styles.dim]}>
                <Image source={{ uri: h.thumb }} style={styles.thumb} contentFit="cover" cachePolicy="memory-disk" transition={0} />
                {busy ? (
                  <View style={styles.busy}>
                    <ActivityIndicator size="small" color={Palette.white} />
                  </View>
                ) : null}
                <Text numberOfLines={1} style={styles.credit}>
                  {h.author}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {MODAL_SHELL ? <Text style={styles.poweredV2}>Pexels · Pixabay</Text> : null}
    </View>
  );
}

const TILE = 84;

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  input: { flex: 1, height: 34, paddingHorizontal: 10, borderRadius: Radius.control, backgroundColor: Palette.panel, color: Palette.ink, fontSize: FontSize.label },
  go: { backgroundColor: Palette.accent, minWidth: 64, alignItems: 'center' },
  goText: { color: Palette.accentText, fontWeight: Weight.semibold },
  inputV2: { height: 44, fontSize: FontSize.control },
  goV2: { minHeight: 44, justifyContent: 'center' },
  poweredV2: { fontSize: FontSize.label, color: Palette.muted },
  kinds: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  kind: { paddingVertical: 3, paddingHorizontal: 10, borderRadius: Radius.pill, borderWidth: 1, borderColor: Palette.hairlineStrong },
  kindOn: { backgroundColor: Palette.accent, borderColor: Palette.accent },
  kindText: { fontSize: MODAL_SHELL ? 13 : FontSize.sm, color: Palette.ink2, fontWeight: Weight.semibold },
  kindTextOn: { color: Palette.accentText },
  powered: { marginLeft: 'auto', fontSize: MODAL_SHELL ? 13 : FontSize.xs, color: Palette.muted },
  hint: { fontSize: MODAL_SHELL ? 13 : FontSize.sm, color: Palette.muted },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tile: { width: TILE, gap: 2 },
  thumb: { width: TILE, height: TILE, borderRadius: 6, backgroundColor: Palette.chromeDeepest },
  busy: { position: 'absolute', top: 0, left: 0, width: TILE, height: TILE, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: Palette.scrim45 },
  credit: { fontSize: MODAL_SHELL ? 13 : FontSize.xs, color: Palette.muted },
  pressed: { opacity: 0.6 },
  dim: { opacity: 0.4 },
});
