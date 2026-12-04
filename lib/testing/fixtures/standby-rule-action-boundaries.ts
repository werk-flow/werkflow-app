// The actual standby-rule save over the in-memory database: only the Admin of
// the active organization switches the rule; Büro, an employee and a signed-out
// caller reach no database function. A form rendered for another organization
// than the active one is refused; the function gets the caller's own
// organization and the caller as the Admin it checks again. The database's refusals map to the form's codes.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';

const world = installActionWorld({});
const save = {
  organizationId: ORGANIZATION_A,
  countsAsWorkingTime: false,
  effectiveFrom: '2026-12-01',
  expectedRuleCount: 1,
};
const { saveStandbyRule } = await import('@/lib/time-tracking/standby-rule-actions');

// Signed out: refused before any database access.
world.callerId = null;
assert.deepEqual(await saveStandbyRule(save), { success: false, error: 'not_authenticated' });
assert.equal(world.adminClientRequests, 0);

// Büro and an employee are refused before the function call.
for (const role of ['buero', 'employee'] as const) {
  signInAs(world, role);
  assert.deepEqual(await saveStandbyRule(save), { success: false, error: 'forbidden' });
}
assert.equal(world.rpcCalls.length, 0, 'a lower role reached the database');

// The Admin of organization A naming organization B, as a form left open from another
// tab would, is refused before the function call.
signInAs(world, 'admin');
assert.deepEqual(await saveStandbyRule({ ...save, organizationId: ORGANIZATION_B }), {
  success: false,
  error: 'organization_changed',
});
assert.equal(world.rpcCalls.length, 0, 'a foreign organization reached the database');

// The Admin's save of their own organization: the function gets it and the caller.
assert.deepEqual(await saveStandbyRule(save), { success: true });
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args]),
  [
    [
      'save_standby_working_time_rule',
      {
        p_actor_id: CALLER_ID,
        p_organization_id: ORGANIZATION_A,
        p_counts_as_working_time: false,
        p_effective_from: '2026-12-01',
        p_expected_rule_count: 1,
      },
    ],
  ],
);

// An impossible date or a malformed input never reaches the database.
world.rpcCalls.length = 0;
assert.deepEqual(await saveStandbyRule({ ...save, effectiveFrom: '2026-02-30' }), {
  success: false,
  error: 'invalid_date',
});
assert.deepEqual(await saveStandbyRule({ ...save, countsAsWorkingTime: 'yes' }), {
  success: false,
  error: 'invalid_input',
});
// A start on or before the carried-over rule's 1 January 1970 would lose to it from that day on.
for (const effectiveFrom of ['1970-01-01', '1969-12-31']) {
  assert.deepEqual(
    await saveStandbyRule({ ...save, effectiveFrom }),
    { success: false, error: 'date_too_early' },
    `a switch from ${effectiveFrom} was sent`,
  );
}
assert.equal(world.rpcCalls.length, 0);
assert.deepEqual(await saveStandbyRule({ ...save, effectiveFrom: '1970-01-02' }), { success: true });
world.rpcCalls.length = 0;

// The database's refusals: another organization's Admin, a closed period, an unchanged rule, a stale
// form, and a full history, which no retry helps; anything else is a failed save.
for (const [error, code] of [
  [{ code: 'P0001', message: 'not_authorized' }, 'forbidden'],
  [{ code: 'WFP01', message: 'period_closed' }, 'period_closed'],
  [{ code: 'P0001', message: 'standby_rule_unchanged' }, 'no_changes'],
  [{ code: 'P0001', message: 'settings_changed' }, 'settings_changed'],
  [{ code: 'P0001', message: 'standby_rule_history_full' }, 'history_full'],
  [{ code: 'XX000', message: 'connection lost' }, 'update_failed'],
] as const) {
  world.rpc = () => ({ data: null, error });
  assert.deepEqual(await saveStandbyRule(save), { success: false, error: code });
}
