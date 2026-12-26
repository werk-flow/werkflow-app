import 'server-only';

import { getCachedOrganizationCalendar } from '@/lib/data/cached';
import { EMPLOYMENT_COLUMNS } from '@/lib/personnel/employment';
import { type EffectiveSchedule, toWorkSchedule, type WorkSchedule } from '@/lib/personnel/schedule';
import {
  type ApprovedAbsenceSpan,
  type DailyTarget,
  resolveDailyTarget,
  type ResolveDailyTargetInput,
} from '@/lib/personnel/targets';
import { toEmploymentCondition } from '@/lib/personnel/types';
import { loadActiveSicknessSpansByRecord } from '@/lib/sickness/server';
import type { AdminClient } from '@/lib/supabase/admin';
import { readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { loadApprovedVacationSpansByRecord } from '@/lib/vacation/server';
import { resolveEmployeeDailyTargets } from './period-daily-targets';
import { resolvePoliciesForPeriod } from './period-policies';
import { getDateRange, PERIOD_SOURCE_ROW_CAP, requirePeriodRows } from './period-sources';

type CurrentTargets = ReturnType<typeof resolveEmployeeDailyTargets> & {
  schedules: WorkSchedule[];
  /** A day under these Wochenpläne for a person who is employed and not absent; a school day still owes nothing. */
  plannedDay: (schedules: readonly EffectiveSchedule[], dateIso: string) => DailyTarget;
};

const plannedDayWith =
  (
    inputs: Pick<ResolveDailyTargetInput, 'conditions' | 'calendar' | 'absences'>,
  ): CurrentTargets['plannedDay'] =>
  (schedules, dateIso) =>
    resolveDailyTarget({
      ...inputs,
      dateIso,
      schedules,
      employment: { entryDate: null, exitDate: null, earlier: [] },
    });

/**
 * The daily targets of these people as a preparation of the days would compute
 * them now, by personnel record. A failed read throws.
 */
export async function readCurrentTargets(
  admin: AdminClient,
  orgId: string,
  period: { start: string; end: string },
  recordIds: readonly string[],
  school: Map<string, ApprovedAbsenceSpan[]>,
): Promise<Map<string, CurrentTargets>> {
  // The version histories read completely, as the preparation reads them
  // (period-sources.ts): PostgREST truncates a page silently.
  const [employees, schedules, conditions, calendar, vacations, sickness, policiesByEmployee] =
    await Promise.all([
      readInBatches(recordIds, (ids) =>
        admin
          .from('employee_records')
          .select(`id, ${EMPLOYMENT_COLUMNS}`)
          .eq('organization_id', orgId)
          .in('id', [...ids]),
      ).then(requirePeriodRows),
      readInBatches(recordIds, (ids) =>
        readCompleteRows(
          (from, to) =>
            admin
              .from('work_schedules')
              .select('*')
              .eq('organization_id', orgId)
              .in('employee_record_id', [...ids])
              .lte('valid_from', period.end)
              .order('id')
              .range(from, to),
          PERIOD_SOURCE_ROW_CAP,
        ),
      ).then(requirePeriodRows),
      readInBatches(recordIds, (ids) =>
        readCompleteRows(
          (from, to) =>
            admin
              .from('employment_conditions')
              .select('*')
              .eq('organization_id', orgId)
              .in('employee_record_id', [...ids])
              .lte('valid_from', period.end)
              .order('id')
              .range(from, to),
          PERIOD_SOURCE_ROW_CAP,
        ),
      ).then(requirePeriodRows),
      getCachedOrganizationCalendar(orgId),
      loadApprovedVacationSpansByRecord(orgId, period.start, period.end, recordIds),
      loadActiveSicknessSpansByRecord(orgId, period.start, period.end, recordIds),
      // The absence policies decide whether a vacation or sickness relieves a day's target.
      resolvePoliciesForPeriod(orgId, period.start, period.end, recordIds),
    ]);
  if (!vacations || !sickness) throw new Error('period_targets: absences');

  const shared = {
    sources: {
      schedules: schedules.data,
      conditions: conditions.data,
      vacations,
      sickness,
      school,
      calendar,
    },
    index: { dates: getDateRange(period.start, period.end) },
  };
  return new Map(
    employees.data.map((employee) => {
      const own = (row: { employee_record_id: string }) => row.employee_record_id === employee.id;
      return [
        employee.id,
        {
          ...resolveEmployeeDailyTargets(employee, policiesByEmployee.get(employee.id) ?? new Map(), shared),
          schedules: schedules.data.filter(own).map(toWorkSchedule),
          plannedDay: plannedDayWith({
            conditions: conditions.data.filter(own).map(toEmploymentCondition),
            calendar,
            absences: school.get(employee.id) ?? [],
          }),
        },
      ];
    }),
  );
}
