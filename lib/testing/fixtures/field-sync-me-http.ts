// The phone's read of its own person (GET /api/field-sync/v1/me) over the
// in-memory world: the caller's name, the selected organization and the
// memberships whose access is operational. Nothing of an organization the
// caller is not in may appear, nor an email or another person; a check or a
// read that cannot complete is a retry, never a refusal and never a shorter list.
import assert from 'node:assert/strict';
import { fieldSyncMeSchema } from '@werkflow/contracts/me';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  type ActionWorld,
} from './action-boundary-world';

const FOREIGN = '20000000-0000-4000-8000-00000000000c';
const world = installActionWorld({
  profiles: [
    { id: '30000000-0000-4000-8000-000000000002', first_name: 'FREMDE', last_name: 'PERSON' },
    { id: CALLER_ID, first_name: ' Jonas ', last_name: 'Weber' },
  ],
});
// Only the bearer token establishes identity on the route.
world.callerId = null;
world.accessTokens = { token: CALLER_ID, unanswered: null };
const inA = { orgId: ORGANIZATION_A, role: 'employee', name: 'Betrieb A' } as const;
const inB = { orgId: ORGANIZATION_B, role: 'buero', name: 'Betrieb B' } as const;
const { GET, HEAD } = await import('@/app/api/field-sync/v1/me/route');

const read = (memberships: ActionWorld['memberships'], headers: Record<string, string> = {}) => {
  world.memberships = memberships;
  return GET(
    new Request('http://localhost/api/field-sync/v1/me', {
      headers: { authorization: 'Bearer token', ...headers },
    }),
  );
};
const organization = (id: string) => ({ 'x-werkflow-organization': id });
async function readMe(...asked: Parameters<typeof read>) {
  const response = await read(...asked);
  const text = await response.text();
  assert.equal(response.status, 200, text);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  for (const hidden of ['@', 'FREMDE', FOREIGN]) assert.ok(!text.includes(hidden), `${hidden} stays out`);
  const body: unknown = JSON.parse(text);
  const me = fieldSyncMeSchema.parse(body);
  assert.deepEqual(body, me, 'nothing but the contract is sent');
  return me;
}
async function refused(response: Response, status: number, verdict: object) {
  assert.equal(response.status, status);
  assert.deepEqual(await response.json(), verdict);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
}

// The whole answer, with the role of each membership and the organization the header chose.
const listedA = { organizationId: ORGANIZATION_A, name: 'Betrieb A', role: 'employee' };
const listedB = { organizationId: ORGANIZATION_B, name: 'Betrieb B', role: 'buero' };
assert.deepEqual(await readMe([inA, inB], organization(ORGANIZATION_B)), {
  userId: CALLER_ID,
  name: 'Jonas Weber',
  organizationId: ORGANIZATION_B,
  memberships: [listedA, listedB],
});

// Another organization's id selects nothing and names nothing of it, for the lowest role and the highest.
for (const role of ['employee', 'admin'] as const) {
  const foreign = await readMe([{ ...inA, role }], organization(FOREIGN));
  assert.equal(foreign.organizationId, ORGANIZATION_A);
  assert.deepEqual(foreign.memberships, [{ ...listedA, role }]);
}
await refused(await read([inA], organization('betrieb-a')), 400, { outcome: 'rejected', code: 'invalid' });

// A suspended or removed membership is neither listed nor selected, also when the phone still names it.
for (const lost of [[inA, { ...inB, accessState: 'suspended' } as const], [inA]]) {
  const left = await readMe(lost, organization(ORGANIZATION_B));
  assert.equal(left.organizationId, ORGANIZATION_A);
  assert.deepEqual(left.memberships, [listedA]);
}
const forbidden = { outcome: 'rejected', code: 'forbidden' };
await refused(await read([]), 403, forbidden);
await refused(await read([{ ...inA, accessState: 'suspended' }]), 403, forbidden);

// A token Auth refuses asks for a new one; Auth or a read without an answer is a retry.
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const retry = { outcome: 'retry', code: 'unavailable' };
await refused(await read([inA], bearer('revoked')), 401, { outcome: 'retry', code: 'unauthenticated' });
await refused(await read([inA], bearer('unanswered')), 503, retry);
world.failingTables.add('profiles');
await refused(await read([inA]), 503, retry);
world.failingTables.clear();

// An unchanged answer is a 304, but only after the caller was authorized again.
const etag = (await read([inA])).headers.get('etag');
assert.ok(etag);
assert.equal((await read([inA], { 'if-none-match': etag })).status, 304);
assert.equal((await read([inA, inB], { 'if-none-match': etag })).status, 200);
await refused(await read([], { 'if-none-match': etag }), 403, forbidden);
assert.equal((await HEAD()).status, 405);

// Without a stored name the phone is told so instead of an empty one.
world.tables.profiles = [{ id: CALLER_ID, first_name: null, last_name: ' ' }];
assert.equal((await readMe([inA])).name, null);
world.tables.profiles = [];
assert.equal((await readMe([inA])).name, null);
console.info('own person invariants passed');
