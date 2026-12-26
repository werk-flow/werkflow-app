import { describe, expect, spyOn, test } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';
import { logError } from '@/lib/logging';
import { readCompleteRows } from '@/lib/supabase/query-batches';
import { inOwnPeriodProcess } from '@/lib/testing/fixtures/period-preparation-world';

// A period computed from a partial read is wrong payroll, so a failed read stops the action. The
// log names the read's code, never its message.

const ownProcess = inOwnPeriodProcess(import.meta.path);

/** The error's name and what the log holds when this read stops an action. */
async function stoppedBy(read: Promise<unknown>) {
  const failure = await read.then(
    () => null,
    (error: unknown) => error,
  );
  const log = spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    logError('prepareTimePeriod failed', failure);
    return { message: failure instanceof Error ? failure.message : null, logged: log.mock.calls };
  } finally {
    log.mockRestore();
  }
}

const stoppedWith = (code: string) => ({
  message: 'period_source_incomplete',
  logged: [['prepareTimePeriod failed', { name: 'Error', code }]],
});

/** The period's sources over a real client whose PostgREST times out on one table. */
async function loadWithTimeoutOn(table: string) {
  const { loadIndexedPeriodSources } = await import('./period-sources');
  const admin = createClient<Database>('http://localhost:54321', 'test-only', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: Object.assign(
        async (input: Parameters<typeof fetch>[0]) => {
          const { pathname } = new URL(input instanceof Request ? input.url : input);
          if (pathname.endsWith(`/${table}`))
            return Response.json(
              { code: '57014', message: 'canceling statement due to statement timeout' },
              { status: 500 },
            );
          return Response.json(
            pathname.endsWith('/time_periods') ? [{ current_close_version_id: 'close' }] : [],
          );
        },
        { preconnect: fetch.preconnect },
      ),
    },
  });
  return loadIndexedPeriodSources({
    admin,
    context: { orgId: 'org-1' },
    bounds: { start: '2026-11-01', end: '2026-11-30', endExclusive: '2026-12-01' },
    startInstant: '2026-10-31T23:00:00.000Z',
    endInstant: '2026-11-30T23:00:00.000Z',
  });
}

if (ownProcess)
  describe('A period source that cannot be read', () => {
    test.each([
      ['a list', 'employee_records'],
      ['the period', 'time_periods'],
      ['its last close', 'time_period_close_versions'],
    ])('stops the preparation and logs its code: %s', async (_name, table) => {
      expect(await stoppedBy(loadWithTimeoutOn(table))).toEqual(stoppedWith('57014'));
    });

    test('stops the action and logs the overflow when a list is longer than its bound', async () => {
      const { requirePeriodRows } = await import('./period-sources');
      const endless = readCompleteRows(async () => ({ data: [{ id: 1 }, { id: 2 }], error: null }), 1);
      expect(await stoppedBy(endless.then(requirePeriodRows))).toEqual(stoppedWith('row_overflow'));
    });
  });
