import { formatBerlinTime } from '@/lib/utils';
import type { NextJobVisit } from './next-visits';
import type { Job } from './types';
import type { UnifiedListEntry } from './unified-list';

/** The next visit of each unfinished job, by job id. */
export type NextVisits = Readonly<Record<string, NextJobVisit>>;

/** On one day an all-day visit comes first: it covers the timed one. */
const visitOrder = (visit: NextJobVisit) =>
  visit.startAt ? `${visit.date} ${formatBerlinTime(visit.startAt)}` : visit.date;

/** The earliest next visit of a project's jobs. */
export function firstVisit(jobs: readonly Job[], visits: NextVisits | undefined): NextJobVisit | undefined {
  return jobs
    .flatMap((job) => visits?.[job.id] ?? [])
    .toSorted((a, b) => (visitOrder(a) < visitOrder(b) ? -1 : 1))[0];
}

/** What a work row shows as its date, as sortable text: the next visit, else the plan, else null. */
function shownDate(entry: UnifiedListEntry, visits: NextVisits | undefined): string | null {
  const visit = entry.type === 'project' ? firstVisit(entry.childJobs, visits) : visits?.[entry.job.id];
  if (visit) return visitOrder(visit);
  if (entry.type === 'project') return entry.project.plannedStartDate ?? entry.project.plannedEndDate;
  const { plannedDate, plannedTime } = entry.job;
  return plannedDate && plannedTime ? `${plannedDate} ${plannedTime}` : plannedDate;
}

/** By the date the rows show. Those without one stand last either way, and one day keeps its numbers in order. */
export function sortByShownDate(
  entries: readonly UnifiedListEntry[],
  direction: 'asc' | 'desc',
  visits: NextVisits | undefined,
): UnifiedListEntry[] {
  return entries
    .map((entry) => ({
      entry,
      date: shownDate(entry, visits),
      number: (entry.type === 'project' ? entry.project.projectNumber : entry.job.jobNumber) ?? '',
    }))
    .sort((a, b) => {
      if (a.date === b.date) return a.number.localeCompare(b.number, 'de', { numeric: true });
      if (a.date === null) return 1;
      if (b.date === null) return -1;
      return a.date < b.date === (direction === 'asc') ? -1 : 1;
    })
    .map(({ entry }) => entry);
}
