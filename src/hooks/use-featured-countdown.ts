/**
 * Admins only: how long each Featured binder has left on the shelf (owner, 2026-11-30), as a label
 * for its preview ("2d 4h left"). Reads admin_featured_like_times once per mount (the server refuses
 * non-admins with an empty set) and re-renders each minute so the labels count down.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

import { featuredDropTimes, formatLeft } from '@/data/featuredCountdown';
import { requireSupabase } from '@/lib/supabase';

export function useFeaturedCountdown(isAdmin: boolean, featuredIds: string): (binderId: string) => string | null {
  const [drops, setDrops] = useState<Map<string, number> | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isAdmin || !featuredIds) return;
    let alive = true;
    (async () => {
      try {
        const db = requireSupabase() as unknown as SupabaseClient;
        const { data, error } = await db.rpc('admin_featured_like_times');
        if (error || !alive) return;
        const rows = (data ?? []) as { binder_id: string; liked_at: string[] }[];
        const likes = new Map(rows.map((r) => [r.binder_id, r.liked_at.map((t) => Date.parse(t))]));
        // 12: the shelf's size (fetchFeaturedBinders' default limit).
        setDrops(featuredDropTimes(likes, Date.now(), 12));
      } catch {
        // No countdown is the fallback; the shelf itself is unaffected.
      }
    })();
    return () => {
      alive = false;
    };
  }, [isAdmin, featuredIds]);

  useEffect(() => {
    if (!isAdmin) return;
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [isAdmin]);

  return (binderId: string) => {
    if (!isAdmin || !drops) return null;
    const at = drops.get(binderId);
    return at == null ? null : `${formatLeft(Math.max(0, at - now))} left`;
  };
}
