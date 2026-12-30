import { readInBackground as readFixture } from './background-read-boundaries';
import type { CreateJobInput } from '@/lib/jobs/actions';
import type { CreateJobResult } from '@/lib/jobs/types';
import { holdWrite, unexpectedWrite } from './held-write-boundary';
// These two import each other. The other order reads `job` before it exists.
import { createJob as createWarnedJob } from './warning-download-boundaries';
import { job } from './edit-job-boundaries';

export const CREATED_JOB_ID = 'created';
export const createdJob = () => ({
  ...job,
  id: CREATED_JOB_ID,
  jobNumber: 'AUF-2026-157',
  title: 'Ventil tauschen',
});

export async function createJob(input: CreateJobInput): Promise<CreateJobResult> {
  if (window.uiContractWarnings) return createWarnedJob(input);
  return (await holdWrite('create-job', input))
    ? { success: false, error: 'unexpected_error' }
    : { success: true, job: createdJob() };
}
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
  }
}
window.workPreviewReads = [];
