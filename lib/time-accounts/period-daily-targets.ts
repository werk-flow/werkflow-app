import { employmentOf, type EmploymentRow } from '@/lib/personnel/employment';
import { toEmploymentCondition } from '@/lib/personnel/types';
import { toWorkSchedule } from '@/lib/personnel/schedule';
import { resolveDailyTargets, type DailyTarget } from '@/lib/personnel/targets';
import type { PeriodEmployee, PeriodPolicies, PeriodShared } from './period-sources';
import type { DailyTargetInput } from './types';

// The period's daily targets per employee: the P1-04 target resolution over
// the period's dates, with the policy's absence treatment applied. A
// Berufsschule day has no treatment of its own: it is always credited with
// the day's normal target (owner decision, werk-flow/werkflow-planning#14).

/** A day's target, with the vacation or sickness on planned time: a day off keeps it without minutes. */
export type PeriodDailyTarget = DailyTargetInput & { absence: 'vacation' | 'sickness' | null };

/**
 * One employee's resolved targets for the period's dates, bounded by the
 * record's employments (werk-flow/werkflow-planning#79), and the
 * daily target rows the calculation reads.
 */
export function resolveEmployeeDailyTargets(
  employee: Pick<PeriodEmployee, 'id'> & EmploymentRow,
  policiesByDate: PeriodPolicies,
  shared: {
    sources: Pick<
      PeriodShared['sources'],
      'schedules' | 'conditions' | 'vacations' | 'sickness' | 'school' | 'calendar'
    >;
    index: Pick<PeriodShared['index'], 'dates'>;
  },
): { resolvedTargets: DailyTarget[]; dailyTargets: PeriodDailyTarget[] } {
  const { schedules, conditions, vacations, sickness, school, calendar } = shared.sources;
  const { dates } = shared.index;
  const employeeSchedules = (schedules ?? [])
    .filter((schedule) => schedule.employee_record_id === employee.id)
    .map(toWorkSchedule);
  const employeeConditions = (conditions ?? [])
    .filter((condition) => condition.employee_record_id === employee.id)
    .map(toEmploymentCondition);
  const absenceSpans = [
    ...(vacations.get(employee.id) ?? []),
    ...(sickness.get(employee.id) ?? []),
    ...(school.get(employee.id) ?? []),
  ];
  const resolvedTargets = resolveDailyTargets(dates, {
    schedules: employeeSchedules,
    conditions: employeeConditions,
    calendar,
    employment: employmentOf(employee),
    absences: absenceSpans,
  });
  // A school day relieves its target whatever absence keeps the attribution:
  // a vacation or sickness the policy counts as informational must not bring
  // the target back on it (werk-flow/werkflow-planning#165).
  const schoolSpans = school.get(employee.id) ?? [];
  const schoolDates = new Set(
    dates.filter((date) => schoolSpans.some((span) => span.startDate <= date && date <= span.endDate)),
  );
  const dailyTargets = resolvedTargets.map((target): PeriodDailyTarget => {
    const treatment =
      target.absence?.type === 'vacation'
        ? policiesByDate.get(target.date)?.vacationTreatment
        : target.absence?.type === 'sickness'
          ? policiesByDate.get(target.date)?.sicknessTreatment
          : undefined;
    const informational = target.absence !== null && treatment === 'informational';
    // On a holiday or closure day the day's own rule already removed the
    // target: an absence takes no minutes, a school day credits nothing more,
    // and an informational absence brings nothing back.
    const dayOff = target.isHoliday || target.isClosureDay;
    const absence =
      target.absence && target.absence.type !== 'school' && target.baseTargetMinutes > target.targetMinutes
        ? target.absence.type
        : null;
    const absenceMinutes = dayOff ? 0 : target.baseTargetMinutes - target.targetMinutes;
    const schoolDay = schoolDates.has(target.date) && !dayOff;
    const schoolMinutes =
      schoolDay && (target.absence?.type === 'school' || informational) ? target.baseTargetMinutes : 0;
    const targetMinutes =
      informational && !dayOff ? (schoolDay ? 0 : target.baseTargetMinutes) : target.targetMinutes;
    return {
      localDate: target.date,
      targetMinutes,
      source:
        target.source === 'schedule'
          ? 'schedule'
          : target.source === 'derived'
            ? 'employment_condition'
            : 'default',
      vacationMinutes: absence === 'vacation' ? absenceMinutes : 0,
      sicknessMinutes: absence === 'sickness' ? absenceMinutes : 0,
      schoolMinutes,
      absence,
    };
  });
  return { resolvedTargets, dailyTargets };
}
