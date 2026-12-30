// The actual job route and run over in-memory database functions (werk-flow/werkflow-planning#1281). Without the cron
// secret nothing runs. The run applies every due case page by page, each in its own organization, goes on past a failed
// one, answers a server error then, and its body and logs carry counts and codes only. supabase/tests/photo_case_retention.sql
// proves the periods.
import assert from 'node:assert/strict';
import { mock, spyOn } from 'bun:test';
import * as nextServer from 'next/server';

const secret = 'synthetic-cron-secret-0123456789abcdef';
const privateText = 'Rita Sommer, Musterweg 5, 0170 1234567';
const id = (index: number): string => `12840000-0000-4000-8000-${String(index).padStart(12, '0')}`;
// Cases alternate between two organizations by the last digit of their id.
const organizationOf = (caseId: string): string => id(Number(caseId.at(-1)) % 2 === 0 ? 900 : 901);

let due: string[] = [];
let outcomes = new Map<string, 'case_deleted' | 'photos_deleted' | 'not_due' | 'fail'>();
let listFails = false;
let listCalls = 0;
const applied: string[] = [];
const started = Promise.withResolvers<void>();
const stalled = Promise.withResolvers<void>();
const logged: string[] = [];
console.error = (...parts: unknown[]) => {
  logged.push(parts.map((part) => JSON.stringify(part)).join(' '));
};

const failure = { data: null, error: { code: '57014', message: privateText } };
mock.module('server-only', () => ({}));
mock.module('next/server', () => ({ ...nextServer, connection: async () => {} }));
mock.module('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name === 'list_photo_cases_due_for_retention') {
        listCalls += 1;
        if (listFails) return failure;
        const after = typeof args.p_after === 'string' ? args.p_after : '';
        const page = due.filter((caseId) => caseId > after).slice(0, Number(args.p_limit));
        return {
          data: page.map((caseId) => ({ id: caseId, organization_id: organizationOf(caseId) })),
          error: null,
        };
      }
      assert.equal(name, 'apply_photo_case_retention');
      const caseId = String(args.p_case_id);
      assert.equal(
        args.p_organization_id,
        organizationOf(caseId),
        'the deletion left the organization of its case',
      );
      applied.push(caseId);
      const outcome = outcomes.get(caseId);
      if (outcome === 'fail') {
        if (caseId === id(1)) {
          started.resolve();
          await stalled.promise;
          throw new Error(privateText);
        }
        return failure;
      }
      due = due.filter((entry) => entry !== caseId);
      return { data: outcome, error: null };
    },
  }),
}));

const { GET } = await import('../../../app/api/photo-case-retention/route');
const call = (authorization?: string) =>
  GET(
    new Request('https://app.example.test/api/photo-case-retention', {
      headers: authorization ? { authorization } : {},
    }),
  );

// Without a configured secret nothing runs, and the operator sees a server error. Without the right one there is no route.
delete process.env.CRON_SECRET;
assert.equal((await call(`Bearer ${secret}`)).status, 503);
process.env.CRON_SECRET = secret;
for (const authorization of [undefined, 'Bearer wrong', secret])
  assert.equal((await call(authorization)).status, 404, `${authorization} reached the run`);
assert.equal(listCalls + applied.length, 0, 'a refused request ran the job');
logged.length = 0;

// More due cases than one page, and the failed ones stand on both sides of the page's end.
const cases = Array.from({ length: 203 }, (_, index) => id(index + 1));
// Start above the slow cases. After wrapping, neither skip the cursor itself nor retry failures above it.
spyOn(crypto, 'randomUUID').mockReturnValue('12840000-0000-4000-8000-000000000200');
due = cases;
outcomes = new Map(
  cases.map((caseId, index) => [caseId, index % 2 === 0 ? 'case_deleted' : 'photos_deleted']),
);
outcomes.set(id(1), 'fail');
outcomes.set(id(200), 'fail');
outcomes.set(id(202), 'not_due');
outcomes.set(id(203), 'fail');
const running = call(`Bearer ${secret}`);
await started.promise;
assert.ok(applied.includes(id(201)), 'every run started with the same slow cases');
assert.ok(applied.includes(id(2)), 'a stalled deletion held up the next customer');
stalled.resolve();
const partly = await running;
assert.equal(partly.status, 500);
assert.equal(partly.headers.get('cache-control'), 'no-store');
assert.deepEqual(await partly.json(), { ok: false, casesDeleted: 100, photosDeleted: 99, failed: 3 });
assert.deepEqual(
  applied,
  [...cases.slice(200), ...cases.slice(0, 200)],
  'the run left out a case, or took one twice',
);
assert.equal(logged.length, 3);
assert.ok(
  logged.every((line) => !line.includes('Sommer') && !line.includes(id(1)) && !line.includes(id(200))),
  'a log line carried the customer or a case',
);

// The next run takes only what is left.
applied.length = 0;
outcomes = new Map(due.map((caseId) => [caseId, 'case_deleted']));
const repeated = await call(`Bearer ${secret}`);
assert.equal(repeated.status, 200);
assert.deepEqual(await repeated.json(), { ok: true, casesDeleted: 3, photosDeleted: 0, failed: 0 });
assert.deepEqual(applied, [id(203), id(1), id(200)]);

listFails = true;
const unlisted = await call(`Bearer ${secret}`);
assert.equal(unlisted.status, 500);
assert.deepEqual(await unlisted.json(), { ok: false, casesDeleted: 0, photosDeleted: 0, failed: 0 });
