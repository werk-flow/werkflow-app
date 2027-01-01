import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';
import { correctionFact } from '@/lib/testing/time-correction-arbitraries';
import { berlinMonth } from '@/lib/testing/time-account-arbitraries';
import { addLocalDays } from '@werkflow/domain/berlin';
import type { TimePeriodPreparationPayload } from './period-sources';
import {
  eventMinutesBetween,
  expectedVersionOn,
  inOwnPeriodProcess,
  monthDatesOf,
  PERIOD_ORGANIZATION,
  type PeriodWorld,
  periodInstants,
  periodWorldArbitrary,
  seedPeriodWorld,
  workforceOf,
} from '@/lib/testing/fixtures/period-preparation-world';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Period close" and "Time accounts": a period covers the whole workforce of its month, people
// without a login included; it opens each person's month with the balance of the account events
// before it; a person's own policy overrides the default where assigned; a missing policy or
// account blocks the close for that person instead of counting as zero.

// The properties run in a `bun test` process of their own, where the world fixture stubs the
// readers behind the module first (inOwnPeriodProcess).
const ownProcess = inOwnPeriodProcess(import.meta.path);
const { buildTimePeriodPreparation } = await import('./period-preparation');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');

async function prepare(world: PeriodWorld, tables: InMemoryTables = {}, bounds = world.month) {
  seedPeriodWorld(world, tables);
  return buildTimePeriodPreparation({
    admin: createSupabaseAdminClient(),
    context: { orgId: PERIOD_ORGANIZATION },
    bounds,
    ...periodInstants(bounds),
  });
}

const SETUP_BLOCKERS = new Set(['missing_policy', 'missing_opening_balance']);

if (ownProcess)
  describe('The preparation of a period', () => {
    test('gives everyone employed in the month one result with its policy, opening balance, events and blockers', async () => {
      await fc.assert(
        fc.asyncProperty(periodWorldArbitrary, async (world) => {
          const { employeePayload, findingPayload } = await prepare(world);
          const people = workforceOf(world);
          expect(employeePayload.map((row) => row.employee_record_id).sort()).toEqual(
            people.map((employee) => employee.id).sort(),
          );
          const dates = monthDatesOf(world.month);
          const dayBefore = addLocalDays(world.month.start, -1);
          for (const employee of people) {
            const row = employeePayload.find((result) => result.employee_record_id === employee.id);
            // The month opens with every account event before it, whatever its kind.
            expect(row?.previous_balance_minutes).toBe(
              eventMinutesBetween(employee, '0000-01-01', dayBefore),
            );
            // The person's own policy where assigned, else the default, in force at the month end.
            expect(row?.policy_version_id).toBe(expectedVersionOn(world, employee, world.month.end));
            const blockers = findingPayload.filter(
              (finding) =>
                finding.employee_record_id === employee.id &&
                SETUP_BLOCKERS.has(String(finding.finding_kind)),
            );
            for (const blocker of blockers) expect(blocker.severity).toBe('close_blocked');
            const kinds = blockers.map((finding) => finding.finding_kind);
            const policyMissing = dates.some((date) => expectedVersionOn(world, employee, date) === null);
            expect(kinds.includes('missing_policy')).toBe(policyMissing);
            const opened = employee.accountOpenedOn;
            const accountMissing = opened === null || opened > world.month.end;
            // An account opened after the month's first day: the specs do not say whether it blocks.
            if (accountMissing || opened <= world.month.start)
              expect(kinds.includes('missing_opening_balance')).toBe(accountMissing);
            if (blockers.length > 0) continue;
            // A computed month counts its own account events and closes on its change.
            expect(row?.account_event_minutes).toBe(
              eventMinutesBetween(employee, world.month.start, world.month.end),
            );
            expect(row?.closing_balance_minutes).toBe(
              Number(row?.previous_balance_minutes) + Number(row?.period_delta_minutes),
            );
          }
        }),
      );
    });
  });

