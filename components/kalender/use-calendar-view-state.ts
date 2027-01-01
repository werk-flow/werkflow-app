'use client';

import { useCallback, useMemo, useReducer, useState, type Dispatch, type SetStateAction } from 'react';
import { mondayOf } from '@/lib/calendar/board-layout';
import { toLocalDateString } from '@/lib/utils';
import { useBusinessDayRefresh } from '@/hooks/use-business-day-refresh';
import { calendarAnchorDate, getCalendarFetchRange, shiftCalendarDate } from '@/lib/calendar/navigation';
import type { CalendarPreferences } from '@/lib/calendar/preferences';
import type { CalendarView } from './calendar-container';
import { useCalendarPreferences } from './use-calendar-preferences';

// The selected phone date is local to this anchor. Jumping within an
// already loaded week must not shift the read window or the saved view.
function useCalendarAnchor(initialDate: string | undefined, todayIso: string) {
  const [currentDate, setCurrentDate] = useState(() => calendarAnchorDate(initialDate ?? todayIso));
  const [picked, setPicked] = useState<{ anchor: Date; date: string } | null>(null);
  const [jump, setJump] = useState<Date | null>(null);
  const handleToday = useCallback(() => {
    const date = calendarAnchorDate(todayIso);
    setPicked(null);
    setJump(date);
    setCurrentDate(date);
  }, [todayIso]);

  const resetSelection = useCallback(() => {
    setPicked(null);
    setJump(null);
  }, []);
  const anchor = toLocalDateString(currentDate);
  const todayJump = jump === currentDate && anchor === todayIso ? jump : null;
  const selected = picked?.anchor === currentDate ? picked.date : todayJump ? todayIso : mondayOf(anchor);
  return {
    currentDate,
    setCurrentDate,
    todayJump,
    handleToday,
    resetSelection,
    phoneSelection: { date: selected, select: (date: string) => setPicked({ anchor: currentDate, date }) },
  };
}

/** The two arrows move by what the view shows. */
function useCalendarSteps(
  setCurrentDate: Dispatch<SetStateAction<Date>>,
  view: CalendarView,
  horizonWeeks: CalendarPreferences['horizonWeeks'],
) {
  const step = useCallback(
    (direction: 1 | -1) =>
      setCurrentDate((previous) => shiftCalendarDate(previous, view, direction, horizonWeeks)),
    [setCurrentDate, view, horizonWeeks],
  );
  const handlePrevious = useCallback(() => step(-1), [step]);
  const handleNext = useCallback(() => step(1), [step]);
  return { handlePrevious, handleNext };
}

/**
 * What the calendar shows: the saved preferences, the view (itself a
 * preference), the anchor date and the read window that follows them (PF-01),
 * the navigation handlers, the day zoom and the working-hours toggle. "Heute"
 * and the fallback anchor use the container's one `todayIso`, never the clock.
 */
export function useCalendarViewState({
  phone,
  isAdminOrManager,
  organizationId,
  initialPreferences,
  initialView,
  initialDate,
  todayIso,
}: {
  phone: boolean;
  isAdminOrManager: boolean;
  organizationId: string;
  initialPreferences: CalendarPreferences;
  initialView: CalendarView;
  initialDate: string | undefined;
  /** The calendar's one "today" (`YYYY-MM-DD`), read once by the container. */
  todayIso: string;
}) {
  const { preferences, updatePreferences: savePreferences } = useCalendarPreferences(
    organizationId,
    initialPreferences,
    isAdminOrManager,
  );
  // A calendar left open overnight renders its container once at the date
  // change, so the container's `todayIso` read moves to the new day.
  const [, renderNewBusinessDay] = useReducer((day: number) => day + 1, 0);
  useBusinessDayRefresh(renderNewBusinessDay);
  const { currentDate, setCurrentDate, todayJump, handleToday, phoneSelection, resetSelection } =
    useCalendarAnchor(initialDate, todayIso);
  const [view, setViewState] = useState<CalendarView>(initialView);
  const updatePreferences = useCallback(
    (update: Partial<CalendarPreferences>) => {
      if (update.hideWeekends !== undefined || update.view !== undefined || update.horizonWeeks !== undefined)
        resetSelection();
      savePreferences(update);
    },
    [savePreferences, resetSelection],
  );
  // Actions follow the phone heading without moving the week or its read window.
  const actionDate = useMemo(
    () => (phone && view === 'week' ? calendarAnchorDate(phoneSelection.date) : currentDate),
    [phone, view, phoneSelection.date, currentDate],
  );
  const setView = useCallback(
    (next: CalendarView, date = actionDate) => {
      if (next === 'day') setCurrentDate(date);
      setViewState(next);
      updatePreferences({ view: next });
    },
    [actionDate, setCurrentDate, updatePreferences],
  );
  const [showWorkingHours, setShowWorkingHours] = useState(false);
  const [dayZoom, setDayZoom] = useState(1);

  // The read window follows the selected date, view and horizon (PF-01).
  const needed = useMemo(
    () => getCalendarFetchRange(currentDate, view, preferences.horizonWeeks),
    [currentDate, view, preferences.horizonWeeks],
  );

  const { handlePrevious, handleNext } = useCalendarSteps(setCurrentDate, view, preferences.horizonWeeks);
  const handleOpenDay = useCallback((date: Date) => setView('day', date), [setView]);

  return {
    todayIso,
    actionDate,
    phoneSelection,
    preferences,
    updatePreferences,
    currentDate,
    todayJump,
    view,
    setView,
    needed,
    showWorkingHours,
    setShowWorkingHours,
    dayZoom,
    setDayZoom,
    handlePrevious,
    handleNext,
    handleToday,
    handleOpenDay,
  };
}

export type CalendarViewState = ReturnType<typeof useCalendarViewState>;
