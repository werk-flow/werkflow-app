import assert from 'node:assert/strict';
import {
  ORGANIZATION_A,
  ORGANIZATION_B,
  CALLER_ID,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';

const world = installActionWorld({ organization_settings: [] });
const { updateMaintenanceLookahead } = await import('@/lib/maintenance/settings-actions');
for (const role of ['buero', 'employee'] as const) {
  signInAs(world, role);
  await assertRefused(
    world,
    [
      [
        'updateMaintenanceLookahead',
        () => updateMaintenanceLookahead({ organizationId: ORGANIZATION_A, days: 30 }),
      ],
    ],
    { success: false, error: 'not_authorized' },
    'none',
  );
}
signInAs(world, 'admin');
world.rpc = () => ({ data: null, error: null });
assert.deepEqual(await updateMaintenanceLookahead({ organizationId: ORGANIZATION_B, days: 30 }), {
  success: false,
  error: 'not_a_member',
});
assert.equal(world.rpcCalls.length, 0);
// An A form still saves A after another tab selected B, even when the caller belongs to both.
world.memberships = [
  { orgId: ORGANIZATION_A, role: 'admin' },
  { orgId: ORGANIZATION_B, role: 'admin' },
];
world.activeOrganizationCookie = ORGANIZATION_B;
assert.deepEqual(await updateMaintenanceLookahead({ organizationId: ORGANIZATION_A, days: 30 }), {
  success: true,
  days: 30,
});
assert.deepEqual(world.rpcCalls.at(-1), {
  name: 'update_maintenance_lookahead',
  args: {
    p_organization_id: ORGANIZATION_A,
    p_actor_id: CALLER_ID,
    p_lookahead_days: 30,
  },
});
for (const days of [0, 91, 1.5, NaN]) {
  assert.deepEqual(await updateMaintenanceLookahead({ organizationId: ORGANIZATION_A, days }), {
    success: false,
    error: 'invalid_input',
  });
}
assert.equal(world.rpcCalls.length, 1);
