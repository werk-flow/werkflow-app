import { expect, mock, test } from 'bun:test';
import type { Json } from '@werkflow/database-types';
import { createInMemoryAdmin, type InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';

// docs/features/time-tracking.md, "Closed periods": a closed month names the days on which an
// absence changed after its close. supabase/tests/closed_months_missing_absences.sql shows that the
// database keeps naming days it cannot tell apart, also in a month that was closed again.

const JUNE = { start: '2026-06-01', end: '2026-06-30', closedAt: '2026-07-05T10:00:00+00:00' };
const JULY = { start: '2026-07-01', end: '2026-07-31', closedAt: '2026-08-05T10:00:00+00:00' };
const AFTER_BOTH = '2026-08-10T08:00:00+00:00';

const event = (event_type: string, event_payload: Json, created_at = AFTER_BOTH, person = 'worker') => ({
  id: `${person}:${event_type}:${created_at}`,
  organization_id: 'company',
  employee_record_id: person,
  event_type,
  event_payload,
  created_at,
});
const days = (start_date: string, end_date: string | null) => ({ start_date, end_date });
/** What the database names: a row for each person and month. */
const named = (period_start_date: string, differing_dates: string[], employee_record_id = 'worker') => ({
  employee_record_id,
  period_start_date,
  differing_dates,
});

// Keep the module mock out of other unit files.
if (process.env.ABSENCE_DIFFERENCES_FIXTURE !== '1') {
  test('a closed month names the absences that changed after its close', () => {
    const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, ABSENCE_DIFFERENCES_FIXTURE: '1' },
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
} else {
  let tables: InMemoryTables = {};
  mock.module('@/lib/supabase/admin', () => ({
    createSupabaseAdminClient: () => createInMemoryAdmin(tables),
  }));
  const { readAbsenceDifferences } = await import('./closed-months-missing-absences');
  const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');

  async function differences(input: {
    sickness?: ReturnType<typeof event>[];
    vacation?: ReturnType<typeof event>[];
    named: ReturnType<typeof named>[];
    months?: (typeof JUNE)[];
  }) {
    tables = {
      sickness_report_events: input.sickness ?? [],
      vacation_request_events: input.vacation ?? [],
      'rpc:read_closed_months_missing_absences': input.named,
    };
    const months = input.months ?? [JUNE, JULY];
    return Object.fromEntries(await readAbsenceDifferences(createSupabaseAdminClient(), 'company', months));
  }

  test.each([
    ['a sickness reported', 'reported', days('2026-06-10', '2026-06-10')],
    ['a sickness reported without an end', 'reported', days('2026-06-08', null)],
    ['a cancelled sickness', 'cancelled', { ...days('2026-06-10', '2026-06-11'), reason: 'Irrtum' }],
    [
      'a sickness moved away from the day',
      'corrected',
      { before: days('2026-06-10', '2026-06-10'), after: days('2026-08-01', '2026-08-01') },
    ],
    [
      'a sickness that ends earlier',
      'ended',
      { before: { end_date: null }, after: { end_date: '2026-06-09' } },
    ],
    [
      'a sickness that ends later',
      'ended',
      { before: { end_date: '2026-06-09' }, after: { end_date: '2026-06-12' } },
    ],
    ['a change that does not say its days', 'corrected', {}],
  ])('%s after the close names the day', async (_name, type, payload) => {
    expect(
      await differences({ sickness: [event(type, payload)], named: [named('2026-06-01', ['2026-06-10'])] }),
    ).toEqual({ '2026-06-01': [{ employeeRecordId: 'worker', dates: ['2026-06-10'] }] });
  });

  test('a vacation approved or cancelled after the close names its days', async () => {
    for (const type of ['approved', 'cancelled'])
      expect(
        await differences({
          vacation: [event(type, days('2026-06-29', '2026-07-02'))],
          named: [named('2026-06-01', ['2026-06-29', '2026-06-30']), named('2026-07-01', ['2026-07-01'])],
        }),
      ).toEqual({
        '2026-06-01': [{ employeeRecordId: 'worker', dates: ['2026-06-29', '2026-06-30'] }],
        '2026-07-01': [{ employeeRecordId: 'worker', dates: ['2026-07-01'] }],
      });
  });

  test('a day the database cannot tell apart is not named while nothing changed on it', async () => {
    const undecided = [named('2026-06-01', ['2026-06-24'])];
    expect(await differences({ named: undecided })).toEqual({});
    // Neither another day, nor another person, nor a vacation that is only requested changes it.
    expect(
      await differences({
        sickness: [
          event('reported', days('2026-06-23', '2026-06-23')),
          event('reported', days('2026-06-24', '2026-06-24'), AFTER_BOTH, 'colleague'),
          event('ended', { before: { end_date: '2026-06-24' }, after: { end_date: '2026-06-26' } }),
          event('evidence_updated', {}),
        ],
        vacation: [event('requested', days('2026-06-24', '2026-06-24'))],
        named: undecided,
      }),
    ).toEqual({});
  });

  test('closing the month again lifts the hint, also from a day the database cannot tell apart', async () => {
    const input = {
      sickness: [event('reported', days('2026-06-24', '2026-06-24'))],
      named: [named('2026-06-01', ['2026-06-24'])],
    };
    expect(Object.keys(await differences(input))).toEqual(['2026-06-01']);
    const closedAgain = { ...JUNE, closedAt: '2026-08-10T08:05:00+00:00' };
    expect(await differences({ ...input, months: [closedAgain] })).toEqual({});
  });

  test('a change that waited for the close counts although it began before it', async () => {
    const began = '2026-07-05T09:59:59.500+00:00';
    expect(
      await differences({
        sickness: [event('reported', days('2026-06-10', '2026-06-10'), began)],
        named: [named('2026-06-01', ['2026-06-10'])],
      }),
    ).toEqual({ '2026-06-01': [{ employeeRecordId: 'worker', dates: ['2026-06-10'] }] });
  });

  test('a change before the later close of July names June only', async () => {
    expect(
      await differences({
        vacation: [event('approved', days('2026-06-30', '2026-07-01'), '2026-07-20T08:00:00+00:00')],
        named: [named('2026-06-01', ['2026-06-30']), named('2026-07-01', ['2026-07-01'])],
      }),
    ).toEqual({ '2026-06-01': [{ employeeRecordId: 'worker', dates: ['2026-06-30'] }] });
  });

  test('a foreign organization never appears', async () => {
    expect(
      await differences({
        sickness: [{ ...event('reported', days('2026-06-10', '2026-06-10')), organization_id: 'foreign' }],
        named: [named('2026-06-01', ['2026-06-10'])],
      }),
    ).toEqual({});
  });
}
