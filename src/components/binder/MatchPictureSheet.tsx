/**
 * MATCH A PICTURE (MIC-137; 'art-match', ?dev=1 only, web, Pokemon). Pick any picture; the device
 * shrinks it and measures its colours, Claude reads its three main colours, what is in it and how
 * it is drawn, and one press shows cards that fit it in the normal card grid.
 *
 * Loaded with import() by CardBrowse when a door is pressed, so visitors without the flag download
 * none of it. The picture state lives in lib/artMatch for the session, so the thumbnail chip beside
 * the results reopens this sheet with the same picture, colours and chips and no new read.
 *
 * Copy rules: no plans or counts in this flow, "colour" as the shell colour sheet spells it, and
 * never a word about how cards were described.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { labToSrgb, srgbToLab } from 'tcgscan-browse';

import { HsvColorPicker, type RGB } from '@/components/color/ColorPicker';
import { ModalShell } from '@/components/ui/modal/ModalShell';
import { Checklist, ChipToggles, Field, type CheckTone } from '@/components/ui/modal/ModalParts';
import { FontSize, Palette, Radius, Spacing, Weight } from '@/constants/theme';
import { chipLabel, hexToRgb, type ArtMatchRead } from '@/data/artMatch';
import { snapPalette, type Lab } from '@/data/artMatchRank';
import { pictureLab } from '@/data/suggestBackgrounds';
import {
  askArtMatch,
  findPictureMatches,
  keepPicture,
  lastPicture,
  subscribePicture,
  warmPictureMatches,
  type CardFacts,
  type PictureSession,
} from '@/lib/artMatch';
import { pickPictureFile, shrinkForMatch } from '@/lib/shrinkForMatch';

const LINE = {
  undecodable: 'This picture type did not open. Try a JPG or PNG.',
  limit: 'We could not read this picture right now. Here are cards in its colours.',
  refused: "We can't match this picture. Try another one.",
  unavailable: 'We could not read this picture. Here are cards in its colours.',
  forbidden: 'Picture matching is not open for this account yet.',
  none: 'No cards matched. Try removing a word or another picture.',
} as const;

const isWant = (t: string) => t.startsWith('scene:') || t.startsWith('object:');

function labToRgb(c: Lab): RGB {
  const { r, g, b } = labToSrgb(c.L, c.a, c.b);
  const k = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return [k(r), k(g), k(b)];
}

const css = ([r, g, b]: RGB) => `rgb(${r}, ${g}, ${b})`;

/** Claude's colours as Lab, each weighted by its share. */
function claudeLabs(read: ArtMatchRead): Lab[] {
  const out: Lab[] = [];
  for (const c of read.colours) {
    const rgb = hexToRgb(c.hex);
    if (rgb) out.push({ ...srgbToLab(rgb[0], rgb[1], rgb[2]), w: c.share });
  }
  return out;
}