// These inputs cross the real period source reader, correction suppression,
// calculation and payload projection. No arithmetic or projection module is mocked.
const TIME_DAY = '2026-11-06';
// The existing workforce property covers whole months. These properties isolate
// the active day's projection; repeating empty days adds cost, not another case.
const RECORDED_DAY_BOUNDS = { start: TIME_DAY, end: TIME_DAY, endExclusive: '2026-11-07' };
const VERSION = 'policy-default@2026-11-01';
const isoAfter = (start: string, minutes: number): string =>
  new Date(Date.parse(start) + minutes * 60_000).toISOString();
const CANONICAL_START = '2026-11-06T21:00:00.000Z';
const LEGACY_START = '2026-11-06T12:00:00.000Z';

function recordedPeriodWorld(
  opening: number,
  employment: Pick<PeriodWorld['employees'][number], 'entryDate' | 'exitDate' | 'earlier'> = {
    entryDate: TIME_DAY,
    exitDate: TIME_DAY,
  },
): PeriodWorld {
  return {
    month: berlinMonth(2026, 11),
    employees: [
      {
        id: 'record-0',
        userId: 'user-0',
        ...employment,
        accountOpenedOn: '2026-10-01',
        assignments: [],
        events: [{ effectiveDate: '2026-10-01', kind: 'opening_balance', minutes: opening }],
      },
    ],
    defaultVersionStarts: ['2026-11-01'],
    employeePolicyVersionStarts: { 'policy-own-1': [], 'policy-own-2': [] },
  };
}

function recordedPeriodTables(target: number, night: boolean, validFrom = '2026-11-01'): InMemoryTables {
  const organization_id = PERIOD_ORGANIZATION;
  return {
    time_account_policy_versions: [
      {
        id: VERSION,
        organization_id,
        policy_id: 'policy-default',
        version: 1,
        effective_from: '2026-11-01',
        night_window_start: night ? '22:00' : null,
        night_window_end: night ? '06:00' : null,
        vacation_treatment: 'paid',
        sickness_treatment: 'paid',
      },
    ],
    time_account_policy_credit_rules: ['work', 'callout'].map((activity_kind) => ({
      organization_id,
      policy_version_id: VERSION,
      activity_kind,
      credit_percentage: activity_kind === 'work' ? 100 : 50,
    })),
    time_account_policy_supplement_rules: night
      ? ['work', 'callout'].map((activity_kind) => ({
          organization_id,
          policy_version_id: VERSION,
          activity_kind,
          supplement_kind: 'night',
          enabled: true,
        }))
      : [],
    work_schedules: [
      {
        id: 'schedule',
        organization_id,
        employee_record_id: 'record-0',
        valid_from: validFrom,
        monday_minutes: target,
        tuesday_minutes: target,
        wednesday_minutes: target,
        thursday_minutes: target,
        friday_minutes: target,
        saturday_minutes: target,
        sunday_minutes: target,
      },
    ],
  };
}

function recordedWorkRows(canonical: number, legacy: number): InMemoryTables {
  return {
    time_segments: [
      {
        id: 'segment',
        organization_id: PERIOD_ORGANIZATION,
        employee_record_id: 'record-0',
        session_id: 'session',
        kind: 'work',
        started_at: CANONICAL_START,
        ended_at: isoAfter(CANONICAL_START, canonical),
        allocation_kind: 'unallocated',
        job_id: null,
      },
    ],
    time_entries: ['clock_in', 'clock_out'].map((entry_type, index) => ({
      id: `legacy-${index}`,
      organization_id: PERIOD_ORGANIZATION,
      user_id: 'user-0',
      entry_type,
      timestamp: isoAfter(LEGACY_START, index === 0 ? 0 : legacy),
      operation_id: null,
      status: 'approved',
      is_manual: false,
      job_id: null,
      created_at: LEGACY_START,
      updated_at: LEGACY_START,
      reviewed_at: null,
      reviewed_by: null,
    })),
  };
}

