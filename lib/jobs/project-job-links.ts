import type { updateJob } from './actions';
import type { JobEntityOption } from './option-types';
import type { Job } from './types';

export type PickedProjectJob = { id: string; clientId?: string | null };

/** Keep the selected customer's id through a deferred create, including a known empty customer. */
export function pickedProjectJobs(ids: string[], options: JobEntityOption[]): PickedProjectJob[] {
  const customers = new Map(options.map(({ value, clientId }) => [value, clientId]));
  return ids.map((id) => {
    const clientId = customers.get(id);
    return clientId === undefined ? { id } : { id, clientId };
  });
}

/** A job can join only from outside a project, even if a refreshed option now names another project. */
export async function syncProjectJobLinks({
  projectId,
  selected,
  originalJobIds = [],
  updateJob: save,
}: {
  projectId: string;
  selected: PickedProjectJob[];
  originalJobIds?: string[];
  updateJob: typeof updateJob;
}): Promise<{
  linkedJobIds: string[];
  addedJobs: Job[];
  failedJobIds: string[];
  changedMeanwhile: boolean;
  saved: boolean;
}> {
  const original = new Set(originalJobIds);
  const linked = new Set(selected.map(({ id }) => id));
  const changes = [
    ...selected
      .filter(({ id }) => !original.has(id))
      .map(({ id, ...customer }) => ({
        id,
        input: { projectId, expected: { projectId: null, ...customer } },
      })),
    ...originalJobIds
      .filter((id) => !linked.has(id))
      .map((id) => ({
        id,
        input: { projectId: '', expected: { projectId } },
      })),
  ];
  const results = await Promise.allSettled(changes.map(({ id, input }) => save(id, input)));
  const addedJobs: Job[] = [];
  const failedJobIds: string[] = [];
  let changedMeanwhile = false;
  changes.forEach(({ id, input }, index) => {
    const settled = results[index];
    const result = settled?.status === 'fulfilled' ? settled.value : null;
    if (result?.success) {
      if (input.projectId) addedJobs.push(result.job);
      return;
    }
    if (result?.error === 'job_changed') changedMeanwhile = true;
    failedJobIds.push(id);
    if (input.projectId) linked.delete(id);
    else linked.add(id);
  });
  return {
    linkedJobIds: [...linked],
    addedJobs,
    failedJobIds,
    changedMeanwhile,
    saved: failedJobIds.length < changes.length,
  };
}
