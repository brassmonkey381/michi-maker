/**
 * A colour as one cell of the mat table (MIC-092), web: the whole 46 px cell opens the browser's own
 * colour picker, because the real `<input type="color">` lies over it, invisible. Picker drags are
 * debounced, as in ColorField.web.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { CellFace, cellStyles } from '@/components/binder/inspector/MatCells';

export function MatColorCell({ label, value, onChange, display, left, testID }: { label: string; value: string; onChange: (hex: string) => void; display?: string; left?: boolean; testID?: string }) {
  // What the picker shows while it is being dragged; the stored value rules again once it lands, so
  // handing the mat back to the binder repaints the cell.
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const shown = draft ?? value;
  const handle = (next: string) => {
    setDraft(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      onChange(next);
      setDraft(null);
    }, 200);
  };
  return (
    <View style={[cellStyles.half, cellStyles.cell, left && cellStyles.left, focused && cellStyles.on]} testID={testID}>
      <CellFace label={label} value={draft ? shown.toUpperCase() : (display ?? shown.toUpperCase())} swatch={shown} />
      <input
        type="color"
        value={shown}
        onChange={(e) => handle(e.currentTarget.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        aria-label={`${label} colour`}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, padding: 0, border: 'none', cursor: 'pointer' }}
      />
    </View>
  );
}
