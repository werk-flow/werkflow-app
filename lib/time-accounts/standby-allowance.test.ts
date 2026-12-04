import { describe, expect, test } from 'bun:test';
import {
  countStandbyAllowance,
  standbyAllowancePaysWithin,
  toStandbyAllowanceRules,
  type OnCallCoverage,
  type StandbyAllowanceRuleRow,
} from './standby-allowance';

// docs/features/time-tracking.md, „Bereitschaftspauschale“: who earns the
// Pauschale of a period, how often, and at which amount.

const MAX = 'employee-max';
const ERIKA = 'employee-erika';

const rule = (
  id: string,
  effectiveFrom: string,
  amountCents: number | null,
  unit: 'week' | 'shift' | null,
  recordedAt = `${effectiveFrom}T08:00:00Z`,
): StandbyAllowanceRuleRow => ({
  id,
  effective_from: effectiveFrom,
  amount_cents: amountCents,
  unit,
  recorded_at: recordedAt,
});

const shift = (shiftId: string, startsAt: string, endsAt: string, memberIds: string[]): OnCallCoverage => ({
  shiftId,
  startsAt,
  endsAt,
  memberIds,
});

const count = (rows: StandbyAllowanceRuleRow[], shifts: OnCallCoverage[], start: string, end: string) =>
  countStandbyAllowance({
    rules: toStandbyAllowanceRules(rows),
    shifts,
    periodStartDate: start,
    periodEndDate: end,
  });

const WEEKLY = [rule('weekly-100', '2026-01-01', 10_000, 'week')];

describe('per week', () => {
  test('a Friday-to-Friday rotation pays each person once per turn', () => {
    // Thursday 7 January 2027 12:00 falls in Max's turn, Thursday 14 January in Erika's.
    const shifts = [
      shift('max', '2027-01-01T11:00:00Z', '2027-01-08T11:00:00Z', [MAX]),
      shift('erika', '2027-01-08T11:00:00Z', '2027-01-15T11:00:00Z', [ERIKA]),
    ];
    expect(count(WEEKLY, shifts, '2027-01-01', '2027-01-31')).toEqual([
      {
        employeeRecordId: ERIKA,
        ruleId: 'weekly-100',
        unit: 'week',
        count: 1,
        amountPerUnitCents: 10_000,
        amountCents: 10_000,
      },
      {
        employeeRecordId: MAX,
        ruleId: 'weekly-100',
        unit: 'week',
        count: 1,
        amountPerUnitCents: 10_000,
        amountCents: 10_000,
      },
    ]);
  });

  test('a week across a month boundary counts once, in the month of its Thursday', () => {
    // Monday 29 March to Sunday 4 April 2027: its Thursday is 1 April.
    const acrossTheBoundary = [shift('max', '2027-03-29T06:00:00Z', '2027-04-05T06:00:00Z', [MAX])];
    expect(count(WEEKLY, acrossTheBoundary, '2027-03-01', '2027-03-31')).toEqual([]);
    expect(count(WEEKLY, acrossTheBoundary, '2027-04-01', '2027-04-30')).toMatchObject([
      { employeeRecordId: MAX, count: 1, amountCents: 10_000 },
    ]);
    // Monday 28 December 2026 to Sunday 3 January 2027: its Thursday is 31 December.
    const intoTheNewYear = [shift('erika', '2026-12-28T07:00:00Z', '2027-01-04T07:00:00Z', [ERIKA])];
    expect(count(WEEKLY, intoTheNewYear, '2026-12-01', '2026-12-31')).toMatchObject([
      { employeeRecordId: ERIKA, count: 1 },
    ]);
    expect(count(WEEKLY, intoTheNewYear, '2027-01-01', '2027-01-31')).toEqual([]);
  });

  test('the Thursday noon decides by Berlin time, the shift end excluded', () => {
    // Thursday 7 January 2027 12:00 Berlin is 11:00 UTC (winter time).
    const endsAtNoon = [shift('max', '2027-01-04T06:00:00Z', '2027-01-07T11:00:00Z', [MAX])];
    const startsAtNoon = [shift('erika', '2027-01-07T11:00:00Z', '2027-01-11T06:00:00Z', [ERIKA])];
    expect(count(WEEKLY, endsAtNoon, '2027-01-01', '2027-01-31')).toEqual([]);
    expect(count(WEEKLY, startsAtNoon, '2027-01-01', '2027-01-31')).toMatchObject([
      { employeeRecordId: ERIKA, count: 1 },
    ]);
    // Thursday 8 July 2027 12:00 Berlin is 10:00 UTC (summer time).
    const summer = [shift('max', '2027-07-08T09:30:00Z', '2027-07-08T10:30:00Z', [MAX])];
    expect(count(WEEKLY, summer, '2027-07-01', '2027-07-31')).toMatchObject([
      { employeeRecordId: MAX, count: 1 },
    ]);
    // A handover half a millisecond after noon, as the database stamps it: the outgoing person held noon.
    const handover = [
      shift('max', '2027-01-04T06:00:00+00:00', '2027-01-07T11:00:00.0005+00:00', [MAX]),
      shift('erika', '2027-01-07T11:00:00.0005+00:00', '2027-01-14T06:00:00+00:00', [ERIKA]),
    ];
    expect(count(WEEKLY, handover, '2027-01-01', '2027-01-31')).toMatchObject([
      { employeeRecordId: MAX, count: 1 },
    ]);
  });

  test('two shifts at the same Thursday pay a person once, and each person of a shift', () => {
    const shifts = [
      shift('heizung', '2027-01-04T06:00:00Z', '2027-01-11T06:00:00Z', [MAX, ERIKA]),
      shift('sanitaer', '2027-01-06T06:00:00Z', '2027-01-08T06:00:00Z', [MAX]),
    ];
    expect(count(WEEKLY, shifts, '2027-01-01', '2027-01-31')).toMatchObject([
      { employeeRecordId: ERIKA, count: 1 },
      { employeeRecordId: MAX, count: 1 },
    ]);
  });
});

