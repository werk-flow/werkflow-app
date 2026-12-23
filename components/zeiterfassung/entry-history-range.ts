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

/** An instant of the picked Berlin day; a half-typed year such as 0202 reads as the first day of 1970. */
function instantOnPickedDay(picked: Date): Date {
  const noon = resolveBerlinWallTime(`${toLocalDateString(picked)}T12:00`)?.instant;
  return noon && noon.getTime() > 0 ? noon : new Date(0);
}

/** The window of the chosen Berlin dates: from the first day's start to the last day's end. */
export function historyRange(dateFrom: Date, dateTo: Date): { from: string; to: string } {
  return {
    from: getLocalDayStart(instantOnPickedDay(dateFrom)).toISOString(),
    to: getLocalDayEnd(instantOnPickedDay(dateTo)).toISOString(),
  };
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
  const [dateFrom, setDateFrom] = useState<Date | undefined>(defaultFrom);
  const [dateTo, setDateTo] = useState<Date | undefined>(defaultTo);
  /** Back to every status, every person and the default range: the last 30 days and the next 14. */
  function resetFilters(): void {
    setStatusFilter('all');
    setMemberFilter('all');
    setDateFrom(defaultFrom());
    setDateTo(defaultTo());
  }
  return {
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

function defaultFrom(): Date | undefined {
  return parseIsoLocalDate(addLocalDays(getBusinessTodayIso(), -30));
}

function defaultTo(): Date | undefined {
  return parseIsoLocalDate(addLocalDays(getBusinessTodayIso(), 14));
}
