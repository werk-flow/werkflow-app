import { describe, expect, test } from 'bun:test';
import { EMPTY_HOLIDAY_CALENDAR, resolveDailyTargets } from '@/lib/personnel/targets';
import {
  calculateEmployeePeriod,
  daysWithoutScheduleRequirement,
  roundSecondsToMinutes,
} from './calculation';
import type { TimeAccountPolicy } from './types';

const policy: TimeAccountPolicy = {
  id: 'policy-1',
  version: 1,
  effectiveFrom: '2026-10-01',
  vacationTreatment: 'paid',
  sicknessTreatment: 'paid',
  warningRules: [],
  nightWindow: { start: '22:00', end: '06:00' },
  creditRules: [
    { activityKind: 'work', percentage: 100 },
    { activityKind: 'break', percentage: 0 },
    { activityKind: 'internal_activity', percentage: 100 },
    { activityKind: 'callout', percentage: 100 },
    {
      activityKind: 'travel',
      travelRoute: 'site_to_site',
      travelRole: 'driver',
      percentage: 50,
    },
    { activityKind: 'standby', standbyContext: 'remote', percentage: 50 },
  ],
  supplementRules: [
    {
      supplementKind: 'night',
      enabled: true,
      eligibleActivityKinds: ['work', 'callout'],
    },
    {
      supplementKind: 'sunday',
      enabled: true,
      eligibleActivityKinds: ['work', 'callout'],
    },
    {
      supplementKind: 'public_holiday',
      enabled: true,
      eligibleActivityKinds: ['work'],
    },
  ],
};

