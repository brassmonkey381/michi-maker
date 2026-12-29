/**
 * HAS THIS VISITOR PLACED A CARD YET (MIC-119, new-user study 2026-12-28).
 *
 * The holiday offer opened 3 s after arrival for 775 of 834 new users, and 19 pressed it: it stood
 * between a first-time visitor and their first card. It now waits for that card. This is the one
 * flag it waits on: set when a card lands in a pocket by the visitor's own hand (not the seeded
 * arrival's cards), kept in this browser so a returning visitor is not made to place one again.
 *
 * Set from lib/analytics `track('card.add')`, the one call every placement already makes.
 */
const KEY = 'michi.card.placed';
let placed: boolean | null = null;
const listeners = new Set<() => void>();

function read(): boolean {
  if (placed !== null) return placed;
  try {
    placed = typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1';
  } catch {
    placed = false;
  }
  return placed;
}

export function cardPlaced(): boolean {
  return read();
}

export function markCardPlaced(): void {
  if (read()) return;
  placed = true;
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // private window: remembered for this visit only
  }
  for (const l of listeners) l();
}

export function subscribeCardPlaced(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
