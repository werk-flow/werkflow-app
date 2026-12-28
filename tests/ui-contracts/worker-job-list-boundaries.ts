import { unexpectedWrite } from './held-write-boundary';

export const createJob = unexpectedWrite;
export const createProject = unexpectedWrite;
export const deleteJob = unexpectedWrite;
export const deleteProject = unexpectedWrite;
export const downloadWorkBillingPartiesSection = unexpectedWrite;
export const AuftraegeCreateDialogs = unexpectedWrite;

export async function readInBackground(kind: string) {
  if (kind === 'project-details') return { success: true, details: { jobs: [] } };
  throw new Error(`Unexpected work list read: ${kind}`);
}