function correctionChainRows(kind: 'canonical_segment' | 'legacy_entry', minutes: number, original: number) {
  const start = kind === 'canonical_segment' ? CANONICAL_START : LEGACY_START;
  const facts = (duration: number) => [
    correctionFact('in', 'clock_in', Date.parse(start), { userId: 'user-0', employeeRecordId: 'record-0' }),
    correctionFact('out', 'clock_out', Date.parse(isoAfter(start, duration)), {
      userId: 'user-0',
      employeeRecordId: 'record-0',
    }),
  ];
  const applications = [minutes, original].map((duration, index) => ({
    id: `application-${index}`,
    request_id: `request-${index}`,
    revision: 1,
    organization_id: PERIOD_ORGANIZATION,
    applied_at: `2026-11-0${7 + index}T12:00:00.000Z`,
    applied_by: 'reviewer',
    source_fingerprint: `fingerprint-${index}`,
    applied_snapshot: { schemaVersion: 1, facts: facts(duration) },
  }));
  const sources = (kind === 'canonical_segment' ? ['segment'] : ['legacy-0', 'legacy-1']).map(
    (id, ordinal) => ({
      organization_id: PERIOD_ORGANIZATION,
      request_id: 'request-0',
      revision: 1,
      ordinal,
      source_kind: kind,
      source_version: 'v1',
      time_entry_id: kind === 'legacy_entry' ? id : null,
      time_segment_id: kind === 'canonical_segment' ? id : null,
    }),
  );
  const reverseSource = {
    organization_id: PERIOD_ORGANIZATION,
    request_id: 'request-1',
    revision: 1,
    ordinal: 0,
    source_kind: 'correction_application',
    source_version: 'fingerprint-0',
    correction_application_id: 'application-0',
  };
  return { applications, sources, reverseSource };
}

function sumPrepared(rows: readonly Record<string, unknown>[], key: string): number {
  return rows.reduce((sum, row) => {
    const value = row[key];
    if (typeof value !== 'number') throw new Error(`prepared row must carry numeric ${key}`);
    return sum + value;
  }, 0);
}

function expectNightDayParts(
  result: TimePeriodPreparationPayload,
  work: number,
  callout: number,
  target: number,
): void {
  const employee = result.employeePayload.find((row) => row.employee_record_id === 'record-0');
  if (!employee || typeof employee.id !== 'string') throw new Error('one prepared employee result');
  const owner = { employee_record_id: 'record-0', employee_result_id: employee.id, local_date: TIME_DAY };
  const workRow = result.dailyPayload.find((row) => row.activity_kind === 'work');
  const calloutRow = result.dailyPayload.find((row) => row.activity_kind === 'callout');
  if (!workRow || !calloutRow) throw new Error('one prepared row per recorded activity');
  expect(workRow.id).toEqual(expect.any(String));
  expect(calloutRow.id).toEqual(expect.any(String));
  expect(workRow.id).not.toBe(calloutRow.id);
  expect(workRow).toMatchObject({
    ...owner,
    source_seconds: work * 60,
    source_minutes: work,
    credit_percentage: 100,
    credited_minutes: work,
  });
  expect(calloutRow).toMatchObject({
    ...owner,
    source_seconds: callout * 60,
    source_minutes: callout,
    credit_percentage: 50,
    credited_minutes: Math.floor(callout / 2 + 0.5),
  });
  expect(result.sourcePayload.find((row) => row.source_id === 'segment')).toMatchObject({
    employee_result_id: employee.id,
    daily_result_id: workRow.id,
    source_snapshot: { sourceSeconds: work * 60 },
  });
  expect(result.sourcePayload.find((row) => row.source_id === 'callout')).toMatchObject({
    employee_result_id: employee.id,
    daily_result_id: calloutRow.id,
    source_snapshot: { sourceSeconds: callout * 60 },
  });
  expect(
    result.dailyPayload.filter(
      (row) => row.target_minutes === target && row.night_minutes === work + callout,
    ),
  ).toHaveLength(1);
  expect(
    result.dailyPayload.filter((row) => row.target_minutes === 0 && row.night_minutes === 0),
  ).toHaveLength(1);
}

