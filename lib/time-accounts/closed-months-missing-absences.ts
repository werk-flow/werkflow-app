import 'server-only';

import { logReadFailure } from '@/lib/data/read-request-cache';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { requirePeriodRows } from './period-sources';

/**
 * The closed months that miss a saved absence change, each as its first day,
 * oldest first. `null`: the absence is saved, but the months could not be read.
 */
export type ClosedMonths = string[] | null;

/** Inclusive Berlin business dates; an open end is null. */
type AbsenceDays = { startDate: string; endDate: string | null };

/** The date Postgres sorts after every other, as text too: '9' < 'i'. */
const OPEN_END = 'infinity';

/**
 * Asks, once an absence change is committed, which closed months still count
 * its old or new days as before. The caller has authorized the change of this
 * person's absence. The absence is saved by now, so a failed read is logged and
 * answers null, and never fails the action.
 */
export async function readClosedMonthsMissing(
  organizationId: string,
  employeeRecordId: string,
  changedDays: readonly [AbsenceDays, ...AbsenceDays[]],
): Promise<ClosedMonths> {
  const spans = changedDays.map(({ startDate, endDate }) => ({
    first: startDate,
    last: endDate ?? OPEN_END,
  }));
  try {
    const admin = createSupabaseAdminClient();
    const { data } = await readCompleteRows(
      (from, to) =>
        admin
          .rpc('read_closed_months_missing_absences', {
            p_organization_id: organizationId,
            p_employee_record_ids: [employeeRecordId],
            p_first_date: spans.map((span) => span.first).reduce((a, b) => (a < b ? a : b)),
            p_last_date: spans.map((span) => span.last).reduce((a, b) => (a > b ? a : b)),
          })
          .range(from, to),
      LIST_ROW_CAP,
    ).then(requirePeriodRows);
    // The read spans the days between two ranges too; the change is not about those.
    return data
      .filter((month) =>
        month.differing_dates.some((date) => spans.some(({ first, last }) => first <= date && date <= last)),
      )
      .map((month) => month.period_start_date);
  } catch (error) {
    logReadFailure('Failed to read the closed months of a saved absence:', error);
    return null;
  }
}
