import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import type { ResponsibilityRuntimeState } from '@/lib/responsibilities/server';
import type { Database } from '@werkflow/database-types';

let holderReads = 0;
let runtimeStateReads = 0;
let queryReads = 0;
const admin = createClient<Database>('http://localhost:54321', 'fixture-key', {
  auth: { persistSession: false, autoRefreshToken: false },
  global: {
    fetch: Object.assign(
      async (target: Parameters<typeof fetch>[0]) => {
        queryReads++;
        const url = new URL(String(target));
        assert.equal(url.searchParams.get('organization_id'), 'eq.00000000-0000-4000-8000-0000000000d1');
        return new Response('[]', { headers: { 'content-type': 'application/json' } });
      },
      { preconnect: fetch.preconnect },
    ),
  },
});
mock.module('server-only', () => ({}));
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => admin }));
mock.module('@/lib/responsibilities/server', () => ({
  authorizeResponsibilityForTarget: async () => {
    throw new Error('No mutation authorization expected.');
  },
  getEffectiveResponsibilityHolderForActor: async () => {
    holderReads++;
    return null;
  },
  // A successful read of an organization without responsibility holders: the
  // projection must resolve visibility through the holder lookup, not this state.
  loadResponsibilityRuntimeState: async (): Promise<ResponsibilityRuntimeState> => {
    runtimeStateReads++;
    return { members: [], people: [], configurations: [], delegations: [] };
  },
}));
const { readProvisionalTimeCorrectionProjection } = await import(
  '@/lib/time-corrections/provisional-projection-read'
);
// Every caller established this identity and membership before it reads.
const caller = (role: 'admin' | 'buero' | 'employee') => ({
  userId: '00000000-0000-4000-8000-0000000000d2',
  orgId: '00000000-0000-4000-8000-0000000000d1',
  role,
  isManagerOrAbove: role !== 'employee',
});
const window = { from: '2026-06-01T00:00:00Z', to: '2026-06-30T23:59:59Z' };
for (const managerRole of ['admin', 'buero'] as const) {
  assert.deepEqual(await readProvisionalTimeCorrectionProjection(caller(managerRole), window), {
    entries: [],
    sources: [],
  });
  assert.equal(holderReads, 0, 'manager visibility does not depend on an approval holder');
}
const employee = caller('employee');
await readProvisionalTimeCorrectionProjection(employee, {
  ...window,
  userId: '00000000-0000-4000-8000-0000000000d2',
});
assert.equal(holderReads, 0, 'own-subject visibility needs no approval holder');
const beforeForeign = queryReads;
assert.deepEqual(
  await readProvisionalTimeCorrectionProjection(employee, {
    ...window,
    userId: '00000000-0000-4000-8000-0000000000d3',
  }),
  { entries: [], sources: [] },
);
assert.equal(queryReads, beforeForeign, 'an explicit foreign subject is denied before reading');
await readProvisionalTimeCorrectionProjection(employee, window);
assert.equal(holderReads, 1, 'the unfiltered employee view retains delegated approval resolution');
assert.equal(runtimeStateReads, 0, 'the projection resolves approval scope through the holder lookup only');