describe('P1-23 time-account calculation', () => {
  test('an unplanned exit day needs a plan, and so does the part of a shift after the exit', () => {
    const targets = resolveDailyTargets(['2027-02-16', '2027-02-17', '2027-02-18', '2027-02-19'], {
      employment: { entryDate: null, exitDate: '2027-02-17', earlier: [] },
      schedules: [],
      conditions: [],
      calendar: EMPTY_HOLIDAY_CALENDAR,
    });
    expect([...daysWithoutScheduleRequirement(targets, [])]).toEqual(['2027-02-18', '2027-02-19']);
    const overnight = {
      sourceId: 'overnight',
      activityKind: 'work' as const,
      startedAt: '2027-02-17T22:00:00Z',
      endedAt: '2027-02-17T23:15:00Z',
    };
    expect([...daysWithoutScheduleRequirement(targets, [overnight])]).toEqual(['2027-02-19']);
  });

  test('rounds one aggregate bucket once and exposes the delta', () => {
    expect(roundSecondsToMinutes(89)).toEqual({
      minutes: 1,
      roundingDeltaSeconds: -29,
    });
    expect(roundSecondsToMinutes(90)).toEqual({
      minutes: 2,
      roundingDeltaSeconds: 30,
    });
  });

  test('keeps short segments together before applying 50 percent and rounding', () => {
    const result = calculateEmployeePeriod({
      employeeRecordId: 'employee-1',
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      accountOpenedOn: '2026-10-01',
      previousBalanceMinutes: 30,
      policy,
      standbyRules: [],
      publicHolidayDates: new Set(),
      dailyTargets: [
        {
          localDate: '2026-10-05',
          targetMinutes: 60,
          source: 'schedule',
          vacationMinutes: 0,
          sicknessMinutes: 0,
          schoolMinutes: 0,
        },
      ],
      accountEvents: [],
      activityIntervals: [
        {
          sourceId: 'a',
          activityKind: 'travel',
          travelRoute: 'site_to_site',
          travelRole: 'driver',
          startedAt: '2026-10-05T08:00:00.000Z',
          endedAt: '2026-10-05T08:00:40.000Z',
        },
        {
          sourceId: 'b',
          activityKind: 'travel',
          travelRoute: 'site_to_site',
          travelRole: 'driver',
          startedAt: '2026-10-05T08:01:00.000Z',
          endedAt: '2026-10-05T08:01:40.000Z',
        },
      ],
    });
    expect(result.activityBuckets).toHaveLength(1);
    expect(result.activityBuckets[0]).toMatchObject({
      sourceSeconds: 80,
      sourceMinutes: 1,
      creditedSeconds: 40,
      creditedMinutes: 1,
      roundingDeltaSeconds: 20,
      percentage: 50,
    });
    expect(result.closingBalanceMinutes).toBe(-29);
  });

  test('applies a mid-month policy version on its Berlin effective date', () => {
    const zeroCreditPolicy: TimeAccountPolicy = {
      ...policy,
      id: 'policy-2',
      version: 2,
      effectiveFrom: '2026-10-15',
      creditRules: policy.creditRules.map((rule) => ({
        ...rule,
        percentage: 0,
      })),
    };
    const result = calculateEmployeePeriod({
      employeeRecordId: 'employee-1',
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      accountOpenedOn: '2026-10-01',
      previousBalanceMinutes: 0,
      policy: zeroCreditPolicy,
      policyByDate: new Map([
        ['2026-10-14', policy],
        ['2026-10-15', zeroCreditPolicy],
      ]),
      standbyRules: [],
      publicHolidayDates: new Set(),
      dailyTargets: [],
      accountEvents: [],
      activityIntervals: [
        {
          sourceId: 'before-version',
          activityKind: 'work',
          startedAt: '2026-10-14T08:00:00.000Z',
          endedAt: '2026-10-14T09:00:00.000Z',
        },
        {
          sourceId: 'after-version',
          activityKind: 'work',
          startedAt: '2026-10-15T08:00:00.000Z',
          endedAt: '2026-10-15T09:00:00.000Z',
        },
      ],
    });

    expect(
      result.activityBuckets.map((bucket) => [bucket.localDate, bucket.percentage, bucket.creditedMinutes]),
    ).toEqual([
      ['2026-10-14', 100, 60],
      ['2026-10-15', 0, 0],
    ]);
  });

  test('splits Berlin days and allows overlapping night, Sunday and holiday classifications', () => {
    const result = calculateEmployeePeriod({
      employeeRecordId: 'employee-1',
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      accountOpenedOn: '2026-10-01',
      previousBalanceMinutes: 0,
      policy,
      standbyRules: [],
      publicHolidayDates: new Set(['2026-10-04']),
      dailyTargets: [
        {
          localDate: '2026-10-03',
          targetMinutes: 0,
          source: 'schedule',
          vacationMinutes: 0,
          sicknessMinutes: 0,
          schoolMinutes: 0,
        },
        {
          localDate: '2026-10-04',
          targetMinutes: 0,
          source: 'schedule',
          vacationMinutes: 0,
          sicknessMinutes: 0,
          schoolMinutes: 0,
        },
      ],
      accountEvents: [],
      activityIntervals: [
        {
          sourceId: 'overnight',
          activityKind: 'work',
          startedAt: '2026-10-03T21:30:00.000Z',
          endedAt: '2026-10-04T01:30:00.000Z',
        },
      ],
    });
    expect(result.activityBuckets.map((bucket) => [bucket.localDate, bucket.creditedMinutes])).toEqual([
      ['2026-10-03', 30],
      ['2026-10-04', 210],
    ]);
    expect(
      result.supplementBuckets.map((bucket) => [bucket.localDate, bucket.supplementKind, bucket.minutes]),
    ).toEqual([
      ['2026-10-03', 'night', 30],
      ['2026-10-04', 'night', 210],
      ['2026-10-04', 'public_holiday', 210],
      ['2026-10-04', 'sunday', 210],
    ]);
  });

  test('marks fallback targets non-authoritative and keeps absence minutes separate', () => {
    const result = calculateEmployeePeriod({
      employeeRecordId: 'employee-1',
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      accountOpenedOn: '2026-10-01',
      previousBalanceMinutes: 10,
      policy,
      standbyRules: [],
      publicHolidayDates: new Set(),
      activityIntervals: [],
      dailyTargets: [
        {
          localDate: '2026-10-06',
          targetMinutes: 0,
          source: 'default',
          vacationMinutes: 480,
          sicknessMinutes: 0,
          schoolMinutes: 0,
        },
      ],
      accountEvents: [
        {
          id: 'adjustment',
          kind: 'manual_adjustment',
          effectiveDate: '2026-10-06',
          minutes: 15,
        },
      ],
    });
    expect(result.hasAuthoritativeTargets).toBeFalse();
    expect(result.vacationMinutes).toBe(480);
    expect(result.accountEventMinutes).toBe(15);
    expect(result.closingBalanceMinutes).toBe(25);
  });

  describe('counts an account only from its opening date', () => {
    const planned = (localDate: string) => ({
      localDate,
      targetMinutes: 480,
      source: 'schedule' as const,
      vacationMinutes: 0,
      sicknessMinutes: 0,
      schoolMinutes: 0,
    });
    const work = (sourceId: string, startedAt: string, endedAt: string) => ({
      sourceId,
      activityKind: 'work' as const,
      startedAt,
      endedAt,
    });
    const october = (accountOpenedOn: string) =>
      calculateEmployeePeriod({
        employeeRecordId: 'employee-1',
        periodStart: '2026-10-01',
        periodEnd: '2026-10-31',
        accountOpenedOn,
        previousBalanceMinutes: 0,
        policy,
        standbyRules: [],
        publicHolidayDates: new Set(),
        dailyTargets: ['2026-10-01', '2026-10-15', '2026-10-16', '2026-10-31'].map(planned),
        accountEvents: [
          { id: 'opening', kind: 'opening_balance', effectiveDate: accountOpenedOn, minutes: 120 },
        ],
        activityIntervals: [
          work('first-day', '2026-10-01T06:00:00.000Z', '2026-10-01T15:00:00.000Z'),
          // 22:00 on the 15th to 06:00 on the 16th in Berlin: two hours before midnight, six after.
          work('overnight', '2026-10-15T20:00:00.000Z', '2026-10-16T04:00:00.000Z'),
          work('last-day', '2026-10-31T06:00:00.000Z', '2026-10-31T16:00:00.000Z'),
        ],
      });

    test.each([
      ['the day before the month', '2026-09-30', 540 + 120 + 360 + 600 - 4 * 480],
      ['the first day', '2026-10-01', 540 + 120 + 360 + 600 - 4 * 480],
      ['the second day', '2026-10-02', 120 + 360 + 600 - 3 * 480],
      // A shift over midnight counts from midnight on, on the day its minutes are credited to.
      ['the day a shift ends on', '2026-10-16', 360 + 600 - 2 * 480],
      ['the last day', '2026-10-31', 600 - 480],
    ])('%s', (_day, accountOpenedOn, change) => {
      const result = october(accountOpenedOn);
      expect(result).toMatchObject({
        overtimeCandidateMinutes: Math.max(0, change),
        targetMinutes: 4 * 480,
        creditedMinutes: 540 + 120 + 360 + 600,
      });
      expect(result.closingBalanceMinutes - result.accountEventMinutes).toBe(change);
    });
  });

  test('excludes interval slices outside the requested period', () => {
    const result = calculateEmployeePeriod({
      employeeRecordId: 'employee-1',
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      accountOpenedOn: '2026-10-01',
      previousBalanceMinutes: 0,
      policy,
      standbyRules: [],
      publicHolidayDates: new Set(),
      dailyTargets: [
        {
          localDate: '2026-10-01',
          targetMinutes: 0,
          source: 'schedule',
          vacationMinutes: 0,
          sicknessMinutes: 0,
          schoolMinutes: 0,
        },
      ],
      accountEvents: [],
      activityIntervals: [
        {
          sourceId: 'boundary',
          activityKind: 'work',
          startedAt: '2026-09-30T20:00:00.000Z',
          endedAt: '2026-10-01T02:00:00.000Z',
        },
      ],
    });
    expect(result.activityBuckets.map((bucket) => bucket.localDate)).toEqual(['2026-10-01']);
    expect(result.creditedMinutes).toBe(240);
  });

  test('credits standby by the standby rule of each day, never by the policy’s standby weight', () => {
    // The policy weights remote standby with 50 percent; the organization's rule decides instead.
    const standbyDay = (sourceId: string, day: string, standbyContext: 'on_site' | 'remote') => ({
      sourceId,
      activityKind: 'standby' as const,
      standbyContext,
      startedAt: `${day}T16:00:00.000Z`,
      endedAt: `${day}T19:00:00.000Z`,
    });
    const credited = (standbyRules: Parameters<typeof calculateEmployeePeriod>[0]['standbyRules']) =>
      calculateEmployeePeriod({
        employeeRecordId: 'employee-1',
        periodStart: '2026-10-01',
        periodEnd: '2026-10-31',
        accountOpenedOn: '2026-10-01',
        previousBalanceMinutes: 0,
        policy,
        standbyRules,
        publicHolidayDates: new Set(),
        dailyTargets: [],
        accountEvents: [],
        activityIntervals: [
          standbyDay('remote-before', '2026-10-05', 'remote'),
          standbyDay('remote-after', '2026-10-12', 'remote'),
          standbyDay('on-site-after', '2026-10-13', 'on_site'),
        ],
      }).activityBuckets.map((bucket) => [bucket.localDate, bucket.percentage, bucket.creditedMinutes]);

    // No switch: nothing but standby on site counts.
    expect(credited([])).toEqual([
      ['2026-10-05', 0, 0],
      ['2026-10-12', 0, 0],
      ['2026-10-13', 100, 180],
    ]);
    // Counted until 10 October, not from then on: each day follows the version in force on it.
    expect(
      credited([
        {
          effectiveFrom: '1970-01-01',
          countsAsWorkingTime: true,
          recordedAt: '2026-10-01T00:00:00.000Z',
          carriedOver: false,
        },
        {
          effectiveFrom: '2026-10-10',
          countsAsWorkingTime: false,
          recordedAt: '2026-10-09T00:00:00.000Z',
          carriedOver: false,
        },
      ]),
    ).toEqual([
      ['2026-10-05', 100, 180],
      ['2026-10-12', 0, 0],
      ['2026-10-13', 100, 180],
    ]);
  });

  test.each([100, 50] as const)(
    'keeps an older organization’s %i percent standby credit until its first switch, then follows the rule',
    (weight) => {
      const weighted: TimeAccountPolicy = {
        ...policy,
        creditRules: [
          ...policy.creditRules.filter((rule) => rule.activityKind !== 'standby'),
          { activityKind: 'standby', standbyContext: 'remote', percentage: weight },
        ],
      };
      // Carried over as „zählt“ (its weight is above 0); the Admin stops counting it from 12 October.
      const carriedOver = {
        effectiveFrom: '1970-01-01',
        countsAsWorkingTime: true,
        recordedAt: '2026-10-01T00:00:00.000Z',
        carriedOver: true,
      };
      const switchedOff = {
        effectiveFrom: '2026-10-12',
        countsAsWorkingTime: false,
        recordedAt: '2026-10-09T00:00:00.000Z',
        carriedOver: false,
      };
      const credited = (standbyRules: Parameters<typeof calculateEmployeePeriod>[0]['standbyRules']) =>
        calculateEmployeePeriod({
          employeeRecordId: 'employee-1',
          periodStart: '2026-10-01',
          periodEnd: '2026-10-31',
          accountOpenedOn: '2026-10-01',
          previousBalanceMinutes: 0,
          policy: weighted,
          standbyRules,
          publicHolidayDates: new Set(),
          dailyTargets: [],
          accountEvents: [],
          activityIntervals: ['2026-10-05', '2026-10-12'].map((day) => ({
            sourceId: `remote-${day}`,
            activityKind: 'standby' as const,
            standbyContext: 'remote' as const,
            startedAt: `${day}T16:00:00.000Z`,
            endedAt: `${day}T19:00:00.000Z`,
          })),
        }).activityBuckets.map((bucket) => [bucket.localDate, bucket.percentage, bucket.creditedMinutes]);

      // No switch yet: the open month's credit is the one its policy gave before the rule.
      expect(credited([carriedOver])).toEqual([
        ['2026-10-05', weight, (180 * weight) / 100],
        ['2026-10-12', weight, (180 * weight) / 100],
      ]);
      // From the switch's start date the rule decides; the days before keep the policy's credit.
      expect(credited([carriedOver, switchedOff])).toEqual([
        ['2026-10-05', weight, (180 * weight) / 100],
        ['2026-10-12', 0, 0],
      ]);
    },
  );
});
