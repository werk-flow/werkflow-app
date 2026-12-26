import { describe, expect, mock, test } from 'bun:test';
import type { InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';
import {
  LIVE_RECORD,
  LIVE_USER,
  type LiveTime,
  liveSession,
  olderTime,
} from '@/lib/testing/fixtures/live-session-corrections';
import { at } from '@/lib/testing/fixtures/live-time-arbitraries';
import { DAYS, prepareLiveTime } from '@/lib/testing/fixtures/live-time-period';
import { inOwnPeriodProcess, PERIOD_ORGANIZATION } from '@/lib/testing/fixtures/period-preparation-world';
import { correctionFact } from '@/lib/testing/time-correction-arbitraries';
import type { TimeEntry, TimeEntryType } from '@/lib/time-tracking/types';
import { z } from '@/lib/zod';

// docs/features/time-tracking.md, "Period close": recorded time outside a person's employment blocks
// the close, and nobody of the last close leaves a reopened month without an approval
// (werk-flow/werkflow-planning#1246). The period is Thursday 5 to Sunday 8 November 2026; `at`
// counts from Friday the 6th.

const ownProcess = inOwnPeriodProcess(import.meta.path);

type Employment = { entry: string | null; exit: string | null; lastDayBefore?: string };

const work = (from: number, until: number): LiveTime => ({
  segments: liveSession('shift', from, [
    { activity: { kind: 'work', allocationKind: 'unallocated', jobId: null }, until },
  ]),
  applications: [],
});
const NO_TIME: LiveTime = { segments: [], applications: [] };
const FRIDAY = work(at('08:00'), at('16:00'));
const COMEBACK: Employment = { entry: '2027-02-01', exit: null };

/** The person's dates of today, and the month's last close when it has one. */
const rowsOf = ({ entry, exit, lastDayBefore }: Employment, lastClose: string[] = []): InMemoryTables => {
  const organization_id = PERIOD_ORGANIZATION;
  return {
    employee_records: [
      {
        id: LIVE_RECORD,
        organization_id,
        user_id: 'user-0',
        entry_date: entry,
        exit_date: exit,
        employee_earlier_employments: lastDayBefore ? [{ first_day: null, last_day: lastDayBefore }] : [],
      },
      // A former employee without anything in the period.
      {
        id: 'record-former',
        organization_id,
        user_id: null,
        entry_date: '2020-01-01',
        exit_date: '2021-12-31',
        employee_earlier_employments: [],
      },
    ],
    time_periods: [
      {
        id: 'period',
        organization_id,
        period_start_date: DAYS.start,
        period_end_date: DAYS.end,
        current_close_version_id: lastClose.length > 0 ? 'close' : null,
      },
    ],
    time_period_close_versions: [{ id: 'close', organization_id, calculation_id: 'calculation' }],
    time_period_employee_results: lastClose.map((employee_record_id) => ({
      id: `result-${employee_record_id}`,
      organization_id,
      calculation_id: 'calculation',
      employee_record_id,
    })),
  };
};

/** The person's correction that proposes one entry on this day, counted from Friday the 6th. */
const correctionRows = (status: string, day: number): InMemoryTables => {
  const organization_id = PERIOD_ORGANIZATION;
  const added = correctionFact('added', 'clock_in', at('08:00', day), {
    userId: LIVE_USER,
    employeeRecordId: LIVE_RECORD,
  });
  return {
    time_correction_requests: [
      {
        id: 'request',
        organization_id,
        subject_employee_record_id: LIVE_RECORD,
        current_revision: 1,
        status,
      },
    ],
    time_correction_request_revisions: [
      {
        organization_id,
        request_id: 'request',
        revision: 1,
        before_snapshot: { schemaVersion: 1, facts: [] },
        proposed_snapshot: { schemaVersion: 1, facts: [added] },
      },
    ],
  };
};

const listedTime = z.object({ entries: z.array(z.object({ date: z.string(), minutes: z.number() })) });

/** Who is prepared, and the days and minutes or the bare name of each finding about the employment. */
async function prepare(time: LiveTime, employment: Employment, lastClose: string[] = []) {
  const { result } = await prepareLiveTime(time, DAYS, { rows: rowsOf(employment, lastClose) });
  const employmentFindings = result.findingPayload.filter(({ finding_kind: kind }) =>
    ['time_outside_employment', 'left_since_close'].includes(String(kind)),
  );
  return {
    people: result.employeePayload.map((person) => person.employee_record_id),
    findings: employmentFindings.map(({ finding_kind: kind, severity, employee_record_id, explanation }) => [
      kind,
      severity,
      employee_record_id,
      kind === 'left_since_close'
        ? explanation
        : listedTime.parse(explanation).entries.map(({ date, minutes }) => [date, minutes]),
    ]),
  };
}

const blocks = (...entries: Array<[string, number]>) => [
  'time_outside_employment',
  'close_blocked',
  LIVE_RECORD,
  entries,
];

if (ownProcess)
  describe('A period whose employment dates changed since', () => {
    test.each<[string, LiveTime, Employment, string[], unknown[][]]>([
      ['time inside the employment', FRIDAY, { entry: '2026-11-06', exit: '2026-11-06' }, [LIVE_RECORD], []],
      ['a person without entry and exit date', FRIDAY, { entry: null, exit: null }, [LIVE_RECORD], []],
      [
        'time from the first midnight of the entry day to the last one of the exit day',
        {
          ...NO_TIME,
          segments: [work(at('00:00', -1), at('08:00', -1)), work(at('16:00', 2), at('00:00', 3))].flatMap(
            ({ segments }, index) =>
              segments.map((segment) => ({ ...segment, id: `s-${index}`, sessionId: `s-${index}` })),
          ),
        },
        { entry: '2026-11-05', exit: '2026-11-08' },
        [LIVE_RECORD],
        [],
      ],
      ['an exit date without an end', FRIDAY, { entry: null, exit: '9999-12-31' }, [LIVE_RECORD], []],
      ['an entry in a mistyped year', FRIDAY, { entry: '0026-05-01', exit: null }, [LIVE_RECORD], []],
      [
        'an exit in a mistyped year',
        FRIDAY,
        { entry: null, exit: '0026-05-01' },
        [],
        [blocks(['2026-11-06', 480])],
      ],
      ['a comeback after the time', FRIDAY, COMEBACK, [], [blocks(['2026-11-06', 480])]],
      [
        'time before an exit that a later return kept',
        FRIDAY,
        { ...COMEBACK, lastDayBefore: '2026-11-06' },
        [LIVE_RECORD],
        [],
      ],
      [
        'time between an exit and a return in the same period',
        FRIDAY,
        { entry: '2026-11-07', exit: null, lastDayBefore: '2026-11-05' },
        [LIVE_RECORD],
        [blocks(['2026-11-06', 480])],
      ],
      [
        'a night shift from the last day before the exit into the days away',
        work(at('22:00'), at('02:00', 1)),
        { entry: '2026-11-08', exit: null, lastDayBefore: '2026-11-06' },
        [LIVE_RECORD],
        [blocks(['2026-11-07', 120])],
      ],
      [
        'a night shift into the return on the day after the exit',
        work(at('22:00'), at('02:00', 1)),
        { entry: '2026-11-07', exit: null, lastDayBefore: '2026-11-06' },
        [LIVE_RECORD],
        [],
      ],
      [
        'an exit before the time',
        FRIDAY,
        { entry: null, exit: '2026-10-31' },
        [],
        [blocks(['2026-11-06', 480])],
      ],
      [
        'an exit in the period before the time',
        FRIDAY,
        { entry: null, exit: '2026-11-05' },
        [LIVE_RECORD],
        [blocks(['2026-11-06', 480])],
      ],
      [
        'an entry in the period after the time',
        FRIDAY,
        { entry: '2026-11-07', exit: null },
        [LIVE_RECORD],
        [blocks(['2026-11-06', 480])],
      ],
      [
        'a night shift over the end of the last day',
        work(at('22:00'), at('02:00', 1)),
        { entry: null, exit: '2026-11-06' },
        [LIVE_RECORD],
        [blocks(['2026-11-07', 120])],
      ],
      [
        'a night shift into the entry day',
        work(at('22:00'), at('02:00', 1)),
        { entry: '2026-11-07', exit: null },
        [LIVE_RECORD],
        [blocks(['2026-11-06', 120])],
      ],
      [
        'a night shift into the period after the last day',
        work(at('22:00', -2), at('02:00', -1)),
        { entry: null, exit: '2026-11-04' },
        [],
        [blocks(['2026-11-05', 120])],
      ],
      [
        'time that ended before the period',
        work(at('08:00', -2), at('16:00', -2)),
        { entry: null, exit: '2026-11-03' },
        [],
        [],
      ],
    ])('%s', async (_name, time, employment, people, findings) => {
      expect(await prepare(time, employment)).toEqual({ people, findings });
    });

    test.each<[string, LiveTime]>([
      ['a shift', work(at('08:00', -2), at('16:00', -2))],
      ['a shift until the first midnight', work(at('16:00', -2), at('00:00', -1))],
      [
        'older time until the first midnight',
        {
          ...NO_TIME,
          older: olderTime([
            ['clock_in', at('16:00', -2)],
            ['clock_out', at('00:00', -1)],
          ]),
        },
      ],
    ])('%s on the last day of employment, the day before the period, finds nothing', async (_name, time) => {
      const { result } = await prepareLiveTime(time, DAYS, {
        rows: rowsOf({ entry: null, exit: '2026-11-04' }),
      });
      expect([result.employeePayload, result.findingPayload]).toEqual([[], []]);
    });

    test('an older start without its end blocks for a person outside the employment too', async () => {
      const { blocked } = await prepareLiveTime(
        { ...NO_TIME, older: olderTime([['clock_in', at('08:00')]]) },
        DAYS,
        { rows: rowsOf({ entry: null, exit: '2026-10-31' }) },
      );
      expect(blocked).toEqual(['missing_clock']);
    });

    test('a person of the last close without recorded time needs an approval to leave, and it names no reason', async () => {
      mock.module('@/lib/sickness/server', () => ({
        loadActiveSicknessSpansByRecord: async () =>
          new Map([
            [
              LIVE_RECORD,
              [{ type: 'sickness', startDate: '2026-11-05', endDate: '2026-11-06', dayPortion: 'full' }],
            ],
          ]),
      }));
      const leaves = ['left_since_close', 'approval_required', LIVE_RECORD, {}];
      expect(await prepare(NO_TIME, COMEBACK, [LIVE_RECORD])).toEqual({ people: [], findings: [leaves] });
      // Recorded time blocks instead; a person who still belongs to the month, or never did, gets nothing.
      expect((await prepare(FRIDAY, COMEBACK, [LIVE_RECORD])).findings).toEqual([
        blocks(['2026-11-06', 480]),
      ]);
      expect((await prepare(NO_TIME, { entry: null, exit: null }, [LIVE_RECORD])).findings).toEqual([]);
      expect((await prepare(NO_TIME, COMEBACK)).findings).toEqual([]);
    });

    // The last day before the break is Wednesday the 4th, the comeback Tuesday the 10th.
    test.each<[string, Employment, Array<[string, number]>]>([
      [
        'the days an exit and a return left between them',
        { entry: '2026-11-10', exit: null, lastDayBefore: '2026-11-04' },
        [['2026-10-01', 480]],
      ],
      [
        'the old entry date and 0 planned hours for its days',
        { entry: '2026-10-01', exit: null },
        [
          ['2026-10-01', 480],
          ['2026-11-05', 0],
          ['2026-11-10', 480],
        ],
      ],
    ])('a break in the employment inside the month closes with %s', async (_name, employment, plans) => {
      const weekdays = (minutes: number) => ({
        ...Object.fromEntries(
          ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((day) => [`${day}_minutes`, minutes]),
        ),
        saturday_minutes: 0,
        sunday_minutes: 0,
      });
      const { result, blocked } = await prepareLiveTime(
        work(at('08:00', -2), at('16:00', -2)),
        { start: '2026-11-03', end: '2026-11-11', endExclusive: '2026-11-12' },
        {
          rows: {
            ...rowsOf(employment, [LIVE_RECORD]),
            work_schedules: plans.map(([valid_from, minutes]) => ({
              id: `plan-${valid_from}`,
              organization_id: PERIOD_ORGANIZATION,
              employee_record_id: LIVE_RECORD,
              valid_from,
              ...weekdays(minutes),
            })),
          },
        },
      );
      expect(blocked).toEqual([]);
      expect(result.dailyPayload.map((day) => [day.local_date, day.target_minutes])).toEqual([
        ['2026-11-03', 480],
        ['2026-11-04', 480],
        ['2026-11-05', 0],
        ['2026-11-06', 0],
        ['2026-11-07', 0],
        ['2026-11-08', 0],
        ['2026-11-09', 0],
        ['2026-11-10', 480],
        ['2026-11-11', 480],
      ]);
    });

    // Monday the 2nd to Friday the 6th sick, exit on that Friday, back on Monday the 16th.
    test('the sick days before an exit keep their minutes, and the result counts that employment', async () => {
      mock.module('@/lib/sickness/server', () => ({
        loadActiveSicknessSpansByRecord: async () =>
          new Map([
            [
              LIVE_RECORD,
              [{ type: 'sickness', startDate: '2026-11-02', endDate: '2026-11-06', dayPortion: 'full' }],
            ],
          ]),
      }));
      const month = { start: '2026-11-01', end: '2026-11-30', endExclusive: '2026-12-01' };
      const sickMinutes = async (employment: Employment) => {
        const { result } = await prepareLiveTime(NO_TIME, month, {
          rows: {
            ...rowsOf(employment),
            work_schedules: [
              {
                id: 'plan',
                organization_id: PERIOD_ORGANIZATION,
                employee_record_id: LIVE_RECORD,
                valid_from: '2026-10-01',
                ...Object.fromEntries(
                  ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((day) => [
                    `${day}_minutes`,
                    480,
                  ]),
                ),
                saturday_minutes: 0,
                sunday_minutes: 0,
              },
            ],
          },
        });
        return result.employeePayload.map((person) => [person.sickness_minutes, person.earlier_employments]);
      };
      expect(await sickMinutes({ entry: '2026-11-16', exit: null, lastDayBefore: '2026-11-06' })).toEqual([
        [5 * 480, 1],
      ]);
      // An earlier employment that ended before the month does not count, nor do its sick days.
      expect(await sickMinutes({ entry: '2026-11-16', exit: null, lastDayBefore: '2026-10-30' })).toEqual([
        [0, 0],
      ]);
    });

    test('an open correction blocks for a person outside the employment too, a decided one or one of another month does not', async () => {
      const findings = async (status: string, day: number, lastClose: string[]) => {
        const { result } = await prepareLiveTime(NO_TIME, DAYS, {
          rows: { ...rowsOf(COMEBACK, lastClose), ...correctionRows(status, day) },
        });
        return result.findingPayload.map(({ finding_kind, employee_record_id }) => [
          finding_kind,
          employee_record_id,
        ]);
      };
      const pending = ['pending_correction', LIVE_RECORD];
      const leaves = ['left_since_close', LIVE_RECORD];
      expect(await findings('submitted', 0, [LIVE_RECORD])).toEqual([leaves, pending]);
      expect(await findings('submitted', 0, [])).toEqual([pending]);
      expect(await findings('clarification_required', 0, [])).toEqual([pending]);
      for (const status of ['approved', 'rejected', 'withdrawn']) {
        expect(await findings(status, 0, [LIVE_RECORD])).toEqual([leaves]);
        expect(await findings(status, 0, [])).toEqual([]);
      }
      expect(await findings('submitted', 30, [])).toEqual([]);
    });

    test.each([
      ['in the period', { entry: '2026-10-01', exit: null }],
      ['outside the period', COMEBACK],
    ])(
      'entered time that waits for approval blocks with its days for a person %s',
      async (_name, employment) => {
        const waiting = async (...entries: Array<[TimeEntryType, number, TimeEntry['status']]>) => {
          const older = olderTime(entries.map(([type, instant]) => [type, instant])).map((entry, index) => ({
            ...entry,
            status: entries[index]?.[2] ?? entry.status,
          }));
          const { result } = await prepareLiveTime({ ...NO_TIME, older }, DAYS, { rows: rowsOf(employment) });
          return result.findingPayload.flatMap(
            ({ finding_kind, severity, employee_record_id, explanation }) =>
              finding_kind === 'pending_time' ? [[severity, employee_record_id, explanation]] : [],
          );
        };
        const on = (...dates: string[]) => [['close_blocked', LIVE_RECORD, { dates }]];

        expect(
          await waiting(
            ['clock_in', at('08:00', 1), 'pending'],
            ['clock_out', at('12:00', 1), 'pending'],
            ['break_start', at('10:00'), 'pending'],
          ),
        ).toEqual(on('2026-11-06', '2026-11-07'));
        expect(
          await waiting(
            ['clock_in', at('08:00'), 'rejected'],
            ['clock_in', at('09:00'), 'approved'],
            ['clock_in', at('10:00'), 'pending_delete'],
          ),
        ).toEqual([]);
        // An end at 00:00 belongs to the day it ends, a start to the day it begins.
        for (const type of ['clock_out', 'break_end'] as const) {
          expect(await waiting([type, at('00:00', 3), 'pending'])).toEqual(on('2026-11-08'));
          expect(await waiting([type, at('00:00', -1), 'pending'])).toEqual([]);
        }
        expect(await waiting(['clock_in', at('00:00', 3), 'pending'])).toEqual([]);
        expect(await waiting(['clock_in', at('00:00', -1), 'pending'])).toEqual(on('2026-11-05'));
      },
    );
  });
