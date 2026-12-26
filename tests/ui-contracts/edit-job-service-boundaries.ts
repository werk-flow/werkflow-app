// Stand-in for `@/lib/jobs/actions` as the job edit dialog imports it: the
// focus contract never saves; the relation contract holds its update.
import { holdWrite, unexpectedWrite } from './held-write-boundary';

export async function updateJob(jobId: string, input: unknown) {
  if (!window.uiContractSavedRelations) return unexpectedWrite();
  const refusal = await holdWrite('update-job', { jobId, input });
  return { success: false, error: refusal ?? 'update_failed' };
}

// The job header's handles on its lazily loaded dialogs: the contract renders
// the edit dialog itself, so the handles neither download nor wait.
export const lazyEditJobDialog = {
  useWaiting: (): boolean => false,
  preload: (): void => undefined,
};
export const lazyDeleteJobDialog = { preload: (): void => undefined };
