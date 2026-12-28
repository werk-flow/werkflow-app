import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';

const role = process.argv[2];
assert.ok(role === 'buero' || role === 'employee');
const parked = {
  organization_id: ORGANIZATION_A,
  status: 'geparkt',
  title: 'Wartung',
  updated_at: '2026-10-01T08:00:00.000Z',
  client_id: null,
  project_id: null,
};
const assigned = [
  { ...parked, id: 'legacy', execution_state: null },
  { ...parked, id: 'paused', execution_state: 'interrupted' },
  { ...parked, id: 'cancelled', execution_state: 'cancelled' },
];
const world = installActionWorld({
  jobs: [...assigned, { ...parked, id: 'unassigned', execution_state: 'not_started' }],
  job_assignments: assigned.map(({ id }) => ({
    id,
    job_id: id,
    organization_id: ORGANIZATION_A,
    user_id: CALLER_ID,
  })),
});
signInAs(world, role);
const { getParkedJobs } = await import('@/lib/jobs/actions');
const result = await getParkedJobs();
assert.ok(result.success);
assert.deepEqual(
  result.jobs.map((job) => job.id),
  role === 'buero' ? ['legacy', 'paused', 'unassigned'] : ['legacy', 'paused'],
);
