'use client';

import { createContext, type ReactNode } from 'react';

import type { NextJobVisit } from '@/lib/jobs/next-visits';
import type { NextVisits } from '@/lib/jobs/shown-date';
import type { Job } from '@/lib/jobs/types';
import { formatBerlin, formatBerlinTime, formatGermanDate } from '@/lib/utils';

/** The next visit of each job, by job id. Undefined on a page that reads none: its lists keep the planned dates. */
export const NextVisitsContext = createContext<NextVisits | undefined>(undefined);

/** One day with its times, or the start and the end of a visit over several days; `endDay` leaves the time out. */
export function visitLines({ date, endDate, startAt, endAt }: NextJobVisit): {
  date: string;
  time?: string;
  end?: string;
  endDay?: string | undefined;
} {
  const day = (value: string) => formatBerlin(value, 'weekdayDayMonth');
  if (date === endDate)
    return {
      date: day(date),
      ...(startAt && endAt && { time: `${formatBerlinTime(startAt)}–${formatBerlinTime(endAt)}` }),
    };
  // Without the weekday a timed end fits the date column of the table.
  const end = endAt ? formatBerlin(endAt, 'dayMonthTime') : day(endDate);
  return {
    date: startAt ? formatBerlin(startAt, 'dayMonthTime') : day(date),
    end,
    endDay: endAt ? end.split(', ')[0] : end,
  };
}

/**
 * When somebody comes next, else the job's planned date. A job with neither shows `empty`. A function its row
 * calls, not a component: a list would render one more for every job.
 */
export function jobDate({
  job,
  visit,
  empty,
}: {
  job: Pick<Job, 'plannedDate'> & Partial<Pick<Job, 'plannedTime'>>;
  /** From `NextVisitsContext`. */
  visit: NextJobVisit | undefined;
  empty?: ReactNode;
}) {
  if (visit) {
    const { date, time, end } = visitLines(visit);
    return (
      <span className="inline-flex flex-wrap gap-x-1 tabular-nums whitespace-nowrap text-foreground">
        <span className="sr-only">Nächster Einsatz</span>
        <span>{end ? `${date} –` : date}</span>
        {(time ?? end) && <span>{time ?? end}</span>}
      </span>
    );
  }
  if (!job.plannedDate) return empty;
  return [formatGermanDate(job.plannedDate), job.plannedTime].filter(Boolean).join(', ');
}
