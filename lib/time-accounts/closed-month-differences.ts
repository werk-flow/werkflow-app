import 'server-only';

import { loadSchoolDaySpansByRecord } from '@/lib/personnel/school-day-server';
import type { DailyTarget } from '@/lib/personnel/targets';
import type { AdminClient } from '@/lib/supabase/admin';
import { readCompleteRows } from '@/lib/supabase/query-batches';
import { z } from '@/lib/zod';
import type { PeriodDailyTarget } from './period-daily-targets';
import { getDateRange, PERIOD_SOURCE_ROW_CAP, requirePeriodRows } from './period-sources';
import { readCurrentTargets } from './period-targets';
import { schedulesBefore } from './schedules-at-close';

/** A closed month as its first and last day. */
export type ClosedMonth = { start: string; end: string };

/** What changed for a person after a month was closed without it, in the order the page names it. */
const DIFFERENCE_CAUSES = ['absence', 'schedule', 'employment'] as const;
type DifferenceCause = (typeof DIFFERENCE_CAUSES)[number];

/** A person and, per cause, the days a closed month still counts as before, oldest first. */
export type MonthDifference = {
  employeeRecordId: string;
  causes: Array<{ cause: DifferenceCause; ranges: ClosedMonth[] }>;
};

const daysSchema = z.object({ start_date: z.iso.date(), end_date: z.iso.date().nullable() });
const correctedSchema = daysSchema.extend({ day_portion: z.string().optional() });
// Strict: a start that cannot be read must not pass for a change of the end alone.
const endSchema = z.strictObject({ end_date: z.iso.date().nullable() });

const reaches = (end: string | null, date: string): boolean => end === null || date <= end;
const includes = (days: z.infer<typeof daysSchema>, date: string): boolean =>
  days.start_date <= date && reaches(days.end_date, date);

/** Whether an entry about an absence or an employment date changed a day. */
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
        reaches(before.end_date, date) !== reaches(after.end_date, date),
  ),
]);

/** The test for the days an entry changed; every day when it does not say. */
function changedDayTest(change: unknown): (date: string) => boolean {
  const parsed = changeSchema.safeParse(change);
  return parsed.success ? parsed.data : () => true;
}

type LateChange = {
  month: ClosedMonth;
  employeeRecordId: string;
  cause: DifferenceCause;
  change: unknown;
};

async function readLateChanges(
  admin: AdminClient,
  organizationId: string,
  months: readonly ClosedMonth[],
): Promise<LateChange[]> {
  const { data } = await readCompleteRows(
    (from, to) =>
      admin
        .rpc('read_changes_after_close', { ...boundsOf(months), p_organization_id: organizationId })
        .range(from, to),
    PERIOD_SOURCE_ROW_CAP,
  ).then(requirePeriodRows);
  const asked = new Map(months.map((month) => [month.start, month]));
  return data.flatMap((row) => {
    const month = asked.get(row.period_start_date);
    const cause = DIFFERENCE_CAUSES.find((known) => known === row.cause);
    return month && cause
      ? [{ month, employeeRecordId: row.employee_record_id, cause, change: row.change }]
      : [];
  });
}

const boundsOf = (months: readonly ClosedMonth[]) => ({
  p_first_date: months.map(({ start }) => start).reduce((a, b) => (a < b ? a : b)),
  p_last_date: months.map(({ end }) => end).reduce((a, b) => (a > b ? a : b)),
});

/** The minutes of a day that an absence, a Wochenplan and the employment dates decide. */
type DayMinutes = { target: number; vacation: number; sickness: number };
const NOTHING: DayMinutes = { target: 0, vacation: 0, sickness: 0 };

const isEmpty = (day: DayMinutes): boolean => day.target + day.vacation + day.sickness === 0;
const isSame = (left: DayMinutes, right: DayMinutes): boolean =>
  left.target === right.target && left.vacation === right.vacation && left.sickness === right.sickness;

const monthKey = (start: string, employeeRecordId: string): string => `${start}:${employeeRecordId}`;

/** The days each closed month stored, by month and person; a person it left out is missing. */
async function readStoredDays(
  admin: AdminClient,
  organizationId: string,
  employeeRecordIds: string[],
  months: readonly ClosedMonth[],
): Promise<Map<string, Map<string, DayMinutes>>> {
  const { data } = await readCompleteRows(
    (from, to) =>
      admin
        .rpc('read_closed_month_days', {
          p_employee_record_ids: employeeRecordIds,
          ...boundsOf(months),
          p_organization_id: organizationId,
        })
        .range(from, to),
    PERIOD_SOURCE_ROW_CAP,
  ).then(requirePeriodRows);
  return new Map(
    data.map((row) => [
      monthKey(row.period_start_date, row.employee_record_id),
      new Map(
        row.days.map((date, index) => [
          date,
          {
            target: row.target_minutes[index] ?? 0,
            vacation: row.vacation_minutes[index] ?? 0,
            sickness: row.sickness_minutes[index] ?? 0,
          },
        ]),
      ),
    ]),
  );
}

type ComparedDay = {
  date: string;
  stored: DayMinutes;
  now: DayMinutes;
  causes: ReadonlySet<DifferenceCause>;
};

