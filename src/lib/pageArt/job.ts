/**
 * THE PAGE ART JOB (MIC-109, owner 2026-12-28): the drawing being made, kept outside every panel, so closing the page's
 * settings, turning the page or leaving the binder never loses it. One at a time: each one spends API credits.
 * PageArtProgress (in the app frame) shows it and puts the finished picture on its page. A reload does end it.
 */
export interface PageArtJob {
  id: number;
  binderId: string;
  pageId: string;
  /** "Page 3 of Bugs", for the progress card. */
  where: string;
  /** An extended picture lines up with the art, so it lands under the page's own text look instead of names only. */
  extended?: boolean;
  began: number;
  /** drawing: Claude and the engine. saving: the picture is uploading. ready: waiting to be put on its page. */
  state: 'drawing' | 'saving' | 'ready' | 'done' | 'failed';
  parts: { done: number; total: number } | null;
  /** Set from 'ready' on. */
  picture?: string;
  ink?: string;
  seconds?: number;
  usd?: number;
  /** Why it stopped, when it failed. */
  why?: string;
}
export interface PageArtWork {
  draw: (onProgress: (done: number, total: number) => void) => Promise<{ picture: Blob; ink: string; seconds: number; usd: number }>;
  save: (picture: Blob) => Promise<string>;
}

let job: PageArtJob | null = null;
let ids = 0;
const heard = new Set<() => void>();
const set = (next: PageArtJob | null) => {
  job = next;
  for (const tell of heard) tell();
};

export const pageArtJob = (): PageArtJob | null => job;
export const onPageArtJob = (tell: () => void): (() => void) => {
  heard.add(tell);
  return () => void heard.delete(tell);
};
/** Still being made, or made and not yet on its page. */
export const pageArtBusy = (j: PageArtJob | null): boolean => !!j && (j.state === 'drawing' || j.state === 'saving' || j.state === 'ready');
export const dismissPageArt = (): void => {
  if (!pageArtBusy(job)) set(null);
};

/** Starts one, unless one is already going (false). A paid picture is worth three tries at saving it. */
export function startPageArt(at: { binderId: string; pageId: string; where: string; extended?: boolean }, work: PageArtWork, wait = 2000): boolean {
  if (pageArtBusy(job)) return false;
  const id = ++ids;
  const patch = (p: Partial<PageArtJob>) => {
    if (job?.id === id) set({ ...job, ...p });
  };
  set({ id, ...at, began: Date.now(), state: 'drawing', parts: null });
  void (async () => {
    try {
      const art = await work.draw((done, total) => patch({ parts: { done, total } }));
      patch({ state: 'saving', seconds: art.seconds, usd: art.usd, ink: art.ink });
      for (let tries = 1; ; tries += 1) {
        try {
          patch({ state: 'ready', picture: await work.save(art.picture) });
          return;
        } catch (e) {
          if (tries === 3) throw e;
          await new Promise((ok) => setTimeout(ok, wait));
        }
      }
    } catch (e) {
      patch({ state: 'failed', why: e instanceof Error ? e.message : 'The picture did not finish. Try again.' });
    }
  })();
  return true;
}
/** The picture is on its page (or the page is gone: why). */
export const settlePageArt = (id: number, why?: string): void => {
  if (job?.id === id && job.state === 'ready') set({ ...job, state: why ? 'failed' : 'done', why });
};

export const artClock = (s: number): string => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
/** One short line for the button, the pill and the card. */
export function pageArtSays(j: PageArtJob, now: number): string {
  if (j.state === 'done') return 'Picture ready';
  if (j.state === 'failed') return 'Picture not finished';
  const step = j.state !== 'drawing' ? 'Saving the picture' : j.parts ? `Drawing, ${j.parts.done} of ${j.parts.total} parts` : 'Looking at your cards';
  return `${step} \u00b7 ${artClock((now - j.began) / 1000)}`;
}
/** The same on a phone's pill, where the step is in the card. */
export const pageArtShort = (j: PageArtJob, now: number): string =>
  `${j.state !== 'drawing' ? 'Saving' : j.parts ? `${j.parts.done} of ${j.parts.total}` : 'Drawing'} \u00b7 ${artClock((now - j.began) / 1000)}`;
