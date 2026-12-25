import 'server-only';

// P1-23 period findings: the integrity, review and warning findings of one
// employee's period, pushed in the order prepare_time_period stores them.

import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { hasUnclosedLegacySequence } from '@/lib/time-accounts/legacy-projection';
import { correctionDayOwner } from '@/lib/time-corrections/timeline-validation';
import { isTimeCorrectionSnapshot } from '@/lib/time-corrections/types';
import { hasScheduleTargets, roundSecondsToMinutes } from './calculation';
import type { UncomputedResultCause } from './period-results';
import {
  hashPayload,
  type PeriodEmployee,
  type PeriodPolicies,
  type PeriodShared,
  type PeriodSources,
} from './period-sources';
import type {
  DailyTargetInput,
  EmployeePeriodCalculation,
  TimeAccountPolicy,
  TimeActivityInterval,
} from './types';

// P1-23 intentionally fixes the break-warning threshold at six hours.
const BREAK_REQUIRED_ABOVE_MINUTES = 360;

/** The period facts the findings read: a narrow slice of the preparation's shared state. */
type FindingShared = Pick<PeriodShared, 'startInstant' | 'endInstant'> & {
  sources: Pick<PeriodSources, 'sessions' | 'correctionRequests' | 'correctionRevisions'>;
  index: Pick<PeriodShared['index'], 'dates' | 'entriesByEmployee'>;
  payloads: Pick<PeriodShared['payloads'], 'findingPayload'>;
};

type EmployeeFindingInput = {
  employee: Pick<PeriodEmployee, 'id' | 'user_id'>;
  /** The gaps that kept the month from being calculated (`employeeSetupGaps`). */
  setupGaps: readonly UncomputedResultCause[];
  policiesByDate: PeriodPolicies;
  calculation: EmployeePeriodCalculation;
  intervals: TimeActivityInterval[];
  targetsByDate: Map<string, DailyTargetInput>;
  shared: FindingShared;
};

// One blocking finding per setup gap, and `missing_schedule` from the
// schedule facts alone (werk-flow/werkflow-planning#47): a missing policy or
// account never claims that the Wochenplan is missing.
function pushEmployeeSetupFindings(input: EmployeeFindingInput): void {
  const { employee, setupGaps, policiesByDate, targetsByDate } = input;
  const { findingPayload } = input.shared.payloads;
  const { dates } = input.shared.index;
  if (setupGaps.includes('missing_policy'))
    findingPayload.push({
      employee_record_id: employee.id,
      local_date: null,
      finding_kind: 'missing_policy',
      severity: 'close_blocked',
      source_fingerprint: hashPayload({
        employee: employee.id,
        kind: 'missing_policy',
        dates: dates.filter((date) => !policiesByDate.get(date)),
      }),
      explanation: {
        dates: dates.filter((date) => !policiesByDate.get(date)),
      },
    });
  if (setupGaps.includes('missing_opening_balance'))
    findingPayload.push({
      employee_record_id: employee.id,
      local_date: null,
      finding_kind: 'missing_opening_balance',
      severity: 'close_blocked',
      source_fingerprint: hashPayload({
        employee: employee.id,
        kind: 'missing_account',
      }),
      explanation: {},
    });
  if (!hasScheduleTargets([...targetsByDate.values()]))
    findingPayload.push({
      employee_record_id: employee.id,
      local_date: null,
      finding_kind: 'missing_schedule',
      severity: 'close_blocked',
      source_fingerprint: hashPayload({
        employee: employee.id,
        kind: 'missing_schedule',
      }),
      explanation: {},
    });
}

