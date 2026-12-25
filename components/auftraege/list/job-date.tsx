'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { NextJobVisit } from '@/lib/jobs/next-visits';
import type { Job } from '@/lib/jobs/types';
import { formatBerlin, formatBerlinTime, formatGermanDate } from '@/lib/utils';

/** The next visit of each job, by job id, from a page that reads them. Without it a row shows its planned date. */
export const NextVisitsContext = createContext<Readonly<Record<string, NextJobVisit>>>({});

/** When somebody comes next, else the job's planned date. A job with neither shows `empty`. */
export function JobDate({
  job,
  before,
  empty,
}: {
  job: Pick<Job, 'id' | 'plannedDate'>;
  before?: ReactNode;
  empty?: string;
}) {
  const visit = useContext(NextVisitsContext)[job.id];
  if (!visit && !job.plannedDate) return empty;
  return (
    <>
      {before}
      {visit ? (
        <span className="inline-flex flex-wrap gap-x-1 tabular-nums whitespace-nowrap text-foreground">
          <span className="sr-only">Nächster Einsatz</span>
          <span>{formatBerlin(visit.date, 'weekdayDayMonth')}</span>
          {visit.startAt && visit.endAt && (
            <span>
              {formatBerlinTime(visit.startAt)}–{formatBerlinTime(visit.endAt)}
            </span>
          )}
        </span>
      ) : (
        <span>{formatGermanDate(job.plannedDate, { empty: '' })}</span>
      )}
    </>
  );
}
