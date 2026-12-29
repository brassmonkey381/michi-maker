/**
 * MIC-125: the shared-facts line of each page, as BinderGrid worked it out from the cards it drew (it
 * holds the catalog; the screen around it does not). The page's About card and details dialog read
 * it from here. Memory only: nothing is saved.
 */
import { useSyncExternalStore } from 'react';

const lines = new Map<string, string>();
const listeners = new Set<() => void>();

export function setPageFactsLine(pageId: string, line: string | undefined): void {
  const next = line?.trim() ?? '';
  if ((lines.get(pageId) ?? '') === next) return;
  if (next) lines.set(pageId, next);
  else lines.delete(pageId);
  for (const l of listeners) l();
}

export function pageFactsLine(pageId: string | undefined): string {
  return pageId ? (lines.get(pageId) ?? '') : '';
}

export function usePageFactsLine(pageId: string | undefined): string {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => pageFactsLine(pageId),
    () => '',
  );
}