if (ownProcess)
  describe('Wochenplan coverage at period close', () => {
    test('a plan from the first employed day suffices and only employed days contribute to the balance', async () => {
      const month = berlinMonth(2027, 2);
      const day = fc.integer({ min: 1, max: 28 });
      const date = (number: number) => addLocalDays(month.start, number - 1);
      await fc.assert(
        fc.asyncProperty(fc.option(day), fc.option(day), day, async (entry, exit, plan) => {
          const first = entry ?? 1;
          const last = exit ?? 28;
          fc.pre(first <= last);
          const world = recordedPeriodWorld(60, {
            entryDate: entry === null ? null : date(entry),
            exitDate: exit === null ? null : date(exit),
          });
          const { employeePayload, dailyPayload, findingPayload } = await prepare(
            world,
            recordedPeriodTables(120, false, date(plan)),
            month,
          );
          expect(employeePayload).toMatchObject([{ authoritative_targets: plan <= first }]);
          if (plan > first) {
            expect(findingPayload).toMatchObject([
              { finding_kind: 'missing_schedule', severity: 'close_blocked' },
            ]);
            return;
          }
          expect(findingPayload).toEqual([]);
          const target = (last - first + 1) * 120;
          expect(employeePayload).toMatchObject([
            { target_minutes: target, closing_balance_minutes: 60 - target },
          ]);
          expect(dailyPayload.map((row) => row.target_minutes)).toEqual(
            monthDatesOf(month).map((day) => (day >= date(first) && day <= date(last) ? 120 : 0)),
          );
        }),
        {
          examples: [
            [16, null, 16],
            [16, null, 18],
            [null, 16, 1],
            [1, null, 1],
            [28, null, 28],
            [null, null, 1],
            [null, null, 2],
          ],
        },
      );
    });

    test('a plan from the return date still leaves an earlier employment uncovered', async () => {
      const world = recordedPeriodWorld(0, {
        entryDate: '2026-11-16',
        exitDate: null,
        earlier: { firstDay: null, lastDay: '2026-11-03' },
      });
      const { findingPayload } = await prepare(world, recordedPeriodTables(120, false, '2026-11-16'));
      expect(findingPayload).toMatchObject([{ finding_kind: 'missing_schedule', severity: 'close_blocked' }]);
    });

    test('recorded time before entry without a plan keeps both blockers and its allocation finding', async () => {
      const world = recordedPeriodWorld(0, { entryDate: '2026-11-16', exitDate: null });
      const { findingPayload, employeePayload } = await prepare(world, {
        ...recordedPeriodTables(120, false, '2026-11-16'),
        ...recordedWorkRows(30, 30),
      });
      expect(employeePayload).toMatchObject([{ authoritative_targets: false, credited_minutes: 60 }]);
      expect(findingPayload).toMatchObject([
        { finding_kind: 'missing_schedule', severity: 'close_blocked' },
        { finding_kind: 'time_outside_employment', severity: 'close_blocked', explanation: { minutes: 60 } },
        { finding_kind: 'unallocated_time', severity: 'approval_required' },
      ]);
    });
  });

