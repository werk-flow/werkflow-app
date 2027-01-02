// The office project page's Server Actions and the reads of its sections.
import type { UpdateJobInput } from '@/lib/jobs/actions';
import type { UpdateJobResult } from '@/lib/jobs/types';
import { answerReads } from './background-read-boundaries';
import { job } from './example-job';
import { holdWrite, unexpectedWrite } from './held-write-boundary';

export { updateProject } from './warning-download-boundaries';
export async function updateJob(jobId: string, input: UpdateJobInput): Promise<UpdateJobResult> {
  if (jobId === job.id) {
    window.uiContractWrites.calls.push({ kind: 'update-job', input: { jobId, input } });
    return { success: true, job: { ...job, projectId: input.projectId ?? null } };
  }
  const refusal = await holdWrite('update-job', { jobId, input });
  return { success: false, error: refusal ?? 'update_failed' };
}
export const deleteProject = unexpectedWrite;
export const setProjectCapabilityRequirements = unexpectedWrite;

answerReads({
  'project-capability-requirements': () => ({ success: true, data: { capabilities: [], requirements: [] } }),
  'project-job-time-entries': () => ({ success: true, jobs: [] }),
  'work-request-entries': () => ({
    success: true,
    entries: window.uiContractOfficeProject?.empty
      ? []
      : [
          {
            id: 'attached-request',
            requestId: 'later-request',
            requestNumber: 'AN-2026-057',
            summary: 'Zusätzlicher Heizkörper im Büro',
            details: 'Bitte vor dem Einbau anrufen.',
            createdAt: '2027-01-12T09:15:00.000Z',
            actorName: 'Kim Beispiel',
          },
        ],
  }),
});
