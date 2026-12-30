// The Verlauf's filters: status, person, the chosen dates and the window they span.
import { useState } from 'react';
import {
  addLocalDays,
  getBusinessTodayIso,
  getLocalDayEnd,
  getLocalDayStart,
  resolveBerlinWallTime,
} from '@werkflow/domain/berlin';
import { parseIsoLocalDate, toLocalDateString } from '@/lib/utils';

/** The last day whose end can be computed: the day after it still has a four-digit year. */
const LATEST_DAY = '9999-12-30';

/**
 * An instant of the picked Berlin day. A half-typed year such as 0202 reads as the first day of 1970,
 * and 31.12.9999, a common way to write "no end", as the day before it.
 */
function instantOnPickedDay(picked: Date): Date {
  const day = toLocalDateString(picked);
  const noon = resolveBerlinWallTime(`${day > LATEST_DAY ? LATEST_DAY : day}T12:00`)?.instant;
  return noon && noon.getTime() > 0 ? noon : new Date(0);
}

/** The window of the chosen Berlin dates: from the first day's start to the last day's end. */
export function historyRange(dateFrom: Date, dateTo: Date): { from: string; to: string } {
  return {
    from: getLocalDayStart(instantOnPickedDay(dateFrom)).toISOString(),
    to: getLocalDayEnd(instantOnPickedDay(dateTo)).toISOString(),
  };
}

export const REVERSED_HISTORY_RANGE = '„Von“ darf nicht später sein als „Bis“.';

function rangeProblem(from: Date | undefined, to: Date | undefined): string | null {
  if (!from || !to) return 'Ohne Von- und Bis-Datum zeigt die Liste keine Einträge.';
  return toLocalDateString(from) > toLocalDateString(to) ? REVERSED_HISTORY_RANGE : null;
}

/**
 * The Verlauf's filters: status, person and the chosen dates. The default range
 * starts from the Berlin business date, which the server render and the browser
 * agree on; the runtime's local date would differ around midnight and the date
 * fields would not hydrate.
 */
export function useHistoryFilters() {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [initial, setInitial] = useState(defaultDates);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  /** Back to every status, every person and the default range: the last 30 days and the next 14. */
  function resetFilters(): void {
    setStatusFilter('all');
    setMemberFilter('all');
    const dates = defaultDates();
    setInitial(dates);
    setDateFrom(dates.from);
    setDateTo(dates.to);
  }
  return {
    rangeProblem: rangeProblem(dateFrom, dateTo),
    initialFrom: initial.from,
    initialTo: initial.to,
    statusFilter,
    setStatusFilter,
    memberFilter,
    setMemberFilter,
    dateFrom,
    setDateFrom,
    dateTo,
    setDateTo,
    resetFilters,
  };
}

function defaultDates() {
  const today = getBusinessTodayIso();
  return {
    from: parseIsoLocalDate(addLocalDays(today, -30)),
    to: parseIsoLocalDate(addLocalDays(today, 14)),
  };
}
