import { expect, mock, test } from 'bun:test';
import type { Json } from '@werkflow/database-types';
import { createInMemoryAdmin, type InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';

// docs/features/time-tracking.md, "Closed periods": a closed month names the days on which an
// absence changed after the preparation it closed with.
// supabase/tests/closed_months_missing_absences.sql shows which changes the database hands over,
// and that it keeps naming days it cannot tell apart, also in a month that was closed again.

const JUNE = { start: '2026-06-01', end: '2026-06-30' };
const JULY = { start: '2026-07-01', end: '2026-07-31' };

const days = (start_date: string, end_date: string | null) => ({ start_date, end_date });
/** What the database hands over: a row for each change a month did not count and month it can touch. */
const changed = (period_start_date: string, event_payload: Json, employee_record_id = 'worker') => ({
  period_start_date,
  employee_record_id,
  event_payload,
});
/** What the database names: a row for each person and month. */
const named = (period_start_date: string, differing_dates: string[], employee_record_id = 'worker') => ({
  employee_record_id,
  period_start_date,
  differing_dates,
});

// Keep the module mock out of other unit files.
if (process.env.ABSENCE_DIFFERENCES_FIXTURE !== '1') {
  test('a closed month names the absences that changed after its preparation', () => {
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

  async function differences(
    changes: ReturnType<typeof changed>[],
    differing: ReturnType<typeof named>[],
    months = [JUNE, JULY],
  ) {
    tables = {
      'rpc:read_absence_changes_after_close': changes,
      'rpc:read_closed_months_missing_absences': differing,
    };
    return Object.fromEntries(await readAbsenceDifferences(createSupabaseAdminClient(), 'company', months));
  }

  test.each([
    ['a sickness reported', days('2026-06-10', '2026-06-10')],
    ['a sickness reported without an end', days('2026-06-08', null)],
    ['a cancelled sickness', { ...days('2026-06-10', '2026-06-11'), reason: 'Irrtum' }],
    [
      'a sickness moved away from the day',
      { before: days('2026-06-10', '2026-06-10'), after: days('2026-08-01', '2026-08-01') },
    ],
    ['a sickness that ends earlier', { before: { end_date: null }, after: { end_date: '2026-06-09' } }],
    ['a sickness that ends later', { before: { end_date: '2026-06-09' }, after: { end_date: '2026-06-12' } }],
    [
      'a sickness that becomes half a day',
      {
        before: { ...days('2026-06-10', '2026-06-10'), day_portion: 'full' },
        after: { ...days('2026-06-10', '2026-06-10'), day_portion: 'half_day' },
      },
    ],
    [
      'a correction whose start cannot be read',
      { before: days('2026-06-41', '2026-06-22'), after: days('2026-06-22', '2026-06-22') },
    ],
    ['a change that does not say its days', {}],
    ['a change with a day that is none', days('2026-08-41', '2026-08-42')],
  ])('%s names the day', async (_name, payload) => {
    expect(
      await differences([changed('2026-06-01', payload)], [named('2026-06-01', ['2026-06-10'])]),
    ).toEqual({ '2026-06-01': [{ employeeRecordId: 'worker', dates: ['2026-06-10'] }] });
  });

  test('a change over two closed months names the days of each', async () => {
    const vacation = days('2026-06-29', '2026-07-02');
    expect(
      await differences(
        [changed('2026-06-01', vacation), changed('2026-07-01', vacation)],
        [named('2026-06-01', ['2026-06-29', '2026-06-30']), named('2026-07-01', ['2026-07-01'])],
      ),
    ).toEqual({
      '2026-06-01': [{ employeeRecordId: 'worker', dates: ['2026-06-29', '2026-06-30'] }],
      '2026-07-01': [{ employeeRecordId: 'worker', dates: ['2026-07-01'] }],
    });
  });

  test('a day the database cannot tell apart is not named while nothing changed on it', async () => {
    const undecided = [named('2026-06-01', ['2026-06-24'])];
    expect(await differences([], undecided)).toEqual({});
    // Neither another day, nor another person, nor a report that ends after the day changes it,
    // nor a correction that keeps the day: of the reason alone, or of a later end.
    const kept = { ...days('2026-06-24', '2026-06-24'), day_portion: 'half_day' };
    expect(
      await differences(
        [
          changed('2026-06-01', days('2026-06-23', '2026-06-23')),
          changed('2026-06-01', days('2026-06-24', '2026-06-24'), 'colleague'),
          changed('2026-06-01', { before: { end_date: '2026-06-24' }, after: { end_date: '2026-06-26' } }),
          changed('2026-06-01', { before: kept, after: kept, reason: 'Attest' }),
          changed('2026-06-01', { before: kept, after: { ...kept, end_date: '2026-06-25' } }),
        ],
        undecided,
      ),
    ).toEqual({});
  });

  test('a change June alone did not count names June only', async () => {
    expect(
      await differences(
        [changed('2026-06-01', days('2026-06-30', '2026-07-01'))],
        [named('2026-06-01', ['2026-06-30']), named('2026-07-01', ['2026-07-01'])],
      ),
    ).toEqual({ '2026-06-01': [{ employeeRecordId: 'worker', dates: ['2026-06-30'] }] });
  });

  test('a month that was not asked for is not named, and without a closed month nothing is read', async () => {
    const changes = [changed('2026-07-01', days('2026-07-10', '2026-07-10'))];
    const differing = [named('2026-07-01', ['2026-07-10'])];
    expect(await differences(changes, differing, [JUNE])).toEqual({});
    expect(await differences(changes, differing, [])).toEqual({});
  });
}
