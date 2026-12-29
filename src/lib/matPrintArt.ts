/**
 * THE PRINTED MAT'S BACKDROP (MIC-114), native: no canvas, so every mat keeps its colours and
 * prints on plain paper. Printing happens on the web; see matPrintArt.web.ts.
 */
import type { Rect } from '@/data/artView';
import type { LoadedArt } from '@/data/fillSheetArt';
import { matSlice, printPalettes, type MatSpot } from '@/data/matPrint';
import type { MatPalette, MatStyle } from '@/data/matStyle';

export interface PrintMatIn {
  spot: MatSpot;
  cut: Rect;
  cardId?: string;
}

export interface PrintMatOut {
  palette: MatPalette;
  backdrop: LoadedArt | null;
}

export async function printMatsForPage(style: MatStyle | undefined, mats: readonly PrintMatIn[], _preview = false): Promise<PrintMatOut[]> {
  const palettes = printPalettes(style, null, mats.map((m) => matSlice(style, m.spot)), mats.map(() => undefined));
  return palettes.map((palette) => ({ palette: { ...palette, picture: undefined, scrim: 0 }, backdrop: null }));
}