function pushEmployeeSourceIntegrityFindings(
  input: EmployeeFindingInput,
  sortedIntervals: TimeActivityInterval[],
): void {
  const { employee } = input;
  const { findingPayload } = input.shared.payloads;
  const { sessions } = input.shared.sources;
  const { entriesByEmployee } = input.shared.index;
  const openSession = (sessions ?? []).find((session) => session.employee_record_id === employee.id);
  if (openSession)
    findingPayload.push({
      employee_record_id: employee.id,
      local_date: null,
      finding_kind: openSession.status === 'recovery_required' ? 'recovery_session' : 'open_session',
      severity: 'close_blocked',
      source_fingerprint: hashPayload(openSession),
      explanation: { startedAt: openSession.started_at },
    });
  const effectiveEmployeeEntries = entriesByEmployee.get(employee.id) ?? [];
  if (hasUnclosedLegacySequence(effectiveEmployeeEntries, input.shared.endInstant))
    findingPayload.push({
      employee_record_id: employee.id,
      local_date: null,
      finding_kind: 'missing_clock',
      severity: 'close_blocked',
      source_fingerprint: hashPayload({
        employee: employee.id,
        kind: 'missing_clock',
        entries: effectiveEmployeeEntries.map((entry) => entry.id),
      }),
      explanation: {},
    });
  const overlap = sortedIntervals.find(
    (interval, index) =>
      index > 0 && Date.parse(interval.startedAt) < Date.parse(sortedIntervals[index - 1]?.endedAt ?? ''),
  );
  if (overlap)
    findingPayload.push({
      employee_record_id: employee.id,
      local_date: null,
      finding_kind: 'overlap',
      severity: 'close_blocked',
      source_fingerprint: hashPayload({
        employee: employee.id,
        kind: 'overlap',
        sourceId: overlap.sourceId,
      }),
      explanation: { sourceId: overlap.sourceId },
    });
}

// A submitted or clarifying correction whose current revision changes time of
// the period: a recorded fact it replaces or a proposed one belongs to a day of
// the period. The period close guard repeats this rule in SQL
// (20271204110011_keep_a_month_open_for_every_pending_correction.sql).
function findPendingCorrectionRequest(
  employee: EmployeeFindingInput['employee'],
  shared: FindingShared,
): PeriodSources['correctionRequests'][number] | undefined {
  const { startInstant, endInstant } = shared;
  const { correctionRequests, correctionRevisions } = shared.sources;
  const pendingRequests = (correctionRequests ?? []).filter(
    (request) =>
      request.subject_employee_record_id === employee.id &&
      ['submitted', 'clarification_required'].includes(request.status),
  );
  // Merged snapshots mix `+00:00` database text with `Z` ISO text; compare
  // instants, not strings. Start inclusive, end exclusive.
  const periodStart = Date.parse(startInstant);
  const periodEnd = Date.parse(endInstant);
  return pendingRequests.find((request) => {
    const revision = (correctionRevisions ?? []).find(
      (item) => item.request_id === request.id && item.revision === request.current_revision,
    );
    if (!revision) return false;
    return [revision.before_snapshot, revision.proposed_snapshot].some(
      (snapshot) =>
        isTimeCorrectionSnapshot(snapshot) &&
        snapshot.facts.some((fact) => {
          const instant = correctionDayOwner(fact).getTime();
          return instant >= periodStart && instant < periodEnd;
        }),
    );
  });
}

/**
 * The part of each interval that lies in the period. The preparation reads one day before it, so
 * recorded time there, or over the first or last midnight, reaches the findings whole.
 */
function partsInPeriod(
  intervals: readonly TimeActivityInterval[],
  { startInstant, endInstant }: Pick<FindingShared, 'startInstant' | 'endInstant'>,
): TimeActivityInterval[] {
  return intervals.flatMap((interval) => {
    const startedAt =
      Date.parse(interval.startedAt) < Date.parse(startInstant) ? startInstant : interval.startedAt;
    const endedAt = Date.parse(interval.endedAt) > Date.parse(endInstant) ? endInstant : interval.endedAt;
    return Date.parse(startedAt) < Date.parse(endedAt) ? [{ ...interval, startedAt, endedAt }] : [];
  });
}

/**
 * What „Zeit ohne Zuordnung“ asks to approve: each entry with its Berlin day,
 * start, end, activity and minutes, so the decision is not blind
 * (werk-flow/werkflow-planning#48). The page parses it with
 * `unallocatedTimeExplanationSchema`.
 */
