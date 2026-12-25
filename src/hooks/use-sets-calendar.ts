/**
 * MIC-102: browse/sets-calendar.json, published by tcgscan-data's daily card run. Public, a few KB,
 * read once per visit to the Sets tab. Fails soft to an error state with a retry.
 */
import { useCallback, useEffect, useState } from 'react';

import { readCalendar, todayUtc, type SetsCalendar } from '@/lib/setsCalendar';

const BROWSE = process.env.EXPO_PUBLIC_CATALOG_BROWSE_URL ?? '/browse';
export const SETS_CALENDAR_URL = `${BROWSE}/sets-calendar.json`;

export type SetsCalendarState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; calendar: SetsCalendar; today: string };

export function useSetsCalendar(enabled: boolean): SetsCalendarState & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<SetsCalendarState>({ status: 'loading' });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const today = todayUtc();
    fetch(SETS_CALENDAR_URL, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`sets-calendar ${r.status}`))))
      .then((raw: unknown) => {
        const calendar = readCalendar(raw, today);
        if (live) setState(calendar ? { status: 'ready', calendar, today } : { status: 'error' });
      })
      .catch(() => {
        if (live) setState({ status: 'error' });
      });
    return () => {
      live = false;
    };
  }, [enabled, attempt]);
  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);
  return { ...state, retry };
}
