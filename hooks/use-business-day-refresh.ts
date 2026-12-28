'use client';

import { useEffect, useRef } from 'react';
import { startWallClockInterval } from '@/hooks/use-wall-clock-tick';
import { deadlineTick } from '@/lib/date-time/deadline-tick';
import { formatBerlinLocalDate, getBusinessTodayIso } from '@werkflow/domain/berlin';

/**
 * Wall-clock companion to the live-view primitive: fires `refresh` when the
 * Europe/Berlin business date changes while the surface stays mounted (the
 * tab left open overnight). This is deliberately NOT a Realtime concern —
 * nothing writes a row at midnight — and it compares a local date string on
 * the shared wall-clock interval, it does not poll the server. It renders
 * nothing by itself. The woken-laptop case needs no visibility listener here:
 * the Realtime provider's coalesced catch-up already triggers every
 * subscribed surface's refetch on tab return.
 */
/**
 * Refreshes once the wall clock passes each of `deadlines`: a deadline that
 * passes writes no row, so no Realtime event reports it. Each deadline asks at
 * most twice while the view stays mounted (deadlineTick), however often the
 * list is read again, so a passed one that stays listed blocks no later one.
 */
export function useDeadlineRefresh(deadlines: readonly number[], refresh: () => void): void {
  const asked = useRef(new Map<number, number>());
  // The deadlines as a value: a read that lists the same ones keeps the tick and its counts.
  const key = [...new Set(deadlines)].toSorted((left, right) => left - right).join(',');
  useEffect(() => {
    if (key === '') return;
    const listed = key.split(',').map(Number);
    for (const deadline of asked.current.keys())
      if (!listed.includes(deadline)) asked.current.delete(deadline);
    return startWallClockInterval(deadlineTick(listed, refresh, asked.current), 60_000);
  }, [key, refresh]);
}

export function useBusinessDayRefresh(
  refresh: () => void,
  timing: 'midnight' | 'afterFirstMinute' = 'midnight',
): void {
  useEffect(() => {
    // Overnight shifts need elapsed time in the new server day, even when the browser runs ahead.
    const readDate =
      timing === 'midnight'
        ? getBusinessTodayIso
        : () => formatBerlinLocalDate(new Date(Date.now() - 60_000));
    let businessDate = readDate();
    const refreshIfDateChanged = () => {
      const nextBusinessDate = readDate();
      if (nextBusinessDate === businessDate) return;
      businessDate = nextBusinessDate;
      refresh();
    };
    return startWallClockInterval(refreshIfDateChanged, 60_000);
  }, [refresh, timing]);
}