function describeUnallocatedTime(unallocated: readonly TimeActivityInterval[]): Record<string, unknown> {
  const entries = [...unallocated]
    .sort((left, right) => Date.parse(left.startedAt) - Date.parse(right.startedAt))
    .map((interval) => ({
      date: formatBerlinLocalDate(interval.startedAt),
      startedAt: interval.startedAt,
      endedAt: interval.endedAt,
      activityKind: interval.activityKind,
      minutes: roundSecondsToMinutes(
        Math.max(0, Date.parse(interval.endedAt) - Date.parse(interval.startedAt)) / 1000,
      ).minutes,
    }));
  return {
    count: entries.length,
    minutes: entries.reduce((sum, entry) => sum + entry.minutes, 0),
    entries,
  };
}

function pushEmployeeReviewFindings(input: EmployeeFindingInput): void {
  const { employee, calculation, intervals, targetsByDate } = input;
  const { findingPayload } = input.shared.payloads;
  const unallocated = partsInPeriod(intervals, input.shared).filter(
    (interval) =>
      interval.allocationKind === 'unallocated' &&
      !['break', 'standby', 'internal_activity'].includes(interval.activityKind),
  );
  if (unallocated.length > 0)
    findingPayload.push({
      employee_record_id: employee.id,
      local_date: null,
      finding_kind: 'unallocated_time',
      severity: 'approval_required',
      source_fingerprint: hashPayload({
        employee: employee.id,
        sources: unallocated.map((interval) => interval.sourceId).sort(),
      }),
      explanation: describeUnallocatedTime(unallocated),
    });
  const pendingRequest = findPendingCorrectionRequest(employee, input.shared);
  if (pendingRequest)
    findingPayload.push({
      employee_record_id: employee.id,
      local_date: null,
      finding_kind: 'pending_correction',
      severity: 'close_blocked',
      source_fingerprint: hashPayload({
        requestId: pendingRequest.id,
        revision: pendingRequest.current_revision,
      }),
      explanation: { requestId: pendingRequest.id },
    });
  const absenceConflictDates = calculation.activityBuckets
    .filter(
      (bucket) =>
        bucket.creditedMinutes > 0 &&
        (targetsByDate.get(bucket.localDate)?.vacationMinutes ?? 0) +
          (targetsByDate.get(bucket.localDate)?.sicknessMinutes ?? 0) >
          0,
    )
    .map((bucket) => bucket.localDate);
  if (absenceConflictDates.length > 0)
    findingPayload.push({
      employee_record_id: employee.id,
      local_date: null,
      finding_kind: 'absence_conflict',
      severity: 'approval_required',
      source_fingerprint: hashPayload({
        employee: employee.id,
        dates: [...new Set(absenceConflictDates)].sort(),
      }),
      explanation: { dates: [...new Set(absenceConflictDates)].sort() },
    });
}

type DailyWarningMinutes = {
  dailySourceMinutes: Map<string, number>;
  dailyBreakMinutes: Map<string, number>;
  restMinutesByDate: Map<string, number>;
};

function measureDailyWarningMinutes(
  calculation: EmployeePeriodCalculation,
  sortedIntervals: TimeActivityInterval[],
): DailyWarningMinutes {
  const dailySourceMinutes = new Map<string, number>();
  const dailyBreakMinutes = new Map<string, number>();
  for (const bucket of calculation.activityBuckets) {
    dailySourceMinutes.set(
      bucket.localDate,
      (dailySourceMinutes.get(bucket.localDate) ?? 0) + bucket.sourceMinutes,
    );
    if (bucket.activityKind === 'break')
      dailyBreakMinutes.set(
        bucket.localDate,
        (dailyBreakMinutes.get(bucket.localDate) ?? 0) + bucket.sourceMinutes,
      );
  }
  const restMinutesByDate = new Map<string, number>();
  const workedIntervals = sortedIntervals.filter((interval) => interval.activityKind !== 'break');
  for (const [index, current] of workedIntervals.entries()) {
    const previous = workedIntervals[index - 1];
    if (!previous) continue;
    const previousDate = formatBerlinLocalDate(previous.endedAt);
    const currentDate = formatBerlinLocalDate(current.startedAt);
    if (previousDate === currentDate) continue;
    const restMinutes = Math.max(
      0,
      Math.floor((new Date(current.startedAt).getTime() - new Date(previous.endedAt).getTime()) / 60_000),
    );
    restMinutesByDate.set(currentDate, Math.min(restMinutesByDate.get(currentDate) ?? Infinity, restMinutes));
  }
  return { dailySourceMinutes, dailyBreakMinutes, restMinutesByDate };
}

