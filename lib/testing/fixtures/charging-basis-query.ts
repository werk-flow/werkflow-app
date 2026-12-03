// Inspect the real PostgREST request; no job result is needed to prove its embed bound.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import { installActionWorld, ORGANIZATION_A, CALLER_ID } from './action-boundary-world';

installActionWorld({});
const requests: URL[] = [];
const client = createClient('http://127.0.0.1:54321', 'synthetic-key', {
  auth: { persistSession: false, autoRefreshToken: false },
  global: {
    fetch: Object.assign(
      async (input: RequestInfo | URL) => {
        requests.push(new URL(input instanceof Request ? input.url : String(input)));
        return new Response('[]', { headers: { 'Content-Type': 'application/json' } });
      },
      { preconnect: fetch.preconnect },
    ),
  },
});
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => client }));
const { readJobByNumber } = await import('@/lib/jobs/job-detail-reads');
await readJobByNumber({ orgId: ORGANIZATION_A, userId: CALLER_ID, isManagerOrAbove: true }, 'A-1', 'test');
assert.equal(requests.length, 1);
assert.equal(
  requests[0]?.searchParams.get('job_charging_bases.limit'),
  '1',
  'the detail query needs at most one charging basis id for presence',
);
