/** MIC-134: the visible band above a phone keyboard (see hooks/use-keyboard-box). Pure, for the tests. */
export type KeyboardBox = { top: number; height: number };

/** Smaller gaps are browser chrome moving, not a keyboard. */
const KEYBOARD_MIN = 120;

export function keyboardBoxFrom(layoutH: number, vvTop: number, vvHeight: number): KeyboardBox | null {
  if (!(layoutH > 0) || !(vvHeight > 0)) return null;
  if (layoutH - vvHeight < KEYBOARD_MIN) return null;
  return { top: Math.max(0, Math.round(vvTop)), height: Math.round(vvHeight) };
}

