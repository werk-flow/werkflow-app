'use client';

import { createContext, type ReactNode } from 'react';

import type { NextJobVisit } from '@/lib/jobs/next-visits';
import type { NextVisits } from '@/lib/jobs/shown-date';
import type { Job } from '@/lib/jobs/types';
import { formatBerlin, formatBerlinTime, formatGermanDate } from '@/lib/utils';

/** The next visit of each job, by job id. Undefined on a page that reads none: its lists keep the planned dates. */
export const NextVisitsContext = createContext<NextVisits | undefined>(undefined);

/** One day with its times, or the whole span of a visit over several days: a first and a second line. */
export function visitLines({ date, endDate, startAt, endAt }: NextJobVisit): { date: string; time?: string } {
  const day = (value: string) => formatBerlin(value, 'weekdayDayMonth');
  if (date === endDate)
    return {
      date: day(date),
      ...(startAt && endAt && { time: `${formatBerlinTime(startAt)}–${formatBerlinTime(endAt)}` }),
    };
  // Without the weekday a timed end fits the date column of the table.
  return {
    date: `${startAt ? formatBerlin(startAt, 'dayMonthTime') : day(date)} –`,
    time: endAt ? formatBerlin(endAt, 'dayMonthTime') : day(endDate),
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
    const { date, time } = visitLines(visit);
    return (
      <span className="inline-flex flex-wrap gap-x-1 tabular-nums whitespace-nowrap text-foreground">
        <span className="sr-only">Nächster Einsatz</span>
        <span>{date}</span>
        {time && <span>{time}</span>}
      </span>
    );
  }
  if (!job.plannedDate) return empty;
  return [formatGermanDate(job.plannedDate), job.plannedTime].filter(Boolean).join(', ');
}