describe('per shift', () => {
  const PER_SHIFT = [rule('shift-50', '2026-01-01', 5_000, 'shift')];

  test('a shift counts in the month of its Berlin start date, once per person', () => {
    const shifts = [
      // 31 January 2027 23:30 Berlin.
      shift('late-january', '2027-01-31T22:30:00Z', '2027-02-01T06:00:00Z', [MAX]),
      // 1 February 2027 00:30 Berlin.
      shift('early-february', '2027-01-31T23:30:00Z', '2027-02-01T06:00:00Z', [MAX, MAX]),
      shift('mid-january', '2027-01-15T06:00:00Z', '2027-01-16T06:00:00Z', [MAX, ERIKA]),
    ];
    expect(count(PER_SHIFT, shifts, '2027-01-01', '2027-01-31')).toEqual([
      {
        employeeRecordId: ERIKA,
        ruleId: 'shift-50',
        unit: 'shift',
        count: 1,
        amountPerUnitCents: 5_000,
        amountCents: 5_000,
      },
      {
        employeeRecordId: MAX,
        ruleId: 'shift-50',
        unit: 'shift',
        count: 2,
        amountPerUnitCents: 5_000,
        amountCents: 10_000,
      },
    ]);
    expect(count(PER_SHIFT, shifts, '2027-02-01', '2027-02-28')).toMatchObject([
      { employeeRecordId: MAX, count: 1, amountCents: 5_000 },
    ]);
  });
});

describe('the rule in force', () => {
  const january = [
    shift('w1', '2027-01-04T06:00:00Z', '2027-01-11T06:00:00Z', [MAX]),
    shift('w2', '2027-01-11T06:00:00Z', '2027-01-18T06:00:00Z', [MAX]),
    shift('w3', '2027-01-18T06:00:00Z', '2027-01-25T06:00:00Z', [MAX]),
  ];

  test('each week pays the amount of its Thursday, one row per amount', () => {
    const rows = [rule('a', '2026-12-01', 10_000, 'week'), rule('b', '2027-01-15', 12_550, 'week')];
    expect(count(rows, january, '2027-01-01', '2027-01-31')).toEqual([
      {
        employeeRecordId: MAX,
        ruleId: 'a',
        unit: 'week',
        count: 2,
        amountPerUnitCents: 10_000,
        amountCents: 20_000,
      },
      {
        employeeRecordId: MAX,
        ruleId: 'b',
        unit: 'week',
        count: 1,
        amountPerUnitCents: 12_550,
        amountCents: 12_550,
      },
    ]);
  });

  test('no rule, or a rule switched off, pays nothing', () => {
    expect(count([], january, '2027-01-01', '2027-01-31')).toEqual([]);
    const switchedOff = [rule('a', '2026-12-01', 10_000, 'week'), rule('off', '2027-01-01', null, null)];
    expect(count(switchedOff, january, '2027-01-01', '2027-01-31')).toEqual([]);
  });

  test('on the same start date the later recorded change wins', () => {
    const rows = [
      rule('later', '2027-01-01', 20_000, 'week', '2027-01-02T10:00:00.5Z'),
      rule('earlier', '2027-01-01', 10_000, 'week', '2027-01-02T10:00:00.25Z'),
    ];
    expect(count(rows, january, '2027-01-01', '2027-01-31')).toMatchObject([{ ruleId: 'later', count: 3 }]);
  });

  test('a switch from per week to per shift counts each unit only while it is in force', () => {
    const rows = [
      rule('weekly', '2026-12-01', 10_000, 'week'),
      rule('per-shift', '2027-01-15', 4_000, 'shift'),
    ];
    expect(count(rows, january, '2027-01-01', '2027-01-31')).toEqual([
      {
        employeeRecordId: MAX,
        ruleId: 'per-shift',
        unit: 'shift',
        count: 1,
        amountPerUnitCents: 4_000,
        amountCents: 4_000,
      },
      {
        employeeRecordId: MAX,
        ruleId: 'weekly',
        unit: 'week',
        count: 2,
        amountPerUnitCents: 10_000,
        amountCents: 20_000,
      },
    ]);
  });
});

describe('whether a Pauschale pays within a period', () => {
  const pays = (rows: StandbyAllowanceRuleRow[]) =>
    standbyAllowancePaysWithin(toStandbyAllowanceRules(rows), '2027-05-01', '2027-05-31');

  test('a rule in force on a date of the month pays; one replaced by its first day there does not', () => {
    expect(pays([rule('a', '2027-04-01', 10_000, 'week')])).toBe(true);
    expect(pays([rule('a', '2027-05-31', 10_000, 'week')])).toBe(true);
    expect(pays([rule('a', '2027-06-01', 10_000, 'week')])).toBe(false);
    expect(pays([rule('a', '2027-04-01', 10_000, 'week'), rule('off', '2027-05-01', null, null)])).toBe(
      false,
    );
    expect(
      pays([
        rule('a', '2027-05-15', 10_000, 'week', '2027-05-02T08:00:00Z'),
        rule('off', '2027-05-15', null, null, '2027-05-03T08:00:00Z'),
      ]),
    ).toBe(false);
    expect(pays([rule('a', '2027-04-01', 10_000, 'week'), rule('off', '2027-05-20', null, null)])).toBe(true);
  });
});
