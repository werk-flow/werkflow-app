import 'server-only';

import { logReadFailure } from '@/lib/data/read-request-cache';
import { type AdminClient, createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { z } from '@/lib/zod';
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

type DaySpan = { first: string; last: string };

const spanIncludes = ({ first, last }: DaySpan, date: string): boolean => first <= date && date <= last;

/** Per person and closed month, the days whose stored result differs from the absences that count now. */
async function readDifferingDays(
  admin: AdminClient,
  organizationId: string,
  employeeRecordIds: string[],
  spans: readonly DaySpan[],
) {
  const { data } = await readCompleteRows(
    (from, to) =>
      admin
        .rpc('read_closed_months_missing_absences', {
          p_organization_id: organizationId,
          p_employee_record_ids: employeeRecordIds,
          p_first_date: spans.map((span) => span.first).reduce((a, b) => (a < b ? a : b)),
          p_last_date: spans.map((span) => span.last).reduce((a, b) => (a > b ? a : b)),
        })
        .range(from, to),
    LIST_ROW_CAP,
  ).then(requirePeriodRows);
  return data;
}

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
    const data = await readDifferingDays(
      createSupabaseAdminClient(),
      organizationId,
      [employeeRecordId],
      spans,
    );
    // The read spans the days between two ranges too; the change is not about those.
    return data
      .filter((month) => month.differing_dates.some((date) => spans.some((span) => spanIncludes(span, date))))
      .map((month) => month.period_start_date);
  } catch (error) {
    logReadFailure('Failed to read the closed months of a saved absence:', error);
    return null;
  }
}

/** A closed month as its first and last day. */
export type ClosedMonth = { start: string; end: string };

/** A person and the days on which a closed month still counts an absence as before, oldest first. */
export type AbsenceDifference = { employeeRecordId: string; dates: string[] };

const daysSchema = z.object({ start_date: z.iso.date(), end_date: z.iso.date().nullable() });
const correctedSchema = daysSchema.extend({ day_portion: z.string().optional() });
// Strict: a start that cannot be read must not pass for a change of the end alone.
const endSchema = z.strictObject({ end_date: z.iso.date().nullable() });

const includes = (days: z.infer<typeof daysSchema>, date: string): boolean =>
  spanIncludes({ first: days.start_date, last: days.end_date ?? OPEN_END }, date);

/** Whether an entry of the absence history changed a day. */
const changeSchema = z.union([
  daysSchema.transform((days) => (date: string) => includes(days, date)),
  z
    .object({ before: correctedSchema, after: correctedSchema })
    .transform(({ before, after }) => (date: string) => {
      // A correction leaves a day alone that it covers before and after with the same portion.
      const samePortion = before.day_portion !== undefined && before.day_portion === after.day_portion;
      return includes(before, date) !== includes(after, date) || (includes(after, date) && !samePortion);
    }),
  // Ending a report keeps its start, so only the days between the two ends change.
  z.object({ before: endSchema, after: endSchema }).transform(
    ({ before, after }) =>
      (date: string) =>
        date <= (before.end_date ?? OPEN_END) !== date <= (after.end_date ?? OPEN_END),
  ),
]);

/** The test for the days an entry changed; every day when it does not say. */
function changedDayTest(payload: unknown): (date: string) => boolean {
  const change = changeSchema.safeParse(payload);
  return change.success ? change.data : () => true;
}

/**
 * The people whose absences no longer match a closed month, by the month's first day; a month that
 * matches is missing. The caller has authorized Admin or Büro: the days tell more about a sickness
 * than an approver may know. A day counts only when an absence changed on it that the month's
 * current close did not count. The database names days it cannot tell apart, and those would stay
 * named after every new close. A failed read throws.
 */
export async function readAbsenceDifferences(
  admin: AdminClient,
  organizationId: string,
  months: readonly ClosedMonth[],
): Promise<Map<string, AbsenceDifference[]>> {
  if (months.length === 0) return new Map();
  const { data: changes } = await readCompleteRows(
    (from, to) =>
      admin
        .rpc('read_absence_changes_after_close', {
          p_organization_id: organizationId,
          p_first_date: months.map(({ start }) => start).reduce((a, b) => (a < b ? a : b)),
          p_last_date: months.map(({ end }) => end).reduce((a, b) => (a > b ? a : b)),
        })
        .range(from, to),
    LIST_ROW_CAP,
  ).then(requirePeriodRows);
  const asked = new Map(months.map(({ start, end }) => [start, { first: start, last: end }]));
  const candidates = changes.flatMap(({ period_start_date: month, employee_record_id, event_payload }) => {
    const span = asked.get(month);
    return span
      ? [{ ...span, month, employeeRecordId: employee_record_id, changed: changedDayTest(event_payload) }]
      : [];
  });
  if (candidates.length === 0) return new Map();
  const rows = await readDifferingDays(
    admin,
    organizationId,
    [...new Set(candidates.map(({ employeeRecordId }) => employeeRecordId))],
    candidates,
  );
  const differences = rows.flatMap((row) => {
    const entries = candidates.filter(
      (candidate) =>
        candidate.month === row.period_start_date && candidate.employeeRecordId === row.employee_record_id,
    );
    const dates = row.differing_dates.filter((date) => entries.some(({ changed }) => changed(date)));
    return dates.length > 0
      ? [{ month: row.period_start_date, employeeRecordId: row.employee_record_id, dates }]
      : [];
  });
  return new Map(
    [...Map.groupBy(differences, ({ month }) => month)].map(([month, people]) => [
      month,
      people.map(({ employeeRecordId, dates }) => ({ employeeRecordId, dates })),
    ]),
  );
}
