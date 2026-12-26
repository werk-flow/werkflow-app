import type { NextJobVisit } from './next-visits';
import type { Job } from './types';

/** The next visit of each unfinished job, by job id. */
export type NextVisits = Readonly<Record<string, NextJobVisit>>;

export type ShownDays = { first: string; last: string };

/** The first and last day a job row shows: its next visit, else its planned date. Null when it shows none. */
export function shownDays(
  job: Pick<Job, 'id' | 'plannedDate'>,
  visits: NextVisits | undefined,
): ShownDays | null {
  const visit = visits?.[job.id];
  if (visit) return { first: visit.date, last: visit.endDate };
  return job.plannedDate ? { first: job.plannedDate, last: job.plannedDate } : null;
}
