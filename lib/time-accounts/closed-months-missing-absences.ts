import 'server-only';

import { addLocalDays } from '@werkflow/domain/berlin';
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

/** A closed month: its first and last day, and when its current close was written. */
export type ClosedMonth = { start: string; end: string; closedAt: string };

/** A person and the days on which a closed month still counts an absence as before, oldest first. */
export type AbsenceDifference = { employeeRecordId: string; dates: string[] };

/**
 * An absence change and the close it waited for start in either order, and their time stamps are the
 * starts. The change waits for milliseconds, so a minute is ample.
 */
const CHANGE_BEFORE_CLOSE_MS = 60_000;

const daysSchema = z.object({ start_date: z.string(), end_date: z.string().nullable() });
const endSchema = z.object({ end_date: z.string().nullable() });
const changeSchema = z.union([
  daysSchema.transform((days) => [days]),
  z.object({ before: daysSchema, after: daysSchema }).transform(({ before, after }) => [before, after]),
  // Ending a report keeps its start, so only the days between the two ends change.
  z.object({ before: endSchema, after: endSchema }).transform(({ before, after }) => {
    const [first, last] = [before.end_date ?? OPEN_END, after.end_date ?? OPEN_END].sort();
    return first && first !== OPEN_END
      ? [{ start_date: addLocalDays(first, 1), end_date: last ?? null }]
      : [];
  }),
]);

/** The days an entry of the absence history changed; every day when it does not say. */
function changedSpans(payload: unknown): DaySpan[] {
  const change = changeSchema.safeParse(payload);
  if (!change.success) return [{ first: '0001-01-01', last: OPEN_END }];
  return change.data.map((days) => ({ first: days.start_date, last: days.end_date ?? OPEN_END }));
}

/** The changes since `since` that made an absence count, stop counting or count on other days. */
async function readAbsenceChanges(admin: AdminClient, organizationId: string, since: string) {
  const [sickness, vacation] = await Promise.all([
    readCompleteRows(
      (from, to) =>
        admin
          .from('sickness_report_events')
          .select('employee_record_id, event_payload, created_at')
          .eq('organization_id', organizationId)
          .in('event_type', ['reported', 'ended', 'corrected', 'cancelled'])
          .gte('created_at', since)
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('vacation_request_events')
          .select('employee_record_id, event_payload, created_at')
          .eq('organization_id', organizationId)
          .in('event_type', ['approved', 'cancelled'])
          .gte('created_at', since)
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ).then(requirePeriodRows),
  ]);
  return [...sickness.data, ...vacation.data].flatMap((event) =>
    changedSpans(event.event_payload).map((span) => ({
      ...span,
      employeeRecordId: event.employee_record_id,
      changedAt: Date.parse(event.created_at),
    })),
  );
}

/**
 * The people whose absences no longer match a closed month, by the month's first day; a month that
 * matches is missing. The caller has authorized Admin or Büro: the days tell more about a sickness
 * than an approver may know. A day counts only when an absence changed on it after the close. The
 * database names days it cannot tell apart, and those would stay named after every new close.
 * A failed read throws.
 */
export async function readAbsenceDifferences(
  admin: AdminClient,
  organizationId: string,
  months: readonly ClosedMonth[],
): Promise<Map<string, AbsenceDifference[]>> {
  const waited = months.map((month) => ({
    ...month,
    changedFrom: Date.parse(month.closedAt) - CHANGE_BEFORE_CLOSE_MS,
  }));
  if (waited.length === 0) return new Map();
  const since = new Date(Math.min(...waited.map(({ changedFrom }) => changedFrom))).toISOString();
  const changes = await readAbsenceChanges(admin, organizationId, since);
  const candidates = waited.flatMap(({ start, end, changedFrom }) =>
    changes.flatMap(({ first, last, employeeRecordId, changedAt }) =>
      changedAt >= changedFrom && first <= end && last >= start
        ? [
            {
              month: start,
              employeeRecordId,
              first: first > start ? first : start,
              last: last < end ? last : end,
            },
          ]
        : [],
    ),
  );
  if (candidates.length === 0) return new Map();
  const rows = await readDifferingDays(
    admin,
    organizationId,
    [...new Set(candidates.map(({ employeeRecordId }) => employeeRecordId))],
    candidates,
  );
  const differences = rows.flatMap((row) => {
    const changed = candidates.filter(
      (candidate) =>
        candidate.month === row.period_start_date && candidate.employeeRecordId === row.employee_record_id,
    );
    const dates = row.differing_dates.filter((date) => changed.some((span) => spanIncludes(span, date)));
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
