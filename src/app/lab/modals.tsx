/**
 * /lab/modals : the owner's modal comparison (MIC-086). Admins only; everyone else gets the
 * not-found page.
 *
 * Pick one of your binders (or paste a public binder's id) and open Share and Print as they are
 * today and as they are on the one modal shell, side by side in time: same binder, same data, same
 * handlers. On your own binder the switches really save (exactly as in the editor); on someone
 * else's they do nothing and say so. Below, every shared part on its own, to try: segmented,
 * choice cards, swatches, More options, toggles, the copy field, search + picker rows, the Filters
 * sheet and the Undo toast. The parts gallery saves nothing.
 */
import { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";

import { PrintPlaceholdersSheet } from "@/components/binder/PrintPlaceholdersSheet";
import { ShareSheet } from "@/components/binder/ShareSheet";
import {
  LabButton,
  LabGate,
  LabInput,
  Line,
  Panel,
  labStyles,
} from "@/components/lab/LabUi";
import { DropdownSelect } from "@/components/ui/DropdownSelect";
import { ModalShell } from "@/components/ui/modal/ModalShell";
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
  PriceLine,
  SearchField,
  Segmented,
  SwatchPicker,
  ToggleRow,
  UndoToast,
} from "@/components/ui/modal/ModalParts";
import { FontSize, Palette, Spacing } from "@/constants/theme";
import { fetchBinder } from "@/data/binderRepo";
import type { DemoBinder } from "@/data/binderTypes";
import { useBinders } from "@/store/binders";

type Open = null | "share-old" | "share-new" | "print-old" | "print-new";

export default function ModalsLabScreen() {
  return <LabGate title="Modal lab">{() => <ModalsLab />}</LabGate>;
}

function ModalsLab() {
  const store = useBinders();
  const mine = store.userBinders;
  const [pickedId, setPickedId] = useState<string>(mine[0]?.id ?? "");
  const [other, setOther] = useState<DemoBinder | null>(null);
  const [idText, setIdText] = useState("");
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [note, setNote] = useState<string | null>(null);

  // The store's copy, so a switch flipped in Share shows at once (as it does in the editor).
  const own = mine.find((b) => b.id === pickedId) ?? null;
  const binder = other ?? own;
  const isOwn = !!binder && mine.some((b) => b.id === binder.id);
  const say = (m: string) => setNote(m);
  const notMine = () => say("Not your binder, so nothing was saved.");

  const load = async () => {
    setLoadErr(null);
    try {
      const b = await fetchBinder(idText.trim());
      if (!b) setLoadErr("No binder you can read has that id.");
      setOther(b);
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <View style={styles.page}>
      <Line tone="muted">
        Open the same sheet as it is today and on the new shell. Use ?dev=1
        anywhere else to see the new ones in place.
      </Line>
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
          <Line tone="muted">
            Sign in to pick one of your binders, or paste a public binder id
            below.
          </Line>
        )}
        <View style={labStyles.row}>
          <View style={[labStyles.grow, styles.box]}>
            <LabInput
              value={idText}
              onChangeText={setIdText}
              placeholder="Or a public binder id"
              testID="lab-modals-id"
            />
          </View>
          <LabButton
            label="Load"
            onPress={() => void load()}
            disabled={!idText.trim()}
            testID="lab-modals-load"
          />
        </View>
        {loadErr ? <Line tone="danger">{loadErr}</Line> : null}
        {binder ? (
          <Line>{`${binder.title}${isOwn ? " (yours: switches save)" : " (not yours: switches do nothing)"}`}</Line>
        ) : null}
      </Panel>

      {binder ? (
        <View style={styles.pair}>
          <View style={styles.half}>
            <Panel title="Share">
              <View style={labStyles.row}>
                <LabButton
                  label="Today"
                  onPress={() => setOpen("share-old")}
                  testID="lab-share-old"
                />
                <LabButton
                  label="New shell"
                  tone="primary"
                  onPress={() => setOpen("share-new")}
                  testID="lab-share-new"
                />
              </View>
            </Panel>
          </View>
          <View style={styles.half}>
            <Panel title="Print">
              <View style={labStyles.row}>
                <LabButton
                  label="Today"
                  onPress={() => setOpen("print-old")}
                  testID="lab-print-old"
                />
                <LabButton
                  label="New shell"
                  tone="primary"
                  onPress={() => setOpen("print-new")}
                  testID="lab-print-new"
                />
              </View>
            </Panel>
          </View>
        </View>
      ) : null}
      {note ? <Line tone="muted">{note}</Line> : null}

      <PartsGallery />

      {binder && (open === "share-old" || open === "share-new") ? (
        <ShareSheet
          visible
          shell={open === "share-new"}
          binder={binder}
          isPublic={!!binder.isPublic}
          onClose={() => setOpen(null)}
          onSetPublic={(v) =>
            isOwn ? store.updateBinder(binder.id, { isPublic: v }) : notMine()
          }
          onSetPagePublic={(pageId, v) =>
            isOwn
              ? store.updatePage(binder.id, pageId, { isPublic: v })
              : notMine()
          }
          onSetSharePages={(ids) =>
            isOwn
              ? store.updateBinder(binder.id, { sharePageIds: ids })
              : notMine()
          }
          onToast={say}
          onPicture={
            Platform.OS === "web"
              ? () =>
                  say(
                    "The editor draws the open page here; the lab has no open page.",
                  )
              : undefined
          }
        />
      ) : null}
      {binder && (open === "print-old" || open === "print-new") ? (
        <PrintPlaceholdersSheet
          binder={binder}
          shell={open === "print-new"}
          onClose={() => setOpen(null)}
          onDone={({ summary }) => say(`Downloaded: ${summary}`)}
        />
      ) : null}
    </View>
  );
}

