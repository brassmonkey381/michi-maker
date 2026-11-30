/**
 * Every row of one select, read 1000 at a time.
 *
 * PostgREST silently caps an unranged select at 1000 rows (the hosted default; `.limit(5000)` does
 * not lift it), so a list that can grow past that must be paged with a stable order, the same way
 * collectionRepo.fetchOwnedEntries pages portfolio_entries. Bug hunt 2026-11-29: fetchMyLists read
 * only the first 1000 wants, and the rest showed as NO.
 */
export const PAGE_ROWS = 1000;

export type RowPage<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** `page(from, to)` runs the select with `.range(from, to)` (inclusive, like PostgREST). */
export async function fetchAllRows<T>(page: (from: number, to: number) => RowPage<T>, max = 50_000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += PAGE_ROWS) {
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < PAGE_ROWS) break;
  }
  return out;
}
