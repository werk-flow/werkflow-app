import { expect, spyOn, test } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';

const { loadPayrollExportSources } = await import('./payroll-export-sources');
const { failureCode } = await import('./action-support');

// The versions a payroll export is built from: a read that fails stops the export with the
// database's own code, and only a row that does not exist is „export_context_missing“.

const VERSION_TABLES = ['time_period_calculations', 'time_period_close_versions', 'payroll_mapping_versions'];

/** A real client whose PostgREST answers one table with `answer` and has a row in every other one. */
function loadWith(table: string, answer: () => Response) {
  const admin = createClient<Database>('http://localhost:54321', 'test-only', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: Object.assign(
        async (input: Parameters<typeof fetch>[0]) => {
          const url = new URL(input instanceof Request ? input.url : input);
          return url.pathname.endsWith(`/${table}`) ? answer() : Response.json([{ id: 'row-1' }]);
        },
        { preconnect: fetch.preconnect },
      ),
    },
  });
  return loadPayrollExportSources({
    admin,
    context: { orgId: 'org-1' },
    calculationId: 'calculation-1',
    closeVersionId: 'close-1',
    mappingVersionId: 'mapping-1',
    periodStartDate: '2026-10-01',
    periodEndDate: '2026-10-31',
  });
}

const timeout = () =>
  Response.json(
    { code: '57014', message: 'canceling statement due to statement timeout', details: null, hint: null },
    { status: 500 },
  );

test.each(VERSION_TABLES)('a failed read of %s stops the export with its own code', async (table) => {
  await expect(loadWith(table, timeout)).rejects.toMatchObject({ code: '57014' });
});

test.each(VERSION_TABLES)('a missing row of %s stops the export as missing', async (table) => {
  await expect(loadWith(table, () => Response.json([]))).rejects.toThrow('export_context_missing');
});

test('a failed read of the Pauschale stops the export and logs its code', async () => {
  const log = spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    await expect(loadWith('standby_allowance_rules', timeout)).rejects.toThrow('load_failed');
    expect(log.mock.calls).toEqual([
      ['generatePayrollExport: standby_allowance_rules read failed', { code: '57014' }],
    ]);
  } finally {
    log.mockRestore();
  }
});

test('a failed list read answers the general export failure and logs its code', async () => {
  const failure = await loadWith('payroll_code_mappings', timeout).then(
    () => null,
    (error: unknown) => error,
  );
  const log = spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    expect(failureCode('generateExport', 'export_failed', 'generatePayrollExport failed', failure)).toBe(
      'export_failed',
    );
    expect(log.mock.calls).toEqual([['generatePayrollExport failed', { name: 'Error', code: '57014' }]]);
  } finally {
    log.mockRestore();
  }
});
