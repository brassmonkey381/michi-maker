/**
 * THE FACTS EVERY CARD ON A PAGE SHARES (MIC-108 onceFacts; MIC-125). On a look that shows them once
 * (Daylight, Midnight, Plain, Match the art), the rows every stock card on an art-window page has in
 * common come off each card. Since MIC-125 (Brian, 2026-12-29: "Let's move it to the binder page
 * description") they no longer sit on a line under the pockets: they show beside the page's
 * description (the About card, the details dialog) and on the print file's title-and-description
 * sheet. Worked out from the cards every time; never saved, so a person's description is never touched.
 *
 * Pure and dependency-light, so node --test can import it.
 */
import type { CatalogCard } from '../lib/catalog.ts';
import { sharedLabels, stockCardText, type ArtView } from './artView.ts';
import { matFieldOfRow, matShows, showsOnceFacts, type MatStyle } from './matStyle.ts';

type FactRow = { label: string; value: string };

export interface PageFacts {
  /** Each card's rows, in pocket order, after the mat's own field choices. */
  rows: FactRow[][];
  /** The labels every card shares: these come off the cards. */
  shared: Set<string>;
  /** The shared values on one line ("Other · Southern Islands · Keiko Fukuyama · Jul 2001"), or ''. */
  line: string;
}

/**
 * The shared facts of a page's stock cards (pass them in pocket order), or undefined when the page
 * does not show facts once: a look without it, a page that is not an art window, or nothing shared.
 */
export function pageSharedFacts(
  cards: readonly (CatalogCard | undefined)[],
  mat: MatStyle | undefined,
  view: ArtView | undefined | null,
): PageFacts | undefined {
  if (!showsOnceFacts(mat) || view !== 'window' || !cards.length) return undefined;
  const rows = cards.map((c) => stockCardText(c).rows.filter((r) => { const f = matFieldOfRow(r.label); return !f || matShows(mat, f); }));
  const shared = sharedLabels(rows);
  if (!shared.size) return undefined;
  const line = (rows[0] ?? []).filter((r) => shared.has(r.label)).map((r) => r.value).join(' \u00b7 ');
  return { rows, shared, line };
}

/** What the page's About card says: the person's description, then the shared facts on their own line. */
export function pageAboutText(description: string | null | undefined, factsLine: string | undefined): string {
  const own = description?.trim() ?? '';
  const facts = factsLine?.trim() ?? '';
  return [own, facts].filter(Boolean).join('\n\n');
}
