import { expect, test } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';

const { buildReservedPayrollExportPackage, failReservedExportOnError } = await import(
  './payroll-export-server'
);

// docs/features/time-tracking.md, „Payroll export“: an export keeps the close version its rows were
// built from. A reopen and re-close between the rows' read and the reservation gives the
// reservation the newer version; building it then fails instead of publishing the old rows and
// Pauschale amounts as the new version's export.

// A real client whose PostgREST answer is the reserved export row.
function adminAnswering(exportRow: Record<string, unknown>) {
  return createClient<Database>('http://localhost:54321', 'test-only', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: Object.assign(
        async () =>
          new Response(JSON.stringify(exportRow), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        { preconnect: fetch.preconnect },
      ),
    },
  });
}

const reservation = {
  exportId: 'export-1',
  supersedesExportId: null,
  period: { period_start_date: '2026-10-01', period_end_date: '2026-10-31' },
  closeVersion: { id: 'close-1', version: 1, closed_at: '2026-11-02T08:00:00Z' },
  mappingVersion: { version: 1 },
  valueRows: [],
  allocationRows: [],
  correctionRows: [],
  allowanceRows: [],
};
const context = { orgId: 'org-1', userId: 'user-1' };

test('a reservation that names a newer close version than the rows fails', async () => {
  await expect(
    buildReservedPayrollExportPackage(
      adminAnswering({ version: 1, close_version_id: 'close-2' }),
      context,
      reservation,
    ),
  ).rejects.toThrow('close_version_changed');
  const built = await buildReservedPayrollExportPackage(
    adminAnswering({ version: 1, close_version_id: 'close-1' }),
    context,
    reservation,
  );
  expect(Object.keys(built.files)).toContain('pauschalen.csv');
});

test('a connection that drops while the reserved export is read stores the general reason', async () => {
  const storedReasons: unknown[] = [];
  const admin = createClient<Database>('http://localhost:54321', 'test-only', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: Object.assign(
        async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
          const { pathname } = new URL(input instanceof Request ? input.url : input);
          if (!pathname.endsWith('/rpc/fail_payroll_export')) throw new TypeError('fetch failed');
          storedReasons.push(JSON.parse(String(init?.body)).p_failure_reason);
          return new Response(null, { status: 204 });
        },
        { preconnect: fetch.preconnect },
      ),
    },
  });
  await expect(
    failReservedExportOnError(admin, context, reservation.exportId, async () => {
      await buildReservedPayrollExportPackage(admin, context, reservation);
    }),
  ).rejects.toMatchObject({ code: '' });
  expect(storedReasons).toEqual(['generation_failed']);
});