function isWarningDay(input: {
  localDate: string;
  warning: TimeAccountPolicy['warningRules'][number];
  calculation: EmployeePeriodCalculation;
  minutes: DailyWarningMinutes;
}): boolean {
  const { localDate, warning, calculation } = input;
  const { dailySourceMinutes, dailyBreakMinutes, restMinutesByDate } = input.minutes;
  const thresholdMinutes = warning.thresholdMinutes ?? 0;
  if (warning.warningKind === 'night_work')
    return calculation.supplementBuckets.some(
      (item) => item.localDate === localDate && item.supplementKind === 'night' && item.minutes > 0,
    );
  if (warning.warningKind === 'sunday_work')
    return calculation.supplementBuckets.some(
      (item) => item.localDate === localDate && item.supplementKind === 'sunday' && item.minutes > 0,
    );
  if (warning.warningKind === 'public_holiday_work')
    return calculation.supplementBuckets.some(
      (item) => item.localDate === localDate && item.supplementKind === 'public_holiday' && item.minutes > 0,
    );
  if (warning.warningKind === 'daily_duration')
    return (dailySourceMinutes.get(localDate) ?? 0) > thresholdMinutes;
  if (warning.warningKind === 'break_duration')
    return (
      (dailySourceMinutes.get(localDate) ?? 0) - (dailyBreakMinutes.get(localDate) ?? 0) >
        BREAK_REQUIRED_ABOVE_MINUTES && (dailyBreakMinutes.get(localDate) ?? 0) < thresholdMinutes
    );
  if (warning.warningKind === 'rest_duration')
    return (restMinutesByDate.get(localDate) ?? Infinity) < thresholdMinutes;
  return false;
}

function pushEmployeeWarningFindings(
  input: EmployeeFindingInput,
  sortedIntervals: TimeActivityInterval[],
): void {
  const { employee, policiesByDate, calculation } = input;
  const { findingPayload } = input.shared.payloads;
  const minutes = measureDailyWarningMinutes(calculation, sortedIntervals);
  const effectivePolicies = [
    ...new Map(
      [...policiesByDate.values()].flatMap((datedPolicy) =>
        datedPolicy ? [[datedPolicy.id, datedPolicy] as const] : [],
      ),
    ).values(),
  ];
  for (const effectivePolicy of effectivePolicies) {
    for (const warning of effectivePolicy.warningRules) {
      if (!warning.enabled) continue;
      const candidateDates = [...minutes.dailySourceMinutes.keys()].sort();
      const matchingDays = candidateDates.filter(
        (localDate) =>
          policiesByDate.get(localDate)?.id === effectivePolicy.id &&
          isWarningDay({ localDate, warning, calculation, minutes }),
      );
      if (matchingDays.length === 0) continue;
      findingPayload.push({
        employee_record_id: employee.id,
        local_date: null,
        finding_kind: warning.warningKind,
        severity: warning.severity,
        source_fingerprint: hashPayload({
          employee: employee.id,
          warning: warning.warningKind,
          dates: [...new Set(matchingDays)].sort(),
        }),
        explanation: { dates: [...new Set(matchingDays)].sort() },
      });
    }
  }
  if (calculation.overtimeCandidateMinutes > 0)
    findingPayload.push({
      employee_record_id: employee.id,
      local_date: null,
      finding_kind: 'positive_overtime',
      severity: 'approval_required',
      source_fingerprint: hashPayload({
        employee: employee.id,
        overtime: calculation.overtimeCandidateMinutes,
      }),
      explanation: { minutes: calculation.overtimeCandidateMinutes },
    });
}

/** Pushes one employee's findings: integrity first, then review, then warnings. */
export function pushEmployeeFindings(input: EmployeeFindingInput): void {
  // The intervals mix `+00:00` database text with `Z` ISO text: compare instants.
  const sortedIntervals = [...input.intervals].sort(
    (left, right) => Date.parse(left.startedAt) - Date.parse(right.startedAt),
  );
  pushEmployeeSetupFindings(input);
  pushEmployeeSourceIntegrityFindings(input, sortedIntervals);
  pushEmployeeReviewFindings(input);
  pushEmployeeWarningFindings(input, sortedIntervals);
}
