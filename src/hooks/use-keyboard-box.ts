/**
 * MIC-134 (owner, 2026-12-31, iPhone Safari: "make it so we definitely can still see the text boxes
 * that we're entering into while the keyboard is open"): the part of the page the keyboard leaves
 * visible, for a sheet or dialog to sit inside.
 *
 * WHY NOT innerHeight. iOS Safari and Android Chrome open the keyboard over the page without
 * resizing the layout viewport, and a modal's fixed scrim is sized to that layout viewport, so a
 * sheet pinned to its bottom sits under the keyboard (and Safari's AutoFill bar). iOS also shrinks
 * window.innerHeight with the keyboard, so `innerHeight - visualViewport.height` reads about 0 there:
 * the old inset in AuthKeepParts never lifted the sheet on an iPhone. The visual viewport is the
 * truth: its offsetTop and height are the visible band in layout-viewport pixels, which is exactly
 * the box a fixed scrim should occupy.
 *
 * Web only; null when no keyboard is open (the visible band is within 120 px of the layout viewport,
 * which also ignores Safari's toolbar sliding). Native keeps KeyboardAvoidingView / Keyboard events.
 */
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { keyboardBoxFrom, type KeyboardBox } from '@/data/keyboardBox';
import { flag } from '@/lib/flags';

/** Behind ?dev=1 first (flag keyboard-box); off, every caller gets null and keeps today's layout. */
export const KEYBOARD_BOX = flag('keyboard-box');

export type { KeyboardBox };


export function useKeyboardBox(active: boolean): KeyboardBox | null {
  const [box, setBox] = useState<KeyboardBox | null>(null);
  useEffect(() => {
    if (!KEYBOARD_BOX || !active || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const vv = window.visualViewport;
    if (!vv) return;
    let lastH = -1;
    const update = () => {
      const layoutH = document.documentElement.clientHeight || window.innerHeight;
      const next = keyboardBoxFrom(layoutH, vv.offsetTop, vv.height);
      setBox((prev) => (prev?.top === next?.top && prev?.height === next?.height ? prev : next));
      // When the band changes size (the keyboard opening, or the AutoFill bar), bring the field being
      // typed in back into view inside its sheet. Not on scroll, which would fight the reader.
      const h = next ? next.height : 0;
      if (h !== lastH) {
        lastH = h;
        if (next) {
          requestAnimationFrame(() => revealFocused());
        }
      }
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      setBox(null);
    };
  }, [active]);
  return active ? box : null;
}

/**
 * Bring the field being typed in near the TOP of the sheet's scroll area, with room for its label,
 * so what follows it (the next field, the submit button) fits in the short band under it. Falls back
 * to the browser's own scroll when no scrolling ancestor is found.
 */
function revealFocused() {
  const a = document.activeElement as HTMLElement | null;
  if (!a || (a.tagName !== 'INPUT' && a.tagName !== 'TEXTAREA')) return;
  let el: HTMLElement | null = a.parentElement;
  while (el && el !== document.body) {
    const oy = getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) break;
    el = el.parentElement;
  }
  if (!el || el === document.body) {
    a.scrollIntoView({ block: 'nearest' });
    return;
  }
  const LABEL_ROOM = 32;
  el.scrollTop += a.getBoundingClientRect().top - el.getBoundingClientRect().top - LABEL_ROOM;
}

/** The scrim style that fits a fixed overlay to the visible band (spread after the scrim's own style). */
export function keyboardBoxStyle(box: KeyboardBox | null) {
  return box ? ({ position: 'absolute', left: 0, right: 0, top: box.top, height: box.height, bottom: undefined } as const) : null;
}
