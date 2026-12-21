/**
 * A colour as one cell of the mat table (MIC-092), native: iOS and Android have no built-in colour
 * picker, so the value is a #hex field. The web cell opens the browser's picker.
 */
import { useState } from 'react';
import { TextInput, View } from 'react-native';

import { CellLabel, CellSwatch, cellStyles } from '@/components/binder/inspector/MatCells';

const HEX_RE = /^#[0-9a-f]{6}$/i;

export function MatColorCell({ label, value, onChange, left, testID }: { label: string; value: string; onChange: (hex: string) => void; display?: string; left?: boolean; testID?: string }) {
  const [text, setText] = useState<string | null>(null);
  const handle = (raw: string) => {
    const trimmed = raw.trim();
    const next = trimmed && !trimmed.startsWith('#') ? `#${trimmed}` : trimmed;
    setText(next);
    if (HEX_RE.test(next)) onChange(next.toLowerCase());
  };
  return (
    <View style={[cellStyles.half, cellStyles.cell, left && cellStyles.left]} testID={testID}>
      <CellLabel>{label}</CellLabel>
      <View style={cellStyles.value}>
        <CellSwatch colour={value} />
        <TextInput
          value={text ?? value.toUpperCase()}
          onChangeText={handle}
          onBlur={() => setText(null)}
          accessibilityLabel={`${label} colour`}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={7}
          style={[cellStyles.text, cellStyles.input]}
        />
      </View>
    </View>
  );
}
