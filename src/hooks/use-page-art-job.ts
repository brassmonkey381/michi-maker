import { useEffect, useState, useSyncExternalStore } from 'react';

import { onPageArtJob, pageArtBusy, pageArtJob, type PageArtJob } from '@/lib/pageArt/job';

/** The page art being made, and a clock that ticks each second while it is (lib/pageArt/job.ts). */
export function usePageArtJob(): { job: PageArtJob | null; busy: boolean; now: number } {
  const job = useSyncExternalStore(onPageArtJob, pageArtJob, pageArtJob);
  const busy = pageArtBusy(job);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [busy]);
  return { job, busy, now: Math.max(now, job?.began ?? 0) };
}
