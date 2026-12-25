/**
 * A number that goes up each time the browser finishes loading web fonts (MIC-107). Text measured
 * before a face arrives is measured in the fallback, which is narrower; a measure keyed on this
 * is taken again once the real face is in. Native fonts are bundled, so it stays 0 there.
 */
import { useEffect, useState } from 'react';

type FontSetLike = { ready?: Promise<unknown>; addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void };

export function useFontsTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const fonts = (typeof document !== 'undefined' ? (document as unknown as { fonts?: FontSetLike }).fonts : undefined) ?? undefined;
    if (!fonts) return;
    let live = true;
    const bump = () => { if (live) setTick((t) => t + 1); };
    fonts.ready?.then(bump, () => {});
    fonts.addEventListener?.('loadingdone', bump);
    return () => { live = false; fonts.removeEventListener?.('loadingdone', bump); };
  }, []);
  return tick;
}
