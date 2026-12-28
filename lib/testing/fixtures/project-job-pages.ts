import assert from 'node:assert/strict';
import { ROW_PAGE_SIZE } from '@/lib/supabase/query-batches';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';

const projectId = '8d000000-0000-4000-8000-000000000001';
const jobs = Array.from({ length: ROW_PAGE_SIZE + 1 }, (_, index) => ({
  id: `8e000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  organization_id: ORGANIZATION_A,
  project_id: projectId,
}));
const lastJob = jobs.at(-1);
assert.ok(lastJob);
const entries = ['clock_in', 'clock_out'].map((entry_type, index) => {
  const timestamp = `2026-03-02T0${7 + index}:00:00.000Z`;
  return {
    id: `8f000000-0000-4000-8000-00000000000${index}`,
    organization_id: ORGANIZATION_A,
    user_id: CALLER_ID,
    job_id: lastJob.id,
    entry_type,
    timestamp,
    status: 'approved',
    is_manual: false,
    created_at: timestamp,
    updated_at: timestamp,
  };
});
const world = installActionWorld({
  projects: [{ id: projectId, organization_id: ORGANIZATION_A }],
  jobs,
  time_entries: entries,
});
const { getTimeEntriesForProjectJobs } = await import('@/lib/time-tracking/entry-read-actions');
signInAs(world, 'admin');
const result = await getTimeEntriesForProjectJobs(projectId);
assert.ok(result.success);
assert.deepEqual(
  result.jobs.find((job) => job.jobId === lastJob.id)?.entries.map((entry) => entry.id),
  entries.map((entry) => entry.id),
);
assert.deepEqual(
  result.jobs.map((job) => job.jobId),
  jobs.map((job) => job.id),
);

world.readAnswers.set('jobs', () => {
  world.failingTables.add('jobs');
  return { data: jobs.slice(0, ROW_PAGE_SIZE), error: null };
});
assert.deepEqual(await getTimeEntriesForProjectJobs(projectId), { success: false, error: 'fetch_failed' });
