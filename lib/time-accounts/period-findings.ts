import 'server-only';

// P1-23 period findings: the integrity, review and warning findings of one
// employee's period, pushed in the order prepare_time_period stores them.

import { addLocalDays, formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { employmentOf, type EmploymentRow, isEmployedBetween } from '@/lib/personnel/employment';
import { legacyBookingGaps } from '@/lib/time-accounts/legacy-projection';
import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import { hasScheduleTargets, roundSecondsToMinutes } from './calculation';
import type { PeriodDailyTarget } from './period-daily-targets';
import type { UncomputedResultCause } from './period-results';
import {
  findPendingCorrectionRequest,
  getBerlinInstant,
  hashPayload,
  type PeriodEmployee,
  type PeriodPolicies,
  type PeriodShared,
  type PeriodSources,
} from './period-sources';
import type { EmployeePeriodCalculation, TimeAccountPolicy, TimeActivityInterval } from './types';

// P1-23 intentionally fixes the break-warning threshold at six hours.
const BREAK_REQUIRED_ABOVE_MINUTES = 360;

/** The period facts the findings read: a narrow slice of the preparation's shared state. */
type FindingShared = Pick<PeriodShared, 'startInstant' | 'endInstant'> & {
  sources: Pick<PeriodSources, 'sessions' | 'correctionRequests' | 'correctionRevisions'>;
  index: Pick<PeriodShared['index'], 'dates' | 'entriesByEmployee' | 'pendingByEmployee'>;
  payloads: Pick<PeriodShared['payloads'], 'findingPayload'>;
};

type EmployeeFindingInput = {
  employee: Pick<PeriodEmployee, 'id' | 'user_id'> & EmploymentRow;
  /** The gaps that kept the month from being calculated (`employeeSetupGaps`). */
  setupGaps: readonly UncomputedResultCause[];
  policiesByDate: PeriodPolicies;
  calculation: EmployeePeriodCalculation;
  intervals: TimeActivityInterval[];
  targetsByDate: Map<string, PeriodDailyTarget>;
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

/** The intervals mix `+00:00` database text with `Z` ISO text: compare instants. */
const sortedByStart = (intervals: readonly TimeActivityInterval[]): TimeActivityInterval[] =>
  [...intervals].sort((left, right) => Date.parse(left.startedAt) - Date.parse(right.startedAt));

function pushEmployeeSourceIntegrityFindings(
  input: Pick<EmployeeFindingInput, 'employee' | 'shared'>,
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
  const { missingStart, missingEnd } = legacyBookingGaps(effectiveEmployeeEntries, input.shared);
  if (missingStart || missingEnd)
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
 * The recorded time a finding is about: each entry with its Berlin day,
 * start, end, activity and minutes, so the decision is not blind
 * (werk-flow/werkflow-planning#48). The page parses it with
 * `recordedTimeExplanationSchema`.
 */
function describeRecordedTime(intervals: readonly TimeActivityInterval[]): Record<string, unknown> {
  const entries = sortedByStart(intervals).map((interval) => ({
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

/** Blocks the close for an open correction of the period's time, whether the person is in the period or not. */
function pushPendingCorrectionFinding({
  employee,
  shared,
}: Pick<EmployeeFindingInput, 'employee' | 'shared'>): void {
  const pendingRequest = findPendingCorrectionRequest(employee.id, shared);
  if (pendingRequest)
    shared.payloads.findingPayload.push({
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
}

/** Blocks the close for entered time that waits for approval, with its days, whether the person is in the period or not. */
function pushPendingTimeFinding({
  employee,
  shared,
}: Pick<EmployeeFindingInput, 'employee' | 'shared'>): void {
  const pending = shared.index.pendingByEmployee.get(employee.id) ?? [];
  if (pending.length > 0)
    shared.payloads.findingPayload.push({
      employee_record_id: employee.id,
      local_date: null,
      finding_kind: 'pending_time',
      severity: 'close_blocked',
      source_fingerprint: hashPayload({
        employee: employee.id,
        kind: 'pending_time',
        entries: pending.map((entry) => entry.id),
      }),
      explanation: { dates: [...new Set(pending.map(entryBusinessDate))].sort() },
    });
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
      explanation: describeRecordedTime(unallocated),
    });
  pushPendingCorrectionFinding(input);
  pushPendingTimeFinding(input);
  const absenceConflictDates = calculation.activityBuckets
    .filter((bucket) => bucket.creditedMinutes > 0 && targetsByDate.get(bucket.localDate)?.absence)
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
  let workedUntil: number | null = null;
  // Work and the breaks that follow it without a gap: work that starts by then goes on, after no rest.
  let onDutyUntil = -Infinity;
  for (const interval of sortedIntervals) {
    const startedAt = Date.parse(interval.startedAt);
    const endedAt = Date.parse(interval.endedAt);
    const goesOn = startedAt <= onDutyUntil;
    if (interval.activityKind === 'break') {
      if (goesOn) onDutyUntil = Math.max(onDutyUntil, endedAt);
      continue;
    }
    if (workedUntil !== null && !goesOn) {
      // An end at 00:00 belongs to the day before.
      const previousDate = formatBerlinLocalDate(new Date(workedUntil - 1));
      const currentDate = formatBerlinLocalDate(interval.startedAt);
      const restMinutes = Math.floor((startedAt - workedUntil) / 60_000);
      if (previousDate !== currentDate)
        restMinutesByDate.set(
          currentDate,
          Math.min(restMinutesByDate.get(currentDate) ?? Infinity, restMinutes),
        );
    }
    workedUntil = Math.max(workedUntil ?? -Infinity, endedAt);
    onDutyUntil = Math.max(onDutyUntil, endedAt);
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

/**
 * Blocks the close for recorded time on a day outside the person's employment: such a day has no
 * target, so the time would all count as a plus, or not at all when the person is not in the period.
 * A date the record does not hold bounds nothing. Returns whether there is such time.
 */
function pushTimeOutsideEmploymentFinding(
  input: Pick<EmployeeFindingInput, 'employee' | 'intervals' | 'shared'>,
): boolean {
  const { employee, shared } = input;
  const recorded = partsInPeriod(input.intervals, shared).filter(
    ({ activityKind }) => activityKind !== 'break',
  );
  const employment = employmentOf(employee);
  // Days in a row read as one part. Only days of the period become instants: an exit date like
  // 9999-12-31 has no next day to convert.
  const spans: Array<{ start: string; endExclusive: string }> = [];
  for (const date of shared.index.dates) {
    if (isEmployedBetween(employment, date, date)) continue;
    const last = spans.at(-1);
    if (last?.endExclusive === date) last.endExclusive = addLocalDays(date, 1);
    else spans.push({ start: date, endExclusive: addLocalDays(date, 1) });
  }
  const outside = spans.flatMap(({ start, endExclusive }) =>
    partsInPeriod(recorded, {
      startInstant: getBerlinInstant(`${start}T00:00`),
      endInstant: getBerlinInstant(`${endExclusive}T00:00`),
    }),
  );
  if (outside.length === 0) return false;
  const explanation = describeRecordedTime(outside);
  shared.payloads.findingPayload.push({
    employee_record_id: employee.id,
    local_date: null,
    finding_kind: 'time_outside_employment',
    severity: 'close_blocked',
    source_fingerprint: hashPayload({ employee: employee.id, kind: 'time_outside_employment', explanation }),
    explanation,
  });
  return true;
}

/**
 * The findings of a person the period leaves out by today's entry and exit date: their recorded time
 * blocks, and so does an open correction or time that waits for approval. Without recorded time, a person
 * of the period's last close needs an approval to leave it; the finding gives no reason, because only
 * Admin and Büro may know of an absence.
 */
export function pushLeftOutEmployeeFindings(
  input: Pick<EmployeeFindingInput, 'employee' | 'intervals' | 'shared'> & { wasInLastClose: boolean },
): void {
  const { employee, shared } = input;
  pushEmployeeSourceIntegrityFindings(input, sortedByStart(input.intervals));
  if (!pushTimeOutsideEmploymentFinding(input) && input.wasInLastClose)
    shared.payloads.findingPayload.push({
      employee_record_id: employee.id,
      local_date: null,
      finding_kind: 'left_since_close',
      severity: 'approval_required',
      source_fingerprint: hashPayload({ employee: employee.id, kind: 'left_since_close' }),
      explanation: {},
    });
  pushPendingCorrectionFinding(input);
  pushPendingTimeFinding(input);
}

/** Pushes one employee's findings: integrity first, then review, then warnings. */
export function pushEmployeeFindings(input: EmployeeFindingInput): void {
  const sortedIntervals = sortedByStart(input.intervals);
  pushEmployeeSetupFindings(input);
  pushEmployeeSourceIntegrityFindings(input, sortedIntervals);
  pushTimeOutsideEmploymentFinding(input);
  pushEmployeeReviewFindings(input);
  pushEmployeeWarningFindings(input, sortedIntervals);
}
