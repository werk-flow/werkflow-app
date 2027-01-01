// Rule test: a period finding names its real cause (werk-flow/werkflow-planning#47, #48).
import { describe, expect, test } from 'bun:test';

import { EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
import { type PeriodDailyTarget, resolveEmployeeDailyTargets } from './period-daily-targets';
import { employeeSetupGaps } from './period-results';
import type { EmployeePeriodCalculation, TimeAccountPolicy, TimeActivityInterval } from './types';

const { pushEmployeeFindings } = await import('./period-findings');
const { getDateRange, hashPayload } = await import('./period-sources');

const EMPLOYEE = {
  id: 'b1f0c3a2-0000-4000-8000-000000000001',
  user_id: null,
  entry_date: null,
  exit_date: null,
  employee_earlier_employments: [],
};
const DATES = getDateRange('2026-09-01', '2026-09-30');

function targets(source: PeriodDailyTarget['source']): Map<string, PeriodDailyTarget> {
  return new Map(
    DATES.map((date) => [
      date,
      {
        localDate: date,
        targetMinutes: 510,
        source,
        vacationMinutes: 0,
        sicknessMinutes: 0,
        schoolMinutes: 0,
        absence: null,
      },
    ]),
  );
}

/** The placeholder the preparation stores for a person it cannot calculate. */
const UNCALCULATED: EmployeePeriodCalculation = {
  employeeRecordId: EMPLOYEE.id,
  periodStart: '2026-09-01',
  periodEnd: '2026-09-30',
  policyId: '',
  policyVersion: 0,
  activityBuckets: [],
  supplementBuckets: [],
  targetMinutes: 0,
  sourceMinutes: 0,
  creditedMinutes: 0,
  vacationMinutes: 0,
  sicknessMinutes: 0,
  accountEventMinutes: 0,
  periodDeltaMinutes: 0,
  overtimeCandidateMinutes: 0,
  previousBalanceMinutes: 0,
  closingBalanceMinutes: 0,
  hasAuthoritativeTargets: false,
};

function findingsFor(input: {
  setup: { hasCompletePolicy: boolean; hasAccount: boolean };
  targetsByDate: Map<string, PeriodDailyTarget>;
  intervals?: TimeActivityInterval[];
  calculation?: EmployeePeriodCalculation;
  policy?: TimeAccountPolicy;
}): Array<Record<string, unknown>> {
  const findingPayload: Array<Record<string, unknown>> = [];
  pushEmployeeFindings({
    employee: EMPLOYEE,
    setupGaps: employeeSetupGaps(input.setup),
    policiesByDate: new Map(DATES.map((date) => [date, input.policy ?? null])),
    calculation: input.calculation ?? UNCALCULATED,
    intervals: input.intervals ?? [],
    targetsByDate: input.targetsByDate,
    shared: {
      startInstant: '2026-08-31T22:00:00.000Z',
      endInstant: '2026-09-30T22:00:00.000Z',
      sources: { sessions: [], correctionRequests: [], correctionRevisions: [] },
      index: { dates: DATES, entriesByEmployee: new Map(), pendingByEmployee: new Map() },
      payloads: { findingPayload },
    },
  });
  return findingPayload;
}

function kinds(findings: Array<Record<string, unknown>>): unknown[] {
  return findings.map((finding) => finding.finding_kind);
}

describe('period setup findings', () => {
  test('a person with a valid Wochenplan and a missing policy gets no missing_schedule', () => {
    expect(
      kinds(
        findingsFor({
          setup: { hasCompletePolicy: false, hasAccount: true },
          targetsByDate: targets('schedule'),
        }),
      ),
    ).toEqual(['missing_policy']);
  });

  test('a person with a valid Wochenplan and a missing account gets no missing_schedule', () => {
    expect(
      kinds(
        findingsFor({
          setup: { hasCompletePolicy: true, hasAccount: false },
          targetsByDate: targets('schedule'),
        }),
      ),
    ).toEqual(['missing_opening_balance']);
  });

  test('a missing Wochenplan is still named next to the setup gaps', () => {
    expect(
      kinds(
        findingsFor({
          setup: { hasCompletePolicy: false, hasAccount: false },
          targetsByDate: targets('default'),
        }),
      ),
    ).toEqual(['missing_policy', 'missing_opening_balance', 'missing_schedule']);
    expect(
      kinds(
        findingsFor({
          setup: { hasCompletePolicy: true, hasAccount: true },
          targetsByDate: targets('employment_condition'),
        }),
      ),
    ).toEqual(['missing_schedule']);
  });
});

describe('Zeit ohne Zuordnung', () => {
  test('names the day, the minutes and each entry, so the decision is not blind', () => {
    const interval = (startedAt: string, endedAt: string): TimeActivityInterval => ({
      sourceId: `segment:${startedAt}`,
      startedAt,
      endedAt,
      activityKind: 'work',
      allocationKind: 'unallocated',
    });
    const [finding] = findingsFor({
      setup: { hasCompletePolicy: true, hasAccount: true },
      targetsByDate: targets('schedule'),
      // Out of order on purpose: the explanation lists the entries by time.
      intervals: [
        interval('2026-09-08T13:00:00.000Z', '2026-09-08T13:30:00.000Z'),
        interval('2026-09-07T06:00:00.000Z', '2026-09-07T07:15:00.000Z'),
      ],
    });
    expect(finding?.finding_kind).toBe('unallocated_time');
    expect(finding?.explanation).toEqual({
      count: 2,
      minutes: 105,
      entries: [
        {
          date: '2026-09-07',
          startedAt: '2026-09-07T06:00:00.000Z',
          endedAt: '2026-09-07T07:15:00.000Z',
          activityKind: 'work',
          minutes: 75,
        },
        {
          date: '2026-09-08',
          startedAt: '2026-09-08T13:00:00.000Z',
          endedAt: '2026-09-08T13:30:00.000Z',
          activityKind: 'work',
          minutes: 30,
        },
      ],
    });
  });
});

describe('recorded work on a day of absence', () => {
  // Monday, 7 September to Sunday, 13 September 2026; Wednesday is a closure day.
  const week = getDateRange('2026-09-07', '2026-09-13');
  const conflictIn = (type: 'vacation' | 'sickness' | null, creditedMinutes = 60) => {
    const spans = [{ startDate: '2026-09-07', endDate: '2026-09-13', dayPortion: 'full' as const }];
    const absent = (kind: 'vacation' | 'sickness') =>
      new Map(kind === type ? [[EMPLOYEE.id, spans.map((span) => ({ ...span, type: kind }))]] : []);
    const { dailyTargets } = resolveEmployeeDailyTargets(EMPLOYEE, new Map(), {
      sources: {
        schedules: [],
        conditions: [],
        vacations: absent('vacation'),
        sickness: absent('sickness'),
        school: new Map(),
        calendar: { ...EMPTY_HOLIDAY_CALENDAR, closureDays: [{ closureDate: '2026-09-09', label: null }] },
      },
      index: { dates: week },
    });
    return findingsFor({
      setup: { hasCompletePolicy: true, hasAccount: true },
      targetsByDate: new Map(dailyTargets.map((day) => [day.localDate, { ...day, source: 'schedule' }])),
      calculation: {
        ...UNCALCULATED,
        activityBuckets: ['2026-09-09', '2026-09-08', '2026-09-12'].map((localDate) => ({
          localDate,
          activityKind: 'work',
          sourceSeconds: 3_600,
          sourceMinutes: 60,
          creditedSeconds: creditedMinutes * 60,
          creditedMinutes,
          roundingDeltaSeconds: 0,
          percentage: 100,
          sourceIds: [],
        })),
      },
    });
  };

  test.each(['vacation', 'sickness'] as const)(
    'during a %s is named on a closure day too, and not on a free Saturday',
    (type) => {
      const dates = ['2026-09-08', '2026-09-09'];
      expect(conflictIn(type)).toEqual([
        {
          employee_record_id: EMPLOYEE.id,
          local_date: null,
          finding_kind: 'absence_conflict',
          severity: 'approval_required',
          // The fingerprint an approval of this finding already carries.
          source_fingerprint: hashPayload({ employee: EMPLOYEE.id, dates }),
          explanation: { dates },
        },
      ]);
    },
  );

  test('is no conflict without an absence or without credited time', () => {
    expect(conflictIn(null)).toEqual([]);
    expect(conflictIn('vacation', 0)).toEqual([]);
  });
});

describe('a short rest', () => {
  const policy: TimeAccountPolicy = {
    id: 'policy',
    version: 1,
    effectiveFrom: '2026-01-01',
    creditRules: [],
    supplementRules: [],
    nightWindow: null,
    vacationTreatment: 'paid',
    sicknessTreatment: 'paid',
    warningRules: [
      { warningKind: 'rest_duration', enabled: true, severity: 'informational', thresholdMinutes: 660 },
    ],
  };
  /** The days the warning names for work at these Berlin times (UTC+2 in September). */
  const shortRestDays = (...work: Array<[from: string, to: string, kind?: 'break']>): unknown => {
    const bucketDates = ['2026-09-07', '2026-09-08'];
    const findings = findingsFor({
      setup: { hasCompletePolicy: true, hasAccount: true },
      targetsByDate: targets('schedule'),
      policy,
      intervals: work.map(
        ([from, to, kind]): TimeActivityInterval => ({
          sourceId: from,
          startedAt: new Date(`${from}:00+02:00`).toISOString(),
          endedAt: new Date(`${to}:00+02:00`).toISOString(),
          activityKind: kind ?? 'work',
          allocationKind: 'internal',
        }),
      ),
      calculation: {
        ...UNCALCULATED,
        activityBuckets: bucketDates.map((localDate) => ({
          localDate,
          activityKind: 'work',
          sourceSeconds: 3_600,
          sourceMinutes: 60,
          creditedSeconds: 3_600,
          creditedMinutes: 60,
          roundingDeltaSeconds: 0,
          percentage: 100,
          sourceIds: [],
        })),
      },
    });
    return findings.find((finding) => finding.finding_kind === 'rest_duration')?.explanation;
  };

  test.each(['2026-09-07T23:59', '2026-09-08T00:00'])(
    'is named on the next morning after a shift that ends at %s',
    (end) => {
      expect(shortRestDays(['2026-09-07T16:00', end], ['2026-09-08T06:00', '2026-09-08T12:00'])).toEqual({
        dates: ['2026-09-08'],
      });
    },
  );

  test('is not found inside a night shift, which the clock splits at 00:00', () => {
    expect(
      shortRestDays(['2026-09-07T20:00', '2026-09-08T00:00'], ['2026-09-08T00:00', '2026-09-08T04:00']),
    ).toBeUndefined();
  });

  test.each([
    ['2026-09-08T00:00', '2026-09-08T00:30'],
    ['2026-09-07T23:45', '2026-09-08T00:15'],
  ])('is not found in a night shift with a break from %s to %s', (from, to) => {
    expect(
      shortRestDays(['2026-09-07T20:00', from], [from, to, 'break'], [to, '2026-09-08T04:00']),
    ).toBeUndefined();
  });

  test('starts with the end of work, not with the end of a break after it', () => {
    expect(
      shortRestDays(
        ['2026-09-07T12:00', '2026-09-07T20:00'],
        ['2026-09-07T20:00', '2026-09-07T20:30', 'break'],
        ['2026-09-08T07:00', '2026-09-08T12:00'],
      ),
    ).toBeUndefined();
  });

  test('is not found after a shift to 00:00 with 11 hours of rest', () => {
    expect(
      shortRestDays(['2026-09-07T16:00', '2026-09-08T00:00'], ['2026-09-08T11:00', '2026-09-08T15:00']),
    ).toBeUndefined();
  });
});
