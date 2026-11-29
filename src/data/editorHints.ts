/**
 * ONE-TIME HINTS IN THE EDITOR, after the first-pocket walkthrough has done its job.
 *
 * The walkthrough is four steps and stays four steps: the measured failure is people leaving early,
 * and a longer tour up front costs the people it exists to keep. What comes after it is taught at
 * the moment it becomes relevant instead, once each, and one press ends it for good:
 *
 *   pocket-bar  the first time a card is selected: what the bar over it does.
 *   page-bar    the first time a page is about half full: the bar along its bottom edge dresses it.
 *               Wide screens only (owner, 2026-10-30): on a phone the card and the bar are a screen apart.
 *   move        the first time a card is armed to move (Move, or a tap on a hand card): where it can go.
 *               Owner, 2026-11-28: "annoying to see it every time"; it was the Cancel banner on every move.
 *
 * Each hint rings the control it names and says one sentence about it. Pure, so `node --test` can
 * hold the copy to the house rules (short, no em-dashes). The hook is hooks/use-editor-hint.ts.
 */
export type EditorHintId = 'pocket-bar' | 'page-bar' | 'move' | 'swap-tip';

export interface EditorHintCopy {
  title: string;
  body: string;
}

export const EDITOR_HINTS: Record<EditorHintId, EditorHintCopy> = {
  'pocket-bar': {
    title: 'This bar acts on the card you picked',
    body: 'Try Fill page to build the page around this card.',
  },
  // The first-visit tip (B1-A), once per device since 2026-11-28 (owner: make it Got it).
  'swap-tip': {
    title: 'Tap any card to swap it.',
    body: 'Drag cards between pockets to arrange the page.',
  },
  move: {
    title: 'Tap a pocket on any page to move it',
    body: 'A filled pocket trades places. Tap the card again to put it back.',
  },
  'page-bar': {
    title: 'Dress the page',
    body: 'Use the bar under the page to set its background, sleeves and art.',
  },
};

/** Where the device remembers a hint has been seen. */
export const editorHintKey = (id: EditorHintId) => `michi.editorHint.${id}`;

/** A page is worth dressing once about half its pockets hold something. */
export function pageHalfFull(page: { rows: number; cols: number; slots: { rowSpan: number; colSpan: number }[] }): boolean {
  const cells = page.slots.reduce((n, s) => n + s.rowSpan * s.colSpan, 0);
  return cells * 2 >= page.rows * page.cols;
}