if (ownProcess)
  describe('Recorded time prepared for payroll', () => {
    test('a correction and its reversal restore the balance through canonical suppression and legacy projection', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 60 }),
          fc.integer({ min: 1, max: 60 }),
          fc.integer({ min: 1, max: 60 }),
          fc.integer({ min: -6000, max: 6000 }),
          fc.constantFrom('canonical_segment' as const, 'legacy_entry' as const),
          fc.constantFrom(0, 1, 2),
          async (canonical, legacy, changed, opening, kind, stage) => {
            const world = recordedPeriodWorld(opening);
            const recorded = { ...recordedPeriodTables(0, false), ...recordedWorkRows(canonical, legacy) };
            const original = kind === 'canonical_segment' ? canonical : legacy;
            const chain = correctionChainRows(kind, changed, original);
            const stages = [
              { rows: recorded, expected: canonical + legacy },
              {
                rows: {
                  ...recorded,
                  time_correction_applications: chain.applications.slice(0, 1),
                  time_correction_request_sources: chain.sources,
                },
                expected: canonical + legacy - original + changed,
              },
              {
                rows: {
                  ...recorded,
                  time_correction_applications: chain.applications,
                  time_correction_request_sources: [...chain.sources, chain.reverseSource],
                },
                expected: canonical + legacy,
              },
            ];
            const selected = stages[stage];
            if (!selected) throw new Error('one of the three application stages');
            const { rows, expected } = selected;
            const result = await prepare(world, rows, RECORDED_DAY_BOUNDS);
            expect(result.employeePayload).toMatchObject([
              {
                employee_record_id: 'record-0',
                source_minutes: expected,
                credited_minutes: expected,
                closing_balance_minutes: opening + expected,
              },
            ]);
            expect(sumPrepared(result.dailyPayload, 'credited_minutes')).toBe(expected);
            expect(result.findingPayload.filter((finding) => finding.severity === 'close_blocked')).toEqual(
              [],
            );
          },
        ),
        {
          examples: [
            [60, 60, 30, 0, 'canonical_segment', 0],
            [60, 60, 30, 0, 'canonical_segment', 1],
            [60, 60, 30, 0, 'canonical_segment', 2],
            [60, 60, 30, 0, 'legacy_entry', 0],
            [60, 60, 30, 0, 'legacy_entry', 1],
            [60, 60, 30, 0, 'legacy_entry', 2],
          ],
        },
      );
    });

    test('daily rows carry each target and supplement once across multiple activity buckets', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 30 }),
          fc.integer({ min: 1, max: 20 }),
          fc.integer({ min: 1, max: 600 }),
          async (work, callout, target) => {
            const workRows = recordedWorkRows(work, 1).time_segments ?? [];
            const secondStart = isoAfter(CANONICAL_START, 40);
            const result = await prepare(
              recordedPeriodWorld(0),
              {
                ...recordedPeriodTables(target, true),
                time_entries: [],
                time_segments: [
                  ...workRows,
                  {
                    id: 'callout',
                    organization_id: PERIOD_ORGANIZATION,
                    employee_record_id: 'record-0',
                    session_id: 'session-callout',
                    kind: 'callout',
                    started_at: secondStart,
                    ended_at: isoAfter(secondStart, callout),
                    allocation_kind: 'unallocated',
                    job_id: null,
                  },
                ],
              },
              RECORDED_DAY_BOUNDS,
            );
            const dayRows = result.dailyPayload.filter((row) => row.local_date === TIME_DAY);
            expect(dayRows).toHaveLength(2);
            expect(result.dailyPayload).toHaveLength(2);
            const credited = work + Math.floor(callout / 2 + 0.5);
            for (const [field, expected] of Object.entries({
              source_seconds: (work + callout) * 60,
              source_minutes: work + callout,
              credited_minutes: credited,
              target_minutes: target,
              night_minutes: work + callout,
              vacation_minutes: 0,
              sickness_minutes: 0,
              sunday_minutes: 0,
              public_holiday_minutes: 0,
            })) {
              expect(sumPrepared(result.dailyPayload, field)).toBe(expected);
            }
            expect(result.employeePayload).toMatchObject([
              {
                source_minutes: work + callout,
                credited_minutes: credited,
                target_minutes: target,
                closing_balance_minutes: credited - target,
              },
            ]);
            expect(result.sourcePayload).toHaveLength(2);
            expectNightDayParts(result, work, callout, target);
            expect(result.findingPayload.filter((finding) => finding.severity === 'close_blocked')).toEqual(
              [],
            );
          },
        ),
        {
          examples: [
            [15, 15, 480],
            [12, 20, 480],
          ],
        },
      );
    });
  });
