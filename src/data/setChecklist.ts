/**
 * A SET'S CHECKLIST: ONE CARD PER NUMBER (MIC-118, QA findings new-binder-d-02 / p-05).
 *
 * The set pages (scripts/seo/snapshot-set-pages.mjs) count a set as one card per set number, and
 * promise the wizard opens with "every card in number order, one pocket each". The wizard took the
 * set's raw product list instead, where one number can appear several times: Prismatic Evolutions'
 * "001/131 Exeggcute" is also "(Poke Ball Pattern)" and "(Master Ball Pattern)". So the page said
 * 180 and the wizard opened with 347.
 *
 * The rule is the set page's: a trailing parenthetical marks another printing of a numbered card,
 * and counts as a variant only when a plain printing sits beside it. One card per number, number
 * order. Where the page keeps the dearest of two plain entries, this keeps the first (no prices here).
 *
 * Pure: type-only imports, so `node --test` can load it.
 */
import type { CatalogCard } from 'tcgscan-browse';

const PATTERN = /\([^)]*\)\s*$/;
const numParts = (n: string) => {
  const m = /^(\d+)\/(\d+)$/.exec(String(n || ''));
  return m ? { at: Number(m[1]), of: Number(m[2]) } : null;
};

export function oneOfEachNumber<C extends Pick<CatalogCard, 'name' | 'number'>>(cards: readonly C[]): C[] {
  const byNumber = new Map<string, { base: C | null; variant: C | null }>();
  const loose: C[] = [];
  for (const c of cards) {
    if (!c.number) {
      loose.push(c);
      continue;
    }
    let slot = byNumber.get(c.number);
    if (!slot) byNumber.set(c.number, (slot = { base: null, variant: null }));
    if (PATTERN.test(c.name)) slot.variant ??= c;
    else slot.base ??= c;
  }
  const kept = [...byNumber.values()].map((s) => (s.base ?? s.variant) as C);
  kept.sort((a, b) => {
    const x = numParts(a.number);
    const y = numParts(b.number);
    if (x && y) return x.at - y.at;
    return String(a.number).localeCompare(String(b.number), 'en', { numeric: true });
  });
  return [...kept, ...loose];
}