export function MatchPictureSheet({
  resume = false,
  facts,
  onResults,
  onClose,
}: {
  /** Reopen with the session's picture (the thumbnail chip). Otherwise the sheet opens empty. */
  resume?: boolean;
  /** The catalog's facts about a card id (name, fullArtKind, rarity), for ranking. */
  facts: (id: string) => CardFacts;
  /** The ranked ids, the results label and the picture's thumbnail, for the host to show. */
  onResults: (ids: string[], label: string, thumbUrl: string) => void;
  onClose: () => void;
}) {
  const stored = useSyncExternalStore(subscribePicture, lastPicture, lastPicture);
  /** A sheet opened from a door starts empty until a picture is chosen here; the chip resumes. */
  const [mine, setMine] = useState(resume);
  const s: PictureSession | null = mine ? stored : null;
  const [opening, setOpening] = useState(false);
  const [finding, setFinding] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  /** The colour dot whose picker is open, if any. */
  const [active, setActive] = useState<number | null>(null);

  const reading = s?.state === 'reading';
  const blocked = s?.state === 'refused' || s?.state === 'forbidden';
  const readOk = s?.state === 'ok' && !!s.read;

  const update = (pic: PictureSession['pic'], fn: (cur: PictureSession) => PictureSession) => {
    const cur = lastPicture();
    if (!cur || cur.pic !== pic) return; // another picture has been chosen since
    keepPicture(fn(cur));
  };

  const choose = async () => {
    if (opening || reading) return;
    const file = await pickPictureFile();
    if (!file) return;
    setOpening(true);
    setNote(null);
    setActive(null);
    const pic = await shrinkForMatch(file);
    setOpening(false);
    if (!pic) {
      // Nothing is sent: the earlier picture, its colours, chips and line go, and the sheet shows
      // only this line under "Choose a picture".
      keepPicture(null);
      setMine(false);
      setNote(LINE.undecodable);
      return;
    }
    let measured: Lab[] | null = null;
    try {
      const m = pictureLab(pic.rgb, 5);
      measured = m.length ? m : null;
    } catch {
      measured = null;
    }
    keepPicture({ pic, measured, state: 'reading', read: null, dots: snapPalette([], measured), edited: false, on: [] });
    setMine(true);
    // The colour list's data starts loading while Claude reads.
    warmPictureMatches({ want: [], bonus: [], style: [], colours: [] });
    const ask = await askArtMatch(pic.jpeg);
    update(pic, (cur) => {
      if (ask.status !== 'ok') {
        return { ...cur, state: ask.status, read: null, on: [], dots: ask.status === 'refused' ? [] : cur.dots };
      }
      const read = ask.read;
      // If the person already changed a dot, the answer never overwrites it.
      const dots = cur.edited ? cur.dots : snapPalette(claudeLabs(read), cur.measured);
      return { ...cur, state: 'ok', read, dots, on: [...read.want, ...read.style] };
    });
  };

  // Warm the theme and style calls 400 ms after the chips settle, so Find cards is quick.
  const onKey = s && readOk ? s.on.join('|') : '';
  const warmRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!s || !readOk || !s.read) return;
    const read = s.read;
    const on = s.on;
    warmRef.current = setTimeout(() => {
      warmPictureMatches({ want: read.want.filter((t) => on.includes(t)), bonus: read.bonus, style: read.style.filter((t) => on.includes(t)), colours: [] });
    }, 400);
    return () => {
      if (warmRef.current) clearTimeout(warmRef.current);
    };
    // s.read changes only with a new answer; onKey carries the chips.
  }, [onKey, readOk, s?.read]); // eslint-disable-line react-hooks/exhaustive-deps

  const setChips = (group: string[], next: string[]) => {
    if (!s) return;
    const pic = s.pic;
    update(pic, (cur) => ({ ...cur, on: [...cur.on.filter((t) => !group.includes(t)), ...next] }));
  };

  const setDot = (i: number, rgb: RGB) => {
    if (!s) return;
    update(s.pic, (cur) => ({ ...cur, edited: true, dots: cur.dots.map((d, k) => (k === i ? { ...srgbToLab(rgb[0], rgb[1], rgb[2]), w: d.w } : d)) }));
  };

  const find = async () => {
    if (!s || finding || !canFind) return;
    setFinding(true);
    setNote(null);
    const read = readOk ? s.read : null;
    const { ids, label } = await findPictureMatches(
      {
        want: read ? read.want.filter((t) => s.on.includes(t)) : [],
        bonus: read && s.on.length ? read.bonus : [],
        style: read ? read.style.filter((t) => s.on.includes(t)) : [],
        colours: s.dots,
      },
      facts,
    ).catch(() => ({ ids: [] as string[], label: '' }));
    setFinding(false);
    if (!ids.length) {
      setNote(LINE.none);
      return;
    }
    onResults(ids, label, s.pic.thumbUrl);
  };

  // At most one line at a time: the newest (this sheet's note) wins over the picture's read state.
  const lines: { tone: CheckTone; text: string }[] = [];
  if (note) lines.push({ tone: note === LINE.none ? 'info' : 'warn', text: note });
  else if (s?.state === 'limit') lines.push({ tone: 'info', text: LINE.limit });
  else if (s?.state === 'refused') lines.push({ tone: 'warn', text: LINE.refused });
  else if (s?.state === 'unavailable' || s?.state === 'timeout') lines.push({ tone: 'info', text: LINE.unavailable });
  else if (s?.state === 'forbidden') lines.push({ tone: 'warn', text: LINE.forbidden });

  const wantChips = readOk && s?.read ? s.read.want : [];
  const styleChips = readOk && s?.read ? s.read.style : [];
  const canFind = !!s && !reading && !blocked && (s.dots.length > 0 || (readOk && s.on.length > 0));
  const primaryLabel = finding ? 'Finding cards…' : readOk || reading ? 'Find cards like this' : 'Find cards in these colours';

  return (
    <ModalShell
      title="Match a picture"
      subtitle="Find cards that fit a picture you love."
      onClose={onClose}
      testID="match-picture"
      secondary={s ? { label: opening ? 'Opening…' : 'Another picture', onPress: () => void choose(), disabled: reading || opening || finding, busy: opening, testID: 'match-picture-another' } : undefined}
      primary={s && !blocked ? { label: primaryLabel, onPress: () => void find(), disabled: !canFind, busy: finding, testID: 'match-picture-go' } : undefined}>
      {!s ? (
        <View style={st.empty}>
          <Pressable
            onPress={() => void choose()}
            disabled={opening}
            style={({ pressed }) => [st.choose, (pressed || opening) && st.pressed]}
            accessibilityRole="button"
            accessibilityState={{ busy: opening, disabled: opening }}
            testID="match-picture-choose">
            <Text style={st.chooseText}>{opening ? 'Opening…' : 'Choose a picture'}</Text>
          </Pressable>
          <Text style={st.small}>Only art you have the right to use.</Text>
          <Text style={st.small}>Your picture is sent to Claude to read its colours and theme. It is not saved.</Text>
        </View>
      ) : (
        <>
          <View style={st.picRow}>
            <Image source={{ uri: s.pic.thumbUrl }} style={st.thumb} resizeMode="contain" accessibilityLabel="Your picture" testID="match-picture-thumb" />
            <View style={st.picText}>
              {reading ? (
                <Text style={st.reading} accessibilityLiveRegion="polite" testID="match-picture-reading">
                  Reading your picture…
                </Text>
              ) : readOk && s.read?.caption ? (
                <Text style={st.caption} testID="match-picture-caption">
                  {s.read.caption}
                </Text>
              ) : null}
            </View>
          </View>

          {s.dots.length && !blocked ? (
            <Field label="Colours" hint={reading ? undefined : 'Tap a colour to change it.'} testID="match-picture-colours">
              <View style={st.dots}>
                {s.dots.map((d, i) => {
                  const rgb = labToRgb(d);
                  const on = active === i;
                  return (
                    <Pressable
                      key={i}
                      disabled={reading}
                      onPress={() => setActive(on ? null : i)}
                      accessibilityRole="button"
                      accessibilityLabel={`Colour ${i + 1}. Change`}
                      accessibilityState={{ disabled: reading, expanded: on }}
                      testID={`match-picture-dot-${i}`}
                      style={({ pressed }) => [st.dotTap, pressed && st.pressed]}>
                      <View style={[st.dot, { backgroundColor: css(rgb) }, on && st.dotOn]} />
                    </Pressable>
                  );
                })}
              </View>
              {active !== null && s.dots[active] && !reading ? (
                <HsvColorPicker key={`${active}`} rgb={labToRgb(s.dots[active])} onChange={(rgb) => setDot(active, rgb)} onClose={() => setActive(null)} doneTap44 />
              ) : null}
            </Field>
          ) : null}

          {wantChips.length ? (
            <Field label="In the picture" testID="match-picture-want">
              <ChipToggles
                options={wantChips.map((t) => ({ value: t, label: chipLabel(t) }))}
                value={s.on.filter(isWant)}
                onChange={(next) => setChips(wantChips, next)}
                testID="match-picture-want-chips"
              />
            </Field>
          ) : null}
          {styleChips.length ? (
            <Field label="Drawn like" testID="match-picture-style">
              <ChipToggles
                options={styleChips.map((t) => ({ value: t, label: chipLabel(t) }))}
                value={s.on.filter((t) => !isWant(t))}
                onChange={(next) => setChips(styleChips, next)}
                testID="match-picture-style-chips"
              />
            </Field>
          ) : null}
        </>
      )}
      {lines.length ? <Checklist items={lines} /> : null}
    </ModalShell>
  );
}

const st = StyleSheet.create({
  empty: { gap: Spacing.three, alignItems: 'stretch' },
  choose: { minHeight: 48, borderRadius: Radius.control, backgroundColor: Palette.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.four },
  chooseText: { fontSize: FontSize.control, fontWeight: Weight.bold, color: Palette.accentText },
  small: { fontSize: FontSize.label, lineHeight: 18, color: Palette.muted },
  pressed: { opacity: 0.7 },
  picRow: { flexDirection: 'row', gap: Spacing.three, alignItems: 'center' },
  thumb: { width: 112, height: 112, borderRadius: Radius.control, backgroundColor: Palette.panel },
  picText: { flex: 1, minWidth: 0 },
  reading: { fontSize: FontSize.body, lineHeight: 20, color: Palette.muted },
  caption: { fontSize: FontSize.body, lineHeight: 20, color: Palette.ink },
  dots: { flexDirection: 'row', gap: Spacing.two },
  dotTap: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: Palette.hairlineStrong },
  dotOn: { borderWidth: 3, borderColor: Palette.accent },
});
