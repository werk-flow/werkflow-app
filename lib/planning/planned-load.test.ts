import { describe, expect, test } from 'bun:test';

import {
  type ApprovedAbsenceSpan,
  EMPTY_HOLIDAY_CALENDAR,
  type OrganizationHolidayCalendar,
  resolveDailyTarget,
} from '@/lib/personnel/targets';
import { evaluateProposedCapacity } from './planned-load';
import type { MaterializedOccurrence } from './types';

const VISIT_DATE = '2026-11-04';

const visitOn = (date: string): MaterializedOccurrence => ({
  originalStartLocal: `${date}T08:00`,
  timeKind: 'timed',
  startAt: `${date}T07:00:00.000Z`,
  endAt: `${date}T11:00:00.000Z`,
  startDate: null,
  endDateExclusive: null,
  dstResolution: 'exact',
});

function assessVisitFor(input: {
  exitDate: string | null;
  date?: string;
  accessEndDateByRecord?: ReadonlyMap<string, string>;
  calendar?: OrganizationHolidayCalendar;
  absences?: ApprovedAbsenceSpan[];
}) {
  const date = input.date ?? VISIT_DATE;
  const target = resolveDailyTarget({
    dateIso: date,
    schedules: [],
    conditions: [],
    calendar: input.calendar ?? EMPTY_HOLIDAY_CALENDAR,
    employment: { entryDate: '2020-01-01', exitDate: input.exitDate, earlier: [] },
    absences: input.absences ?? [],
  });
  return evaluateProposedCapacity({
    occurrences: [visitOn(date)],
    assignmentsFor: () => [{ employeeRecordId: 'erik', teamSourceId: null }],
    existingRows: [],
    excludedOccurrenceIds: new Set(),
    employeeRecordIds: ['erik'],
    uniqueDates: [date],
    targets: { targetByEmployeeDate: new Map([[`erik:${date}`, target]]), pendingVacation: [] },
    accessEndDateByRecord: input.accessEndDateByRecord ?? new Map(),
  });
}

describe('planned load of a visit', () => {
  test('a person planned after their exit gets the outside-employment conflict and nothing else', () => {
    const result = assessVisitFor({ exitDate: '2026-10-29' });
    expect(result.conflicts.map((conflict) => conflict.kind)).toEqual(['outside_employment']);
  });

  test('a person still employed on the visit date gets no employment conflict', () => {
    const result = assessVisitFor({ exitDate: '2026-11-30' });
    expect(result.conflicts.map((conflict) => conflict.kind)).not.toContain('outside_employment');
  });

  test('access that ended on or before the visit date warns; a later end does not', () => {
    const ended = assessVisitFor({
      exitDate: null,
      accessEndDateByRecord: new Map([['erik', VISIT_DATE]]),
    });
    const later = assessVisitFor({
      exitDate: null,
      accessEndDateByRecord: new Map([['erik', '2026-11-05']]),
    });
    expect(ended.conflicts.map((conflict) => conflict.kind)).toContain('access_ended');
    expect(later.conflicts.map((conflict) => conflict.kind)).not.toContain('access_ended');
  });
});

describe('a visit on a day nobody works', () => {
  const CHRISTMAS = '2026-12-25';
  const daysOff: [name: string, date: string, calendar: OrganizationHolidayCalendar][] = [
    ['a public holiday', CHRISTMAS, { ...EMPTY_HOLIDAY_CALENDAR, holidayRegion: 'BY' }],
    [
      'a closure day',
      VISIT_DATE,
      { ...EMPTY_HOLIDAY_CALENDAR, closureDays: [{ closureDate: VISIT_DATE, label: null }] },
    ],
  ];
  const absence = (type: ApprovedAbsenceSpan['type'], date: string): ApprovedAbsenceSpan[] => [
    { type, startDate: date, endDate: date, dayPortion: 'full' },
  ];

  test.each(daysOff)('%s is no approved absence', (_name, date, calendar) => {
    for (const absences of [[], absence('school', date)]) {
      const kinds = assessVisitFor({ exitDate: null, date, calendar, absences }).conflicts.map(
        ({ kind }) => kind,
      );
      expect(kinds).toContain('holiday_or_closure');
      expect(kinds).not.toContain('approved_absence');
    }
  });

  test.each(daysOff)('someone on leave over %s is still absent', (_name, date, calendar) => {
    for (const type of ['vacation', 'sickness'] as const) {
      const result = assessVisitFor({ exitDate: null, date, calendar, absences: absence(type, date) });
      const kinds = result.conflicts.map(({ kind }) => kind);
      expect(kinds).toContain('holiday_or_closure');
      expect(kinds).toContain('approved_absence');
    }
  });
});

describe('planned load of several visits in one write', () => {
  const target = resolveDailyTarget({
    dateIso: VISIT_DATE,
    schedules: [],
    conditions: [],
    calendar: EMPTY_HOLIDAY_CALENDAR,
    employment: { entryDate: '2020-01-01', exitDate: null, earlier: [] },
  });
  const at = (id: string, startAt: string, endAt: string): MaterializedOccurrence => ({
    ...visitOn(VISIT_DATE),
    originalStartLocal: id,
    startAt,
    endAt,
  });
  const assess = (occurrences: MaterializedOccurrence[]) =>
    evaluateProposedCapacity({
      occurrences,
      assignmentsFor: () => [{ employeeRecordId: 'erik', teamSourceId: null }],
      existingRows: [],
      excludedOccurrenceIds: new Set(),
      employeeRecordIds: ['erik'],
      uniqueDates: [VISIT_DATE],
      targets: { targetByEmployeeDate: new Map([[`erik:${VISIT_DATE}`, target]]), pendingVacation: [] },
      accessEndDateByRecord: new Map(),
    });

  test('two of them that overlap for one person are an overlap, though the day has room', () => {
    // 08:00–10:00 and 09:00–11:00 Berlin: four hours of an eight-hour day, one hour at once.
    const result = assess([
      at('a', '2026-11-04T07:00:00.000Z', '2026-11-04T09:00:00.000Z'),
      at('b', '2026-11-04T08:00:00.000Z', '2026-11-04T10:00:00.000Z'),
    ]);
    expect(result.conflicts.map((conflict) => conflict.kind)).toContain('overlap');
  });

  test('two of them one after the other are no overlap', () => {
    const result = assess([
      at('a', '2026-11-04T07:00:00.000Z', '2026-11-04T08:00:00.000Z'),
      at('b', '2026-11-04T08:00:00.000Z', '2026-11-04T09:00:00.000Z'),
    ]);
    expect(result.conflicts.map((conflict) => conflict.kind)).not.toContain('overlap');
  });
});
