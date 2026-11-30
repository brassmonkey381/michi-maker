/**
 * HOW LONG A FEATURED BINDER HAS LEFT (admins only; owner, 2026-11-30).
 *
 * Featured is `featured_binders`: the top `limit` binders by likes in the last rolling 3 days,
 * ties broken by binder id. Nothing sets an end date, so "time left" means: if nobody liked
 * anything new from now on, when would this binder fall off the shelf? Likes only age out, so the
 * ranking can only change at the moments a like turns 3 days old; walk those moments in order and
 * note when each binder first drops out of the top `limit` (or runs out of likes).
 *
 * New likes only ever push a drop later, so the countdown is a floor, and it is recomputed on load.
 */
export const FEATURED_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/** Which binders the shelf holds when `count(id)` likes are live: likes desc, then id asc. */
function topIds(ids: string[], count: (id: string) => number, limit: number): Set<string> {
  return new Set(
    ids
      .filter((id) => count(id) > 0)
      .sort((a, b) => count(b) - count(a) || (a < b ? -1 : a > b ? 1 : 0))
      .slice(0, limit),
  );
}

/**
 * For each binder on the shelf now, the instant (ms) it would leave it with no new likes.
 * `likes` maps binder id to its like times (ms) within the window; `nowMs` is the clock.
 */
export function featuredDropTimes(likes: Map<string, number[]>, nowMs: number, limit = 12): Map<string, number> {
  const ids = [...likes.keys()];
  // A like counts while nowMs < likedAt + window (featured_binders: created_at >= now() - 3 days).
  const expiries = new Map(ids.map((id) => [id, likes.get(id)!.map((t) => t + FEATURED_WINDOW_MS).filter((e) => e >= nowMs).sort((a, b) => a - b)]));
  const live = (id: string, at: number) => expiries.get(id)!.filter((e) => e >= at).length;

  const out = new Map<string, number>();
  const featuredNow = topIds(ids, (id) => live(id, nowMs), limit);
  const events = [...new Set([...expiries.values()].flat())].sort((a, b) => a - b);
  for (const e of events) {
    if (out.size === featuredNow.size) break;
    // Just after e, every like expiring at e is gone.
    const after = e + 1;
    const shelf = topIds(ids, (id) => live(id, after), limit);
    for (const id of featuredNow) if (!out.has(id) && !shelf.has(id)) out.set(id, after);
  }
  return out;
}

/** "2d 4h", "5h 12m", "9m", "under a minute". */
export function formatLeft(ms: number): string {
  if (ms < 60_000) return 'under a minute';
  const m = Math.floor(ms / 60_000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${mm}m`;
  return `${mm}m`;
}
