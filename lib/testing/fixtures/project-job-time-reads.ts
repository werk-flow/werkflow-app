import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';

const projectId = '8d000000-0000-4000-8000-000000000001';
const jobIds = [
  '8d000000-0000-4000-8000-000000000011',
  '8d000000-0000-4000-8000-000000000012',
  '8d000000-0000-4000-8000-000000000013',
];

const world = installActionWorld({
  projects: [{ id: projectId, organization_id: ORGANIZATION_A }],
  jobs: jobIds.map((id) => ({ id, organization_id: ORGANIZATION_A, project_id: projectId })),
  job_assignments: [
    {
      id: '8d000000-0000-4000-8000-000000000021',
      organization_id: ORGANIZATION_A,
      job_id: jobIds[1],
      user_id: CALLER_ID,
    },
  ],
});
world.rpc = () => ({ data: [], error: null });
const projections = () =>
  world.rpcCalls.map(({ name, args }) => [name, args.p_organization_id, args.p_job_ids, args.p_user_ids]);
const rpc = 'read_job_time_correction_applications';
const { getTimeEntriesForProjectJobs } = await import('@/lib/time-tracking/entry-read-actions');

signInAs(world, 'admin');
assert.deepEqual(await getTimeEntriesForProjectJobs(projectId), {
  success: true,
  jobs: jobIds.map((jobId) => ({ jobId, entries: [] })),
});
assert.deepEqual(projections(), [[rpc, ORGANIZATION_A, jobIds, undefined]]);

world.rpcCalls.length = 0;
signInAs(world, 'employee');
assert.deepEqual(await getTimeEntriesForProjectJobs(projectId), {
  success: true,
  jobs: [{ jobId: jobIds[1], entries: [] }],
});
assert.deepEqual(projections(), [[rpc, ORGANIZATION_A, [jobIds[1]], [CALLER_ID]]]);
