import { readInBackground as readFixture } from './background-read-boundaries';
import { unexpectedWrite } from './held-write-boundary';

export { createJob } from './warning-download-boundaries';
export const createProject = unexpectedWrite;
export const deleteJob = unexpectedWrite;
export const deleteProject = unexpectedWrite;
export const downloadWorkBillingPartiesSection = unexpectedWrite;

export async function readInBackground(...args: Parameters<typeof readFixture>) {
  const [kind] = args;
  if (kind === 'next-project-number') return { success: true, projectNumber: 'P1' };
  if (kind === 'project-details') return { success: true, details: { jobs: [] } };
  return readFixture(...args);
}
