// The real note action of „Was WerkFlow KI sich merkt“ over the in-memory database
// (werk-flow/werkflow-planning#538): every role writes only its own note in the
// organization it is a member of, as itself; a foreign organization's id, a
// suspended member and a signed-out caller write nothing.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';

const world = installActionWorld({});
world.rpc = ({ name }) => {
  assert.equal(name, 'save_person_memory');
  return { data: 2, error: null };
};
const { savePersonMemory } = await import('@/lib/ai/memory/actions');
const save = (organizationId: string) =>
  savePersonMemory({ organizationId, expectedVersion: 1, content: 'Kurze Antworten, bitte.' });

async function assertRefused(error: string, organizationId: string = ORGANIZATION_A): Promise<void> {
  const calls = world.rpcCalls.length;
  assert.deepEqual(await save(organizationId), { success: false, error });
  assert.equal(world.rpcCalls.length, calls, `${error} still wrote a note`);
}

world.callerId = null;
await assertRefused('not_authenticated');

// A member of A names B, whose member they are not: refused, whatever the cookie says.
signInAs(world, 'employee');
world.activeOrganizationCookie = ORGANIZATION_B;
await assertRefused('not_a_member', ORGANIZATION_B);

signInAs(world, 'employee');
world.memberships = [{ orgId: ORGANIZATION_A, role: 'employee', accessState: 'suspended' }];
await assertRefused('not_a_member');

// Every role writes its own note in its own organization, never one the input names.
for (const role of ['admin', 'buero', 'employee'] as const) {
  signInAs(world, role);
  world.rpcCalls.length = 0;
  assert.deepEqual(await save(ORGANIZATION_A), { success: true, version: 2 });
  assert.deepEqual(
    world.rpcCalls.map((call) => [call.args.p_organization_id, call.args.p_user_id]),
    [[ORGANIZATION_A, CALLER_ID]],
    `${role} must write their own note in their organization`,
  );
}

// A note over the cap never reaches the database.
signInAs(world, 'buero');
const calls = world.rpcCalls.length;
assert.deepEqual(
  await savePersonMemory({ organizationId: ORGANIZATION_A, expectedVersion: 1, content: 'ä'.repeat(1001) }),
  { success: false, error: 'invalid_input' },
);
assert.equal(world.rpcCalls.length, calls, 'a note over the cap must not be written');

// A version the retention job removed meanwhile is refused as gone, not as a changed note.
signInAs(world, 'buero');
world.rpc = () => ({ data: null, error: { message: 'ai_memory_version_not_found' } });
assert.deepEqual(
  await savePersonMemory({ organizationId: ORGANIZATION_A, expectedVersion: 3, restoreVersion: 1 }),
  { success: false, error: 'memory_version_gone' },
);