/** Every shared part on its own, wired to local state only. */
function PartsGallery() {
  const [seg, setSeg] = useState<"a" | "b" | "c">("b");
  const [look, setLook] = useState<"gallery" | "sunset" | "night">("gallery");
  const [toggle, setToggle] = useState(true);
  const [pages, setPages] = useState([true, true, false, true, true]);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [lang, setLang] = useState<"en" | "jp" | "both">("en");
  const [mineOnly, setMineOnly] = useState(true);
  const [toast, setToast] = useState(false);
  const [removed, setRemoved] = useState(false);
  const rows = [
    "Umbreon and friends",
    "Pink page project",
    "Night types",
  ].filter((t) => t.toLowerCase().includes(q.toLowerCase()));
  return (
    <Panel
      title="The parts, on their own"
      sub="Nothing here saves."
      testID="lab-parts"
    >
      <Field label="Segmented (2 to 4)">
        <Segmented
          value={seg}
          options={[
            { value: "a", label: "Only me" },
            { value: "b", label: "Anyone with link" },
            { value: "c", label: "Discover" },
          ]}
          onChange={setSeg}
          testID="parts-seg"
        />
      </Field>
      <Field label="Choice cards (they turn green)">
        <ChoiceCards
          choices={[
            {
              key: "qr",
              label: "QR code",
              icon: <Glyph>▦</Glyph>,
              onPress: () => "QR ready",
            },
            {
              key: "pic",
              label: "Picture",
              icon: <Glyph>▣</Glyph>,
              onPress: () => "Saved",
            },
            {
              key: "story",
              label: "Story 9:16",
              icon: <Glyph>◎</Glyph>,
              onPress: () => "Saved",
            },
            {
              key: "post",
              label: "Post 4:5",
              icon: <Glyph>⧉</Glyph>,
              onPress: () => "Saved",
            },
          ]}
        />
      </Field>
      <Field label="Swatch picker">
        <SwatchPicker
          value={look}
          onChange={setLook}
          options={[
            {
              value: "gallery",
              label: "Gallery",
              colours: ["#f6f6f8", "#3B82F6", "#222222"],
            },
            {
              value: "sunset",
              label: "Sunset",
              colours: ["#f7efe3", "#d9822b", "#3b2f25"],
            },
            {
              value: "night",
              label: "Night",
              colours: ["#131417", "#5B8DF5", "#ececee"],
            },
          ]}
        />
      </Field>
      <CopyField value="https://michi-maker.com/binder/example" />
      <Checklist
        items={[
          { tone: "ok", text: "26 placeholders and 3 art pieces on 3 sheets" },
          { tone: "warn", text: "One art piece is cut to fit a pocket" },
          { tone: "info", text: "Print at 100% scale" },
        ]}
      />
      <PriceLine text="Uses 1 of your 3 included prints" amount="Free" />
      <MoreOptions summary="Copies on · 4 of 5 pages shown">
        <ToggleRow
          label="Let people duplicate it"
          detail="Your art stays credited to you."
          value={toggle}
          onChange={setToggle}
        />
        <Field label="Pages shown">
          <PageToggles
            pages={pages.map((on, i) => ({
              id: String(i),
              no: i + 1,
              on,
              held: i === 4,
            }))}
            onToggle={(id, next) =>
              setPages((p) => p.map((v, i) => (String(i) === id ? next : v)))
            }
          />
        </Field>
      </MoreOptions>
      <Field label="Search and picker rows">
        <SearchField
          value={q}
          onChangeText={setQ}
          placeholder="Search your binders"
        />
        <PickerList
          rows={[
            ...rows.map((t) => ({
              key: t,
              title: t,
              detail: "9 pages · 4 empty pockets",
              selected: picked === t,
              onPress: () => setPicked(t),
            })),
            {
              key: "new",
              title: "New binder",
              create: true,
              onPress: () => setPicked("new"),
            },
          ]}
        />
      </Field>
      <FiltersButton
        summary={`${mineOnly ? "My collection" : "All cards"} · ${lang === "en" ? "English" : lang === "jp" ? "Japanese" : "Both"}`}
        onPress={() => setFiltersOpen(true)}
      />
      <View style={labStyles.row}>
        <LabButton
          label={removed ? "Page 2 removed" : "Remove page 2 (Undo demo)"}
          disabled={removed}
          onPress={() => {
            setRemoved(true);
            setToast(true);
          }}
        />
      </View>
      {toast ? (
        <UndoToast
          message="Page 2 removed. Its 9 cards went to the tray."
          onUndo={() => {
            setRemoved(false);
            setToast(false);
          }}
          onClose={() => setToast(false)}
        />
      ) : null}
      <ModalShell
        visible={filtersOpen}
        title="Filters"
        subtitle="One sheet for every filter."
        onClose={() => setFiltersOpen(false)}
        secondary={{
          label: "Reset",
          onPress: () => {
            setLang("en");
            setMineOnly(true);
          },
        }}
        primary={{
          label: "Show results",
          onPress: () => setFiltersOpen(false),
        }}
      >
        <ToggleRow
          label="Only cards in my collection"
          value={mineOnly}
          onChange={setMineOnly}
        />
        <Field label="Language">
          <Segmented
            value={lang}
            options={[
              { value: "en", label: "English" },
              { value: "jp", label: "Japanese" },
              { value: "both", label: "Both" },
            ]}
            onChange={setLang}
          />
        </Field>
        <Text style={styles.hint}>
          A real Filters sheet holds every filter of its surface; this one shows
          the shape.
        </Text>
      </ModalShell>
    </Panel>
  );
}

const styles = StyleSheet.create({
  page: { gap: Spacing.three, paddingBottom: Spacing.five },
  box: { minWidth: 200 },
  pair: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.three,
    alignItems: "stretch",
  },
  half: { flexGrow: 1, flexBasis: 260 },
  hint: { fontSize: FontSize.label, color: Palette.muted },
});