/** The days of a cause as ranges. A day nobody works, before and now, does not end a range. */
function rangesOf(days: readonly ComparedDay[], cause: DifferenceCause): ClosedMonth[] {
  const ranges: ClosedMonth[] = [];
  let open: ClosedMonth | null = null;
  for (const { date, stored, now, causes } of days) {
    if (causes.has(cause)) {
      if (open) open.end = date;
      else ranges.push((open = { start: date, end: date }));
    } else if (!isEmpty(stored) || !isEmpty(now)) open = null;
  }
  return ranges;
}

/** A day as a preparation would store it now, with its planned minutes. */
function dayToday(day: PeriodDailyTarget, resolved: DailyTarget | undefined) {
  const now: DayMinutes = {
    target: day.targetMinutes,
    vacation: day.vacationMinutes,
    sickness: day.sicknessMinutes,
  };
  const dayOff = resolved?.isHoliday || resolved?.isClosureDay;
  return {
    now,
    // A month closed before werk-flow/werkflow-planning#1535 holds the planned minutes of an absence
    // on a day off. The new rule alone changes no day, so a day that matches either one is unchanged.
    before1535: dayOff && day.absence ? { ...now, [day.absence]: resolved.baseTargetMinutes } : now,
    planned: resolved?.baseTargetMinutes,
    employed: !resolved?.outsideEmployment,
  };
}

/**
 * The people whose absences, Wochenplan or entry and exit dates no longer match a closed month, by
 * the month's first day; a month that matches is missing. The caller has authorized Admin or Büro:
 * the days tell more about a sickness than an approver may know. A day counts when its target or
 * absence would be computed differently now, and something changed on it that the month's current
 * close did not count. A failed read throws.
 */
export async function readMonthDifferences(
  admin: AdminClient,
  organizationId: string,
  months: readonly ClosedMonth[],
): Promise<Map<string, MonthDifference[]>> {
  if (months.length === 0) return new Map();
  const changes = await readLateChanges(admin, organizationId, months);
  if (changes.length === 0) return new Map();
  const employeeRecordIds = [...new Set(changes.map(({ employeeRecordId }) => employeeRecordId))];
  const touched = changes.map(({ month }) => month);
  const { p_first_date: start, p_last_date: end } = boundsOf(touched);
  const [storedByMonth, school] = await Promise.all([
    readStoredDays(admin, organizationId, employeeRecordIds, touched),
    loadSchoolDaySpansByRecord(organizationId, start, end, employeeRecordIds),
  ]);
  if (!school) throw new Error('closed_month_differences: school days');
  const targets = await readCurrentTargets(admin, organizationId, { start, end }, employeeRecordIds, school);
  const people = new Map(
    [...targets].map(([employeeRecordId, { resolvedTargets, dailyTargets, ...person }]) => [
      employeeRecordId,
      {
        ...person,
        days: new Map(
          dailyTargets.map((day, index) => [day.localDate, dayToday(day, resolvedTargets[index])]),
        ),
      },
    ]),
  );

  const differences = new Map<string, MonthDifference[]>();
  const byPerson = Map.groupBy(changes, (change) => monthKey(change.month.start, change.employeeRecordId));
  for (const [key, own] of byPerson) {
    const [first] = own;
    const person = first && people.get(first.employeeRecordId);
    if (!person) continue;
    const { month, employeeRecordId } = first;
    const storedDays = storedByMonth.get(key);
    // The month was prepared with the Wochenpläne from before its late changes; null when unknown.
    const plansThen = schedulesBefore(
      person.schedules,
      own.flatMap(({ cause, change }) => (cause === 'schedule' ? [change] : [])),
    );
    const dated = own.map(({ cause, change }) => ({ cause, changed: changedDayTest(change) }));
    const days = getDateRange(month.start, month.end).flatMap((date): ComparedDay[] => {
      const today = person.days.get(date);
      if (!today) return [];
      const stored = storedDays?.get(date) ?? NOTHING;
      if (isSame(stored, today.now) || isSame(stored, today.before1535))
        return [{ date, stored, now: today.now, causes: new Set() }];
      const then = plansThen && person.plannedDay(plansThen, date);
      const causes = DIFFERENCE_CAUSES.filter((cause) => {
        // Only the dates of the employment explain a day outside it, or a person the month left out.
        const counted = today.employed && storedDays !== undefined;
        if (cause === 'schedule') return counted && then?.baseTargetMinutes !== today.planned;
        // An absence stores its minutes. So a day that owed some and stored none did not count the
        // person; on any other day the person was employed before and is now.
        const explains =
          cause === 'employment' ? !counted || (isEmpty(stored) && then?.targetMinutes !== 0) : counted;
        return explains && dated.some((late) => late.cause === cause && late.changed(date));
      });
      return [{ date, stored, now: today.now, causes: new Set(causes) }];
    });
    const causes = DIFFERENCE_CAUSES.flatMap((cause) => {
      const ranges = rangesOf(days, cause);
      return ranges.length > 0 ? [{ cause, ranges }] : [];
    });
    if (causes.length > 0)
      differences.set(month.start, [...(differences.get(month.start) ?? []), { employeeRecordId, causes }]);
  }
  return differences;
}
