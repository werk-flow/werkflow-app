import { describe, expect, test } from 'bun:test';
import { payrollSourcesOf } from '@/lib/testing/fixtures/payroll-from-preparation';
import {
  LIVE_RECORD,
  LIVE_USER,
  type LiveTime,
  liveSession,
} from '@/lib/testing/fixtures/live-session-corrections';
import { at, WORK } from '@/lib/testing/fixtures/live-time-arbitraries';
import { prepareLiveTime } from '@/lib/testing/fixtures/live-time-period';
import { inOwnPeriodProcess, PERIOD_ORGANIZATION } from '@/lib/testing/fixtures/period-preparation-world';
import { hashPayload } from './period-sources';

// docs/features/time-tracking.md, "Time accounts": a month counts an account only from its opening
// date. The opening balance already holds the days before it, so they change neither the balance nor
// the overtime (werk-flow/werkflow-planning#1532). November 2026 is planned with ten hours from
// Tuesday to Friday: 80 hours before the 16th and 80 hours from it on.

const ownProcess = inOwnPeriodProcess(import.meta.path);
const { buildPayrollExportRows } = await import('./payroll-export-rows');

const NOVEMBER = { start: '2026-11-01', end: '2026-11-30', endExclusive: '2026-12-01' };
const BEFORE_THE_16TH = [3, 4, 5, 6, 10, 11, 12, 13];
const FROM_THE_16TH = [17, 18, 19, 20, 24, 25, 26, 27];
const OPENING_MINUTES = 120;
const HOUR = 60;

/** Ten hours on each planned day, except for the days named here. */
const worked = (exceptions: Readonly<Record<number, string>> = {}): LiveTime => ({
  segments: [...BEFORE_THE_16TH, ...FROM_THE_16TH].flatMap((day) =>
    liveSession(`shift-${day}`, at('08:00', day - 6), [
      { activity: WORK, until: at(exceptions[day] ?? '18:00', day - 6) },
    ]),
  ),
  applications: [],
});
/** 79 hours before the 16th and 80 hours from it on. */
const ONE_HOUR_SHORT = worked({ 3: '17:00' });

/** The prepared November of a person whose account opens with two hours on this date. */
async function november(time: LiveTime, openedOn: string) {
  const owner = { organization_id: PERIOD_ORGANIZATION, employee_record_id: LIVE_RECORD };
  const { result } = await prepareLiveTime(time, NOVEMBER, {
    userId: LIVE_USER,
    rows: {
      time_accounts: [{ ...owner, id: 'account', opened_on: openedOn }],
      time_account_events: [
        {
          ...owner,
          id: 'opening',
          account_id: 'account',
          effective_date: openedOn,
          event_kind: 'opening_balance',
          minutes: OPENING_MINUTES,
        },
      ],
      work_schedules: [
        {
          ...owner,
          id: 'schedule',
          valid_from: '2026-10-01',
          monday_minutes: 0,
          tuesday_minutes: 600,
          wednesday_minutes: 600,
          thursday_minutes: 600,
          friday_minutes: 600,
          saturday_minutes: 0,
          sunday_minutes: 0,
        },
      ],
    },
  });
  return {
    result,
    employee: result.employeePayload[0],
    overtime: result.findingPayload.filter((finding) => finding.finding_kind === 'positive_overtime'),
  };
}

const overtimeFinding = (minutes: number) => ({
  explanation: { minutes },
  source_fingerprint: hashPayload({ employee: LIVE_RECORD, overtime: minutes }),
});

if (ownProcess)
  describe('A month in which a Zeitkonto opens', () => {
    test('closes at the opening balance when the days from the opening on meet their target', async () => {
      const { employee, overtime } = await november(ONE_HOUR_SHORT, '2026-11-16');
      expect(employee).toMatchObject({
        previous_balance_minutes: 0,
        account_event_minutes: OPENING_MINUTES,
        period_delta_minutes: OPENING_MINUTES,
        closing_balance_minutes: OPENING_MINUTES,
        overtime_candidate_minutes: 0,
        // prepare_time_period refuses a month counted from another day.
        account_opened_on: '2026-11-16',
      });
      expect(overtime).toEqual([]);
    });

    test('asks to approve only the overtime of the days from the opening on', async () => {
      const early = await november(worked({ 4: '20:00' }), '2026-11-16');
      expect(early.employee).toMatchObject({ overtime_candidate_minutes: 0, closing_balance_minutes: 120 });
      expect(early.overtime).toEqual([]);

      // Over the whole month the missing hour of the 3rd and the added one of the 24th even out.
      const late = await november(worked({ 3: '17:00', 24: '19:00' }), '2026-11-16');
      expect(late.employee).toMatchObject({ overtime_candidate_minutes: 60, closing_balance_minutes: 180 });
      expect(late.overtime).toMatchObject([overtimeFinding(60)]);
    });

    test('still stores and exports the whole month', async () => {
      const { employee, result } = await november(ONE_HOUR_SHORT, '2026-11-16');
      expect(employee).toMatchObject({
        target_minutes: 160 * HOUR,
        source_minutes: 159 * HOUR,
        credited_minutes: 159 * HOUR,
      });
      const workedDays = [...BEFORE_THE_16TH, ...FROM_THE_16TH].map((day) => [
        `2026-11-${String(day).padStart(2, '0')}`,
        day === 3 ? 9 * HOUR : 10 * HOUR,
      ]);
      const { valueRows } = buildPayrollExportRows(payrollSourcesOf(result), {
        period_start_date: NOVEMBER.start,
        period_end_date: NOVEMBER.end,
      });
      expect(
        valueRows
          .filter((row) => row.valueKind === 'credited_activity')
          .map((row) => [row.localDate, row.minutes])
          .sort(),
      ).toEqual(workedDays);
    });

    test('still reports what is wrong on a day before the opening', async () => {
      const unallocated = liveSession('shift-4', at('08:00', 4 - 6), [
        { activity: { kind: 'work', allocationKind: 'unallocated', jobId: null }, until: at('18:00', 4 - 6) },
      ]);
      const { result } = await november(
        {
          ...ONE_HOUR_SHORT,
          segments: ONE_HOUR_SHORT.segments.flatMap((segment) =>
            segment.sessionId === 'shift-4' ? unallocated : [segment],
          ),
        },
        '2026-11-16',
      );
      expect(
        result.findingPayload.filter((finding) => finding.finding_kind === 'unallocated_time'),
      ).toMatchObject([{ explanation: { minutes: 10 * HOUR } }]);
    });

    test.each(['2026-10-01', '2026-10-31', '2026-11-01'])(
      'counts every day when the account opened on %s',
      async (openedOn) => {
        const short = await november(ONE_HOUR_SHORT, openedOn);
        expect(short.employee).toMatchObject({
          overtime_candidate_minutes: 0,
          closing_balance_minutes: OPENING_MINUTES - HOUR,
        });
        expect(short.overtime).toEqual([]);

        const long = await november(worked({ 4: '20:00', 24: '19:00' }), openedOn);
        expect(long.employee).toMatchObject({
          overtime_candidate_minutes: 3 * HOUR,
          closing_balance_minutes: OPENING_MINUTES + 3 * HOUR,
        });
        expect(long.overtime).toMatchObject([overtimeFinding(3 * HOUR)]);
      },
    );
  });
