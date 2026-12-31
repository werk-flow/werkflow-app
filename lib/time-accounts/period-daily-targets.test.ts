import { describe, expect, test } from 'bun:test';

import { type ApprovedAbsenceSpan, EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
import { resolveEmployeeDailyTargets } from './period-daily-targets';
import type { TimeAccountPolicy } from './types';

// werk-flow/werkflow-planning#79: the October period counted Friday 30.10.
// for a person who left on 29.10., so the closing Zeitkonto balance carried a
// target for a day after the exit.

const scheduleRow = {
  id: 'schedule-1',
  organization_id: 'org-1',
  employee_record_id: 'record-1',
  valid_from: '2026-01-01',
  monday_minutes: 360,
  tuesday_minutes: 360,
  wednesday_minutes: 360,
  thursday_minutes: 360,
  friday_minutes: 360,
  saturday_minutes: 0,
  sunday_minutes: 0,
  note: null,
  created_by: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

function periodTargets(exitDate: string | null) {
  return resolveEmployeeDailyTargets(
    { id: 'record-1', entry_date: null, exit_date: exitDate, employee_earlier_employments: [] },
    new Map(),
    {
      sources: {
        schedules: [scheduleRow],
        conditions: [],
        vacations: new Map(),
        sickness: new Map(),
        school: new Map(),
        calendar: EMPTY_HOLIDAY_CALENDAR,
      },
      // Thursday 29.10. and Friday 30.10.2026.
      index: { dates: ['2026-10-29', '2026-10-30'] },
    },
  );
}

describe('the period daily targets', () => {
  test('end at the exit date', () => {
    const { dailyTargets } = periodTargets('2026-10-29');
    expect(dailyTargets.map((day) => [day.localDate, day.targetMinutes])).toEqual([
      ['2026-10-29', 360],
      ['2026-10-30', 0],
    ]);
  });

  test('run through the period without an exit date', () => {
    const { dailyTargets } = periodTargets(null);
    expect(dailyTargets.map((day) => day.targetMinutes)).toEqual([360, 360]);
  });
});

describe('an absence over Christmas 2026', () => {
  // Wednesday 23.12. is a workday, Thursday 24.12. a closure day, Friday 25.12. a public holiday.
  const dates = ['2026-12-23', '2026-12-24', '2026-12-25'];
  type Absence = 'vacation' | 'sickness';
  type Portion = ApprovedAbsenceSpan['dayPortion'];

  function absentDays(
    type: Absence,
    dayPortion: Portion,
    treatment: TimeAccountPolicy['vacationTreatment'],
    schedule = scheduleRow,
  ) {
    const spans = dates.map((date) => ({ type, startDate: date, endDate: date, dayPortion }));
    const policy: TimeAccountPolicy = {
      id: 'policy-1',
      version: 1,
      effectiveFrom: '2026-01-01',
      creditRules: [],
      supplementRules: [],
      nightWindow: null,
      vacationTreatment: treatment,
      sicknessTreatment: treatment,
      warningRules: [],
    };
    return resolveEmployeeDailyTargets(
      { id: 'record-1', entry_date: null, exit_date: null, employee_earlier_employments: [] },
      new Map(dates.map((date) => [date, policy])),
      {
        sources: {
          schedules: [schedule],
          conditions: [],
          vacations: new Map(type === 'vacation' ? [['record-1', spans]] : []),
          sickness: new Map(type === 'sickness' ? [['record-1', spans]] : []),
          school: new Map(),
          calendar: {
            ...EMPTY_HOLIDAY_CALENDAR,
            holidayRegion: 'NW',
            closureDays: [{ closureDate: '2026-12-24', label: null }],
          },
        },
        index: { dates },
      },
    ).dailyTargets;
  }

  // [target, absence] of the workday: the absence takes the part of the plan it covers.
  test.each<[Absence, Portion, TimeAccountPolicy['vacationTreatment'], [number, number]]>([
    ['vacation', 'full', 'paid', [0, 360]],
    ['vacation', 'half_day', 'paid', [180, 180]],
    ['vacation', 'full', 'informational', [360, 360]],
    ['vacation', 'half_day', 'informational', [360, 180]],
    ['sickness', 'full', 'paid', [0, 360]],
    ['sickness', 'half_day', 'paid', [180, 180]],
    ['sickness', 'full', 'informational', [360, 360]],
    ['sickness', 'half_day', 'informational', [360, 180]],
  ])(
    '%s, %s, %s: takes minutes of the workday and none of a day off',
    (type, portion, treatment, [target, taken]) => {
      const other = type === 'vacation' ? 'sicknessMinutes' : 'vacationMinutes';
      expect(
        absentDays(type, portion, treatment).map((day) => [
          day.targetMinutes,
          day[`${type}Minutes`],
          day[other],
        ]),
      ).toEqual([
        [target, taken, 0],
        [0, 0, 0],
        [0, 0, 0],
      ]);
    },
  );

  test('half a day of a one-minute plan leaves the workday owed, so only the days off hold the absence', () => {
    const oneMinute = { ...scheduleRow, wednesday_minutes: 1, thursday_minutes: 1, friday_minutes: 1 };
    const days = absentDays('sickness', 'half_day', 'paid', oneMinute);
    expect(days.map((day) => [day.targetMinutes, day.sicknessMinutes, day.absence])).toEqual([
      [1, 0, null],
      [0, 0, 'sickness'],
      [0, 0, 'sickness'],
    ]);
  });
});
