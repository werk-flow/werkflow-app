'use client';

import { createContext, type ReactNode } from 'react';

import type { NextJobVisit } from '@/lib/jobs/next-visits';
import type { NextVisits } from '@/lib/jobs/shown-date';
import type { Job } from '@/lib/jobs/types';
import { formatBerlin, formatBerlinTime, formatGermanDate } from '@/lib/utils';

/** The next visit of each job, by job id. Undefined on a page that reads none: its lists keep the planned dates. */
export const NextVisitsContext = createContext<NextVisits | undefined>(undefined);

/** One day with its times, or the whole span of a visit over several days. */
function VisitDays({ visit: { date, endDate, startAt, endAt } }: { visit: NextJobVisit }) {
  const day = (value: string) => formatBerlin(value, 'weekdayDayMonth');
  if (date === endDate)
    return (
      <>
        <span>{day(date)}</span>
        {startAt && endAt && (
          <span>
            {formatBerlinTime(startAt)}–{formatBerlinTime(endAt)}
          </span>
        )}
      </>
    );
  // Without the weekday a timed end fits the date column of the table.
  return (
    <>
      <span>{startAt ? formatBerlin(startAt, 'dayMonthTime') : day(date)} –</span>
      <span>{endAt ? formatBerlin(endAt, 'dayMonthTime') : day(endDate)}</span>
    </>
  );
}

/**
 * When somebody comes next, else the job's planned date. A job with neither shows `empty`. A function its row
 * calls, not a component: a list would render one more for every job.
 */
export function jobDate({
  job,
  visit,
  before,
  empty,
}: {
  job: Pick<Job, 'plannedDate'>;
  /** From `NextVisitsContext`. */
  visit: NextJobVisit | undefined;
  before?: ReactNode;
  empty?: string;
}) {
  if (!visit && !job.plannedDate) return empty;
  return (
    <>
      {before}
      {visit ? (
        <span className="inline-flex flex-wrap gap-x-1 tabular-nums whitespace-nowrap text-foreground">
          <span className="sr-only">Nächster Einsatz</span>
          <VisitDays visit={visit} />
        </span>
      ) : (
        <span>{formatGermanDate(job.plannedDate, { empty: '' })}</span>
      )}
    </>
  );
}
