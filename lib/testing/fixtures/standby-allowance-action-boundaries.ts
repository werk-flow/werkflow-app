// The actual Bereitschaftspauschale save over the in-memory database: only the
// Admin of the active organization sets it; Büro, an employee and a signed-out
// caller reach no database function. A form rendered for another organization
// than the active one is refused; the function gets the caller's own
// organization and the caller as the Admin it checks again. Amounts arrive as
// integer cents. The database's refusals map to the form's codes.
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
  amountCents: 10_000,
  unit: 'week',
  effectiveFrom: '2026-12-01',
  expectedRuleCount: 0,
};
const { saveStandbyAllowance } = await import('@/lib/time-accounts/standby-allowance-actions');

// Signed out: refused before any database access.
world.callerId = null;
assert.deepEqual(await saveStandbyAllowance(save), { success: false, error: 'not_authenticated' });
assert.equal(world.adminClientRequests, 0);

// Büro and an employee are refused before the function call.
for (const role of ['buero', 'employee'] as const) {
  signInAs(world, role);
  assert.deepEqual(await saveStandbyAllowance(save), { success: false, error: 'forbidden' });
}
assert.equal(world.rpcCalls.length, 0, 'a lower role reached the database');

// The Admin of organization A naming organization B is refused before the function call.
signInAs(world, 'admin');
assert.deepEqual(await saveStandbyAllowance({ ...save, organizationId: ORGANIZATION_B }), {
  success: false,
  error: 'organization_changed',
});
assert.equal(world.rpcCalls.length, 0, 'a foreign organization reached the database');

// The Admin's save of their own organization: the function gets it, the caller and the cents.
assert.deepEqual(await saveStandbyAllowance(save), { success: true });
assert.deepEqual(await saveStandbyAllowance({ ...save, amountCents: null, unit: null }), { success: true });
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args]),
  [
    [
      'save_standby_allowance_rule',
      {
        p_actor_id: CALLER_ID,
        p_organization_id: ORGANIZATION_A,
        p_amount_cents: 10_000,
        p_unit: 'week',
        p_effective_from: '2026-12-01',
        p_expected_rule_count: 0,
      },
    ],
    [
      'save_standby_allowance_rule',
      {
        p_actor_id: CALLER_ID,
        p_organization_id: ORGANIZATION_A,
        p_amount_cents: null,
        p_unit: null,
        p_effective_from: '2026-12-01',
        p_expected_rule_count: 0,
      },
    ],
  ],
);

// A fractional, zero or too large amount, an amount without a unit, an unknown unit or an
// impossible date never reaches the database.
world.rpcCalls.length = 0;
for (const [input, error] of [
  [{ ...save, amountCents: 100.5 }, 'invalid_input'],
  [{ ...save, amountCents: 0 }, 'invalid_input'],
  [{ ...save, amountCents: 1_000_001 }, 'invalid_input'],
  [{ ...save, unit: null }, 'invalid_input'],
  [{ ...save, unit: 'month' }, 'invalid_input'],
  [{ ...save, effectiveFrom: '2026-02-30' }, 'invalid_date'],
] as const) {
  assert.deepEqual(await saveStandbyAllowance(input), { success: false, error }, JSON.stringify(input));
}
assert.equal(world.rpcCalls.length, 0);

// The database's refusals: another organization's Admin, a closed period, an unchanged amount, a
// stale form, and a full history; anything else is a failed save.
for (const [error, code] of [
  [{ code: 'P0001', message: 'not_authorized' }, 'forbidden'],
  [{ code: 'WFP01', message: 'period_closed' }, 'period_closed'],
  [{ code: 'P0001', message: 'standby_allowance_unchanged' }, 'no_changes'],
  [{ code: 'P0001', message: 'settings_changed' }, 'settings_changed'],
  [{ code: 'P0001', message: 'standby_allowance_history_full' }, 'history_full'],
  [{ code: 'XX000', message: 'connection lost' }, 'update_failed'],
] as const) {
  world.rpc = () => ({ data: null, error });
  assert.deepEqual(await saveStandbyAllowance(save), { success: false, error: code });
}
