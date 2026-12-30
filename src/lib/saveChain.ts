/**
 * MIC-129: ONE SAVE LINE. Every cloud write waits for the one before it to finish, whichever binder it is for.
 *
 * Until now there were two lines running side by side: Fill/Complete, card adds, merges, finishes, styles and art
 * went on a shared line ('all'), while drags, swaps, Arrange, the tray and single-pocket edits went on a line per
 * binder. A Fill and an Arrange on the SAME binder could therefore reach the server at once, and the Arrange met
 * pockets the Fill was still writing: "conflict on reseatSlots" (two guests on 12-29, both a 24-card Fill then a
 * switch to 2x2 within 15 s). One line closes that, and the page-then-pocket order with it (a pocket written before
 * its page reads as "not yours" to the database).
 *
 * The cost is that an unrelated binder's save waits too; edits come from one screen at a time, so that wait is the
 * same one a person already makes. A FAILED op does not break the line: the next edit still gets its turn.
 *
 * Pure (no react-native, no Supabase) so `node --test` covers it (saveChain.test.ts). The store's persist() uses it.
 */

/** The one key every write is chained under. Kept as a map key so the loss check can still wait on "all writes". */
export const SAVE_LINE = 'all';

/**
 * Put `op` at the end of the line. `onError` hears a failure (and the line moves on); `onOk` hears a success. Returns
 * the tail, which never rejects.
 */
export function enqueueSave(
  chains: Map<string, Promise<void>>,
  op: () => Promise<void>,
  onOk: () => void,
  onError: (error: unknown) => void,
): Promise<void> {
  const tail: Promise<void> = (chains.get(SAVE_LINE) ?? Promise.resolve())
    .then(() => op())
    .then(() => onOk())
    .catch((error) => onError(error));
  chains.set(SAVE_LINE, tail);
  // Drop the entry once the line is idle, so "chains.size" means "a write is on its way".
  void tail.then(() => {
    if (chains.get(SAVE_LINE) === tail) chains.delete(SAVE_LINE);
  });
  return tail;
}
