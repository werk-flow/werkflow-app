// The office project page's Server Actions that its contracts never submit, and the reads of its sections.
import { answerReads } from './background-read-boundaries';
import { unexpectedWrite } from './held-write-boundary';

export const updateJob = unexpectedWrite;
export const updateProject = unexpectedWrite;
export const deleteProject = unexpectedWrite;
export const setProjectCapabilityRequirements = unexpectedWrite;

answerReads({
  'project-capability-requirements': () => ({ success: true, data: { capabilities: [], requirements: [] } }),
  'project-job-time-entries': () => ({ success: true, jobs: [] }),
  'work-request-entries': () => ({ success: true, entries: [] }),
});
