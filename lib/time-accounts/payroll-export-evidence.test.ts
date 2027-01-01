import { describe, expect, test } from 'bun:test';
import type { InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';
import {
  clockOut,
  corrected,
  LIVE_RECORD,
  LIVE_USER,
  liveSession,
  type LiveTime,
  liveTimeRows,
  reclassifyAsBreak,
} from '@/lib/testing/fixtures/live-session-corrections';
import { at, DRIVE, WORK } from '@/lib/testing/fixtures/live-time-arbitraries';
import { prepareLiveTime, seedLiveTimePeriod } from '@/lib/testing/fixtures/live-time-period';
import { inOwnPeriodProcess, PERIOD_ORGANIZATION } from '@/lib/testing/fixtures/period-preparation-world';
import { correctionFact } from '@/lib/testing/time-correction-arbitraries';
import type { TimeCorrectionFact } from '@/lib/time-corrections/types';
import type { TimeEntryType } from '@/lib/time-tracking/types';

// docs/features/time-tracking.md, "Payroll export": each day names the rule that calculated it, the
// rounding stands on the rounded row, and a correction belongs to each month whose time it changed.
// The month is prepared, stored and exported through the real modules over the in-memory admin.

const ownProcess = inOwnPeriodProcess(import.meta.path, { absences: 'rows' });
const { buildReservedPayrollExportPackage, reservePayrollExport } = await import('./payroll-export-server');

const organization_id = PERIOD_ORGANIZATION;
const OCTOBER = { start: '2026-10-01', end: '2026-10-31', endExclusive: '2026-11-01' };
const NOVEMBER = { start: '2026-11-01', end: '2026-11-30', endExclusive: '2026-12-01' };
const DECEMBER = { start: '2026-12-01', end: '2026-12-31', endExclusive: '2027-01-01' };

const PREPARED_AT = '2026-12-01T08:00:00.000000+00:00';
const BEFORE = '2026-10-01T08:00:00.000000+00:00';
const AFTER = '2026-12-05T08:00:00.000000+00:00';
const OLD_RULE = 'policy-default@2026-10-01';
const NEW_RULE = 'policy-default@2026-11-16';

const ruleVersion = (id: string, policy_id: string, effective_from: string, created_at: string) => ({
  id,
  organization_id,
  policy_id,
  version: Number(effective_from.replaceAll('-', '')),
  effective_from,
  created_at,
  night_window_start: null,
  night_window_end: null,
  vacation_treatment: 'paid',
  sickness_treatment: 'paid',
});
const driveCredit = (policy_version_id: string, credit_percentage: number) => ({
  organization_id,
  policy_version_id,
  activity_kind: 'travel',
  travel_route: 'company_to_site',
  travel_role: 'driver',
  standby_context: null,
  credit_percentage,
});
const absence = (id: string, status: string, date: string) => ({
  id,
  organization_id,
  employee_record_id: LIVE_RECORD,
  status,
  start_date: date,
  end_date: date,
  day_portion: 'full',
});

/** The rule changed on 16 November: a drive counts half before it and fully from then on. */
const RULES: InMemoryTables = {
  time_account_policy_versions: [
    ruleVersion(OLD_RULE, 'policy-default', '2026-10-01', BEFORE),
    ruleVersion(NEW_RULE, 'policy-default', '2026-11-16', BEFORE),
  ],
  time_account_policy_credit_rules: [driveCredit(OLD_RULE, 50), driveCredit(NEW_RULE, 100)],
  work_schedules: [
    {
      id: 'schedule',
      organization_id,
      employee_record_id: LIVE_RECORD,
      valid_from: '2026-10-01',
      monday_minutes: 480,
      tuesday_minutes: 480,
      wednesday_minutes: 480,
      thursday_minutes: 480,
      friday_minutes: 480,
      saturday_minutes: 0,
      sunday_minutes: 0,
    },
  ],
  vacation_requests: [absence('vacation', 'approved', '2026-11-09')],
  sickness_reports: [absence('sickness', 'reported', '2026-11-24')],
};

const drive = (id: string, start: number, seconds: number) =>
  liveSession(id, start, [{ activity: DRIVE, until: start + seconds * 1_000 }]);
/** Drives of 61:00 and 61:30 under the old rule, and of 61:00 under the new one. */
const DRIVES: LiveTime = {
  segments: [
    ...drive('tuesday', at('08:00', 4), 3_660),
    ...drive('wednesday', at('08:00', 5), 3_690),
    ...drive('friday', at('08:00', 14), 3_660),
  ],
  applications: [],
};
const NO_TIME: LiveTime = { segments: [], applications: [] };

const stored = (prefix: string, rows: readonly Record<string, unknown>[]) =>
  rows.map((row, index) => ({
    id: `${prefix}-${index}`,
    organization_id,
    calculation_id: 'calculation',
    ...row,
  }));

/** The rows a closed month keeps of its preparation. */
const storedResults = ({
  employeePayload,
  dailyPayload,
  sourcePayload,
}: Awaited<ReturnType<typeof prepareLiveTime>>['result']): InMemoryTables => ({
  time_period_employee_results: stored('result', employeePayload),
  time_period_daily_results: stored('daily', dailyPayload),
  time_period_result_sources: stored('source', sourcePayload),
});

/** Exports a closed month from these stored rows; `rows` are what the organization holds by then. */
async function exportMonth(month: typeof NOVEMBER, rows: InMemoryTables) {
  const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
  seedLiveTimePeriod(NO_TIME, LIVE_USER, {
    time_periods: [
      {
        id: 'period',
        organization_id,
        period_start_date: month.start,
        period_end_date: month.end,
        current_calculation_id: 'calculation',
        current_close_version_id: 'close',
      },
    ],
    time_period_calculations: [{ id: 'calculation', organization_id, version: 1, generated_at: PREPARED_AT }],
    time_period_close_versions: [{ id: 'close', organization_id, version: 1, closed_at: PREPARED_AT }],
    payroll_mapping_profiles: [{ organization_id, current_version_id: 'mapping' }],
    payroll_mapping_versions: [{ id: 'mapping', organization_id, version: 1 }],
    payroll_employee_mappings: [
      {
        id: 'employee-mapping',
        organization_id,
        mapping_version_id: 'mapping',
        employee_record_id: LIVE_RECORD,
        external_employee_reference: 'PN-1',
      },
    ],
    payroll_exports: [{ id: 'export', organization_id, version: 1, close_version_id: 'close' }],
    ...rows,
  });
  const admin = createSupabaseAdminClient();
  const context = { orgId: organization_id, userId: 'office' };
  const reservation = await reservePayrollExport(admin, context, 'period');
  if (!reservation) throw new Error('the export found no change');
  const { files } = await buildReservedPayrollExportPackage(admin, context, {
    ...reservation,
    exportId: 'export',
  });
  return { ...reservation, controlSums: new TextDecoder().decode(files['kontrollsummen.csv']) };
}

/** Prepares November with the drives and absences, and exports it once the organization holds `later`. */
async function exportNovember(later: InMemoryTables = {}) {
  const { result } = await prepareLiveTime(DRIVES, NOVEMBER, { rows: RULES });
  return exportMonth(NOVEMBER, { ...RULES, ...storedResults(result), ...later });
}

/** The rule each exported day names; the month's totals stand on its last day. */
const rulesByDay = ({ valueRows }: Awaited<ReturnType<typeof exportNovember>>) =>
  Object.fromEntries(valueRows.map(({ localDate, policyVersionId }) => [localDate, policyVersionId]));

if (ownProcess) {
  describe('The rule a day of the payroll export names', () => {
    const named = {
      '2026-11-09': OLD_RULE,
      '2026-11-10': OLD_RULE,
      '2026-11-11': OLD_RULE,
      '2026-11-20': NEW_RULE,
      '2026-11-24': NEW_RULE,
      '2026-11-30': NEW_RULE,
    };

    test('is the one that calculated it, also on a day with only vacation or sickness', async () => {
      expect(rulesByDay(await exportNovember())).toEqual(named);
    });

    test('stays when a rule or an exception for that day is recorded after the preparation', async () => {
      const exported = await exportNovember({
        time_account_policy_versions: [
          ...(RULES.time_account_policy_versions ?? []),
          ruleVersion('backdated', 'policy-default', '2026-11-05', AFTER),
          ruleVersion('exception', 'policy-own-1', '2026-10-01', BEFORE),
        ],
        time_account_policy_assignments: [
          {
            id: 'assignment',
            organization_id,
            employee_record_id: LIVE_RECORD,
            policy_id: 'policy-own-1',
            valid_from: '2026-11-09',
            valid_until: '2026-11-09',
            created_at: AFTER,
          },
        ],
      });
      expect(rulesByDay(exported)).toEqual(named);
    });

    test('is the month’s last one on a day without time when the stored month contradicts the rules', async () => {
      const exported = await exportNovember({
        time_account_policies: [{ id: 'policy-other', organization_id, is_default: true, retired_at: null }],
        time_account_policy_versions: [ruleVersion('other', 'policy-other', '2026-10-01', BEFORE)],
      });
      expect(rulesByDay(exported)).toEqual({ ...named, '2026-11-09': NEW_RULE });
    });
  });

  test('The rounding of the payroll export stands on the row whose minutes were rounded', async () => {
    const { valueRows } = await exportNovember();
    const rounded = (kind: string) =>
      valueRows
        .filter(({ valueKind }) => valueKind === kind)
        .sort((left, right) => left.localDate.localeCompare(right.localDate))
        .map((row) => [row.sourceSeconds, row.minutes, row.roundingDeltaSeconds]);
    expect({
      recorded: rounded('source_attendance'),
      counted: rounded('effective_attendance'),
      credited: rounded('credited_activity'),
    }).toEqual({
      recorded: [
        [3_660, 61, 0],
        [3_690, 62, 30],
        [3_660, 61, 0],
      ],
      counted: [
        [1_830, 31, 30],
        [1_845, 31, 15],
        [3_660, 61, 0],
      ],
      credited: [
        [3_660, 31, 30],
        [3_690, 31, 15],
        [3_660, 61, 0],
      ],
    });
  });

  test('The payroll export keeps its totals', async () => {
    const { valueRows } = await exportNovember();
    const minutes = new Map<string, number>();
    for (const row of valueRows) minutes.set(row.valueKind, (minutes.get(row.valueKind) ?? 0) + row.minutes);
    // 21 weekdays of eight hours, two of them absent.
    expect(Object.fromEntries(minutes)).toEqual({
      source_attendance: 184,
      effective_attendance: 123,
      credited_activity: 123,
      vacation: 480,
      sickness: 480,
      target: 9_120,
      closing_balance: 123 - 9_120,
    });
  });

  test('The control sums of the payroll export add up its rows', async () => {
    const { valueRows, controlSums } = await exportNovember();
    const total = (pick: (row: (typeof valueRows)[number]) => number) =>
      String(valueRows.reduce((sum, row) => sum + pick(row), 0));
    const sums = controlSums
      .trim()
      .split(/\r?\n/)
      .at(-1)
      ?.split(/[;,]/)
      .map((cell) => cell.replaceAll('"', ''));
    expect(sums?.slice(3, 6)).toEqual([
      total((row) => row.sourceSeconds),
      total((row) => row.minutes),
      total((row) => row.roundingDeltaSeconds),
    ]);
  });

  describe('A correction in the payroll export', () => {
    // Day 24 is 30 November, so day 25 begins at the month's last midnight.
    const fact = ([entryType, instant]: readonly [TimeEntryType, number]): TimeCorrectionFact =>
      correctionFact(`${entryType}-${instant}`, entryType, instant, {
        userId: LIVE_USER,
        employeeRecordId: LIVE_RECORD,
      });
    type Facts = readonly (readonly [TimeEntryType, number])[];
    const evening: Facts = [
      ['clock_in', at('20:00', 24)],
      ['clock_out', at('00:00', 25)],
    ];
    const night: Facts = [
      ['clock_in', at('22:00', 24)],
      ['clock_out', at('02:00', 25)],
    ];
    const morning: Facts = [
      ['clock_in', at('00:00', 25)],
      ['clock_out', at('04:00', 25)],
    ];
    const earlierEnd: Facts = [['clock_out', at('22:00', 24)]];
    const midnightEnd: Facts = [['clock_out', at('00:00', 25)]];

    test.each<[string, Facts, Facts, string[]]>([
      ['moves an end to the last midnight', earlierEnd, midnightEnd, [NOVEMBER.start]],
      ['moves an end away from the last midnight', midnightEnd, earlierEnd, [NOVEMBER.start]],
      ['ends a break at the last midnight', [], [['break_end', at('00:00', 25)]], [NOVEMBER.start]],
      ['adds time up to the last midnight', [], evening, [NOVEMBER.start]],
      ['removes time up to the last midnight', evening, [], [NOVEMBER.start]],
      ['adds time from the last midnight on', [], morning, [DECEMBER.start]],
      ['removes time from the last midnight on', morning, [], [DECEMBER.start]],
      ['adds time over the last midnight', [], night, [NOVEMBER.start, DECEMBER.start]],
      ['removes time over the last midnight', night, [], [NOVEMBER.start, DECEMBER.start]],
      ['moves time into the next month', evening, morning, [NOVEMBER.start, DECEMBER.start]],
    ])('that %s belongs to each month whose time it changed', async (_name, before, after, months) => {
      const listedIn: string[] = [];
      for (const month of [OCTOBER, NOVEMBER, DECEMBER]) {
        const { correctionRows } = await exportMonth(month, {
          time_period_employee_results: stored('result', [
            {
              employee_record_id: LIVE_RECORD,
              policy_version_id: OLD_RULE,
              target_minutes: 0,
              overtime_candidate_minutes: 0,
              previous_balance_minutes: 0,
              closing_balance_minutes: 0,
            },
          ]),
          time_correction_requests: stored('request', [{ subject_employee_record_id: LIVE_RECORD }]),
          time_correction_applications: stored('application', [
            {
              request_id: 'request-0',
              revision: 1,
              source_fingerprint: 'fingerprint',
              before_snapshot: { schemaVersion: 1, facts: before.map(fact) },
              applied_snapshot: { schemaVersion: 1, facts: after.map(fact) },
            },
          ]),
        });
        if (correctionRows.length > 0) listedIn.push(month.start);
      }
      expect(listedIn).toEqual(months);
    });

    test('of a shift that still ran belongs to the next month too once the shift ran into it', async () => {
      // Day -6 is 31 October. The correction holds no end, because the shift had none.
      const running: LiveTime = {
        segments: liveSession('shift', at('22:00', -6), [{ activity: WORK, until: null }]),
        applications: [],
        now: at('23:00', -6),
      };
      const time = clockOut(
        corrected(running, (current) => reclassifyAsBreak(current, 'shift-0')),
        at('02:00', -5),
      );
      for (const month of [OCTOBER, NOVEMBER]) {
        const { result, rest } = await prepareLiveTime(time, month);
        expect(rest).toBe(2 * 3_600);
        // A month prepared before sources had a key holds the application's id instead.
        const keyless = result.sourcePayload.map((source) =>
          source.source_kind === 'correction_application'
            ? { ...source, source_id: 'application0', source_key: null }
            : source,
        );
        for (const sourcePayload of [result.sourcePayload, keyless]) {
          const { correctionRows } = await exportMonth(month, {
            ...storedResults({ ...result, sourcePayload }),
            time_correction_requests: [
              { id: 'request0', organization_id, subject_employee_record_id: LIVE_RECORD },
            ],
            time_correction_applications: liveTimeRows(time).time_correction_applications ?? [],
          });
          expect(correctionRows.map(({ applicationId }) => applicationId)).toEqual(['application0']);
        }
      }
    });
  });
}
