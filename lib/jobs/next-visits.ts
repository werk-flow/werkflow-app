import 'server-only';

import { addLocalDays, formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { logReadErrors } from '@/lib/data/read-request-cache';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import type { JobVisit } from './visit-schedule';

/** The visit a job row shows: its first and last day, and the times of a timed visit. */
export type NextJobVisit = Pick<JobVisit, 'date' | 'startAt' | 'endAt'> & { endDate: string };

/**
 * The next scheduled visit of each job, by job id. A visit under way still counts: the crew is on site,
 * so the row must not name the one after it. The caller has established a manager's right to read the
 * jobs. Null after a logged failed read, so a caller never shows "no visit" for it.
 */
export async function readNextVisits(
  admin: AdminClient,
  orgId: string,
  jobIds: readonly string[],
): Promise<Record<string, NextJobVisit> | null> {
  // One look at the clock: at midnight two could end an all-day visit and a timed one on different days.
  const now = new Date();
  const today = formatBerlinLocalDate(now);
  const visits = await readInBatches(jobIds, (ids) =>
    readCompleteRows(
      (from, to) =>
        admin
          .from('planning_occurrences')
          .select('job_id, start_at, end_at, start_date, end_date_exclusive')
          .eq('organization_id', orgId)
          .in('job_id', [...ids])
          .eq('status', 'scheduled')
          .or(`end_at.gt.${now.toISOString()},end_date_exclusive.gt.${today}`)
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (visits.error) {
    logReadErrors('readNextVisits: read failed', visits.error);
    return null;
  }
  const next: Record<string, NextJobVisit> = {};
  for (const row of visits.data) {
    const { job_id: jobId, start_at: startAt, end_at: endAt } = row;
    const date = startAt ? formatBerlinLocalDate(startAt) : row.start_date;
    if (!jobId || !date) continue;
    const lastDay = row.end_date_exclusive ? addLocalDays(row.end_date_exclusive, -1) : date;
    const visit = { date, endDate: endAt ? formatBerlinLocalDate(endAt) : lastDay, startAt, endAt };
    const known = next[jobId];
    if (!known || startsBefore(visit, known)) next[jobId] = visit;
  }
  return next;
}

/** On one day an all-day visit comes first: it covers the timed one. */
function startsBefore(left: NextJobVisit, right: NextJobVisit): boolean {
  if (left.date !== right.date) return left.date < right.date;
  if (!left.startAt || !right.startAt) return !left.startAt;
  return Date.parse(left.startAt) < Date.parse(right.startAt);
}
