'use client';

import { useLayoutEffect, useRef } from 'react';
import { isCurrentCalendarPeriod } from '@/lib/calendar/navigation';
import { formatGermanDate } from '@/lib/utils';
import { revealSelectedPhoneDate } from './board/phone-week-parts';
import { useCalendarAnnounce } from './surface/live-region';
import type { CalendarViewState } from './use-calendar-view-state';

// A repeated jump in the same week still scrolls. An uncovered window waits
// for the ready render, when the requested day actually belongs to the board.
export function useTodayJump(
  ref: React.RefObject<HTMLDivElement | null>,
  { todayIso, viewState: { todayJump, view } }: { todayIso: string; viewState: CalendarViewState },
  ready: boolean,
) {
  const last = useRef<Date | null>(null);
  const announce = useCalendarAnnounce();
  useLayoutEffect(() => {
    const root = ref.current;
    if (
      !root ||
      !ready ||
      !todayJump ||
      todayJump === last.current ||
      !isCurrentCalendarPeriod(todayJump, 'day', todayIso)
    )
      return;
    last.current = todayJump;
    const section = root.querySelector<HTMLElement>(
      `[data-calendar-day="${todayIso}"],[data-month-cell="${todayIso}"]`,
    );
    const column = root.querySelector<HTMLElement>(`[data-board-column="${todayIso}"]`);
    const target = section ?? root;
    target.focus({ preventScroll: true });
    // The day may be selected and focused already, while its date is scrolled out of the strip.
    revealSelectedPhoneDate(root);
    if (section) section.scrollIntoView({ block: view === 'month' ? 'center' : 'start', inline: 'nearest' });
    else {
      root.scrollTop = 0;
      // The day timeline owns its hour offset, even on a repeated jump to the same date.
      if (view === 'week') root.scrollLeft = 0;
      column?.scrollIntoView({ inline: 'center', block: 'nearest' });
    }
    announce(`Heute, ${formatGermanDate(todayIso)}`);
  }, [ref, ready, todayJump, todayIso, view, announce]);
}
