import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
const world = installActionWorld({});
const { recordMaintenanceBillingDecision, reverseMaintenanceBillingDecision } = await import(
  '@/lib/maintenance/billing-actions'
);
const { getMaintenanceBillingPage } = await import('@/lib/maintenance/billing-reads');
const jobId = '47400000-0000-4000-8000-000000000001';
const decisionId = '47400000-0000-4000-8000-000000000002';
const key = '47400000-0000-4000-8000-000000000003';
const decision = { jobId, idempotencyKey: key, kind: 'nicht_abzurechnen', reason: 'Im Vertrag enthalten' };
const reversal = { jobId, decisionId, idempotencyKey: key, reason: 'Falsche Zuordnung' };
const query = { organizationId: ORGANIZATION_A, search: '', page: 1, settled: false };
for (const assigned of [false, true]) {
  world.tables.job_assignments = assigned
    ? [{ organization_id: ORGANIZATION_A, job_id: jobId, user_id: CALLER_ID }]
    : [];
  signInAs(world, 'employee');
  for (const result of [
    await recordMaintenanceBillingDecision(decision),
    await reverseMaintenanceBillingDecision(reversal),
    await getMaintenanceBillingPage(query),
  ]) {
    assert.deepEqual(result, { success: false, error: 'not_authorized' });
  }
}
assert.equal(world.adminClientRequests, 0);
signInAs(world, 'buero');
assert.deepEqual(await getMaintenanceBillingPage({ ...query, organizationId: ORGANIZATION_B }), {
  success: false,
  error: 'not_authorized',
});
world.rpc = ({ args }) => {
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  assert.equal(args.p_actor_id, CALLER_ID);
  return { data: null, error: { code: 'P0001', message: 'maintenance_billing_visit_not_found' } };
};
assert.deepEqual(await recordMaintenanceBillingDecision(decision), {
  success: false,
  error: 'maintenance_billing_visit_not_found',
});
assert.deepEqual(await reverseMaintenanceBillingDecision(reversal), {
  success: false,
  error: 'maintenance_billing_visit_not_found',
});
assert.equal(world.rpcCalls.length, 2);

world.rpc = ({ args }) => {
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  return { data: { total: 0, openCount: 0, rows: [] }, error: null };
};
assert.deepEqual(await getMaintenanceBillingPage(query), {
  success: true,
  page: { total: 0, openCount: 0, rows: [] },
});
world.rpc = ({ name, args }) => {
  assert.equal(args.p_actor_id, CALLER_ID);
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  assert.equal(args.p_job_id, jobId);
  assert.equal(args.p_idempotency_key, key);
  if (name === 'reverse_maintenance_billing_decision') {
    assert.equal(args.p_decision_id, decisionId);
    assert.equal(args.p_reason, reversal.reason);
  } else {
    assert.equal(args.p_kind, decision.kind);
    assert.equal(args.p_reason, decision.reason);
  }
  return { data: decisionId, error: null };
};
assert.deepEqual(await recordMaintenanceBillingDecision(decision), { success: true, decisionId });
assert.deepEqual(await reverseMaintenanceBillingDecision(reversal), { success: true, decisionId });
