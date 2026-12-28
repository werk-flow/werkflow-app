import { readInBackground as readFixture } from './background-read-boundaries';
import { unexpectedWrite } from './held-write-boundary';

export { createJob } from './warning-download-boundaries';
export const createProject = unexpectedWrite;
export const deleteJob = unexpectedWrite;
export const deleteProject = unexpectedWrite;
export const downloadWorkBillingPartiesSection = unexpectedWrite;

export async function readInBackground(...args: Parameters<typeof readFixture>) {
  const [kind, input] = args;
  if (kind === 'work-list-preview' && typeof input === 'object' && input && 'targetType' in input) {
    const type = String(input.targetType);
    window.workPreviewReads.push(type);
    if (window.failWorkPreview) {
      window.failWorkPreview = false;
      return { success: false, error: 'load_failed' };
    }
    return type === 'job'
      ? { success: true, address: 'Hafenweg 12', lead: null }
      : { success: true, address: 'Musterweg 1', lead: window.workLead ?? 'Kim Muster' };
  }

  if (kind === 'next-project-number') return { success: true, projectNumber: 'P1' };
  if (kind === 'project-details') return { success: true, details: { jobs: [] } };
  return readFixture(...args);
}

declare global {
  interface Window {
    workPreviewReads: string[];
    workLead?: string;
    failWorkPreview?: boolean;
    failedWorkCount?: boolean;
  }
}
window.workPreviewReads = [];
