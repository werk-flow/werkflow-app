import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';
import { holdWrite } from './held-write-boundary';
import { answerReads } from './background-read-boundaries';

declare global {
  interface Window {
    /** How often the steps were read. */
    uiContractInstructionReads: number;
    /** Answers the held read of the steps with the list as it was before every write, but for `changes`. */
    uiContractReleaseInstructionRead: (
      changes?: Record<string, Partial<JobInstructionItemWithDetails>>,
    ) => void;
    uiContractFailInstructionRead: () => void;
    /** Who is signed in on this tab, and where; a page mounted from now on belongs to them. */
    uiContractStepViewer?: { orgId: string; userId: string };
  }
}

const viewer = () => window.uiContractStepViewer ?? { orgId: 'org-1', userId: 'user-1' };
export const useOrganization = () => ({ activeOrgId: viewer().orgId });
export const useUserProfile = () => ({ profile: { id: viewer().userId } });

const firstStep: JobInstructionItemWithDetails = {
  id: 'item-1',
  organizationId: 'org-1',
  jobId: 'job-1',
  projectId: null,
  itemKind: 'checklist',
  requirementState: 'required',
  groupLabel: null,
  // An address without a break: the phone shows all of it.
  notes: `https://example.com/${'anleitung'.repeat(12)}`,
  templateApplicationId: null,
  sourceTemplateItemId: null,
  content: 'Absperrventil prüfen',
  sortOrder: 0,
  isCompleted: false,
  completionVersion: 0,
  createdBy: 'user-1',
  createdAt: '2026-10-04T08:00:00.000Z',
  updatedAt: '2026-10-04T08:00:00.000Z',
  lastStatusChangedBy: null,
  lastStatusChangedAt: null,
  creator: null,
  lastStatusChangedByProfile: null,
  evidenceRequirements: [],
  predecessors: [],
};

/** The steps the server knows; no contract changes them. */
export const instructionSteps: JobInstructionItemWithDetails[] = [
  firstStep,
  { ...firstStep, id: 'item-2', content: 'Leitung entleeren', sortOrder: 1 },
];

const savedVersions = new Map<string, number>();

/** Holds the write; an accepted one answers with the changed step. */
async function saveStep(
  kind: string,
  input: { itemId: string } & Partial<Pick<JobInstructionItemWithDetails, 'isCompleted' | 'content'>>,
) {
  const error = await holdWrite(kind, input);
  if (error !== null) return { success: false, error };
  const { itemId, ...change } = input;
  const step = instructionSteps.find(({ id }) => id === itemId);
  // As the database counts it: every change of a step's state raises its version.
  const isTick = change.isCompleted !== undefined;
  const completionVersion = (savedVersions.get(itemId) ?? 0) + (isTick ? 1 : 0);
  savedVersions.set(itemId, completionVersion);
  const item = { ...step, ...change, completionVersion };
  return { success: true, item, ...(isTick && { tickedAt: step?.updatedAt }) };
}

// The instruction list's server actions. The hydration contracts only tick, edit and move a step,
// so any other call is a contract failure rather than a silent network stand-in.
function unexpectedCall(name: string): never {
  throw new Error(`${name} is not part of the instruction hydration contract`);
}

export const getJobInstructionItems = (): never => unexpectedCall('getJobInstructionItems');
export const getProjectInstructionItems = (): never => unexpectedCall('getProjectInstructionItems');
export const createJobInstructionItem = (): never => unexpectedCall('createJobInstructionItem');
export const createProjectInstructionItem = (): never => unexpectedCall('createProjectInstructionItem');
export const updateJobInstructionItemContent = (input: { itemId: string; content: string }) =>
  saveStep('updateJobInstructionItemContent', input);
export const deleteJobInstructionItem = (): never => unexpectedCall('deleteJobInstructionItem');
export const toggleJobInstructionItemCompletion = (input: { itemId: string; isCompleted: boolean }) =>
  saveStep('toggleJobInstructionItemCompletion', input);
export async function reorderJobInstructionItems(input: { jobId: string; itemIds: string[] }) {
  const error = await holdWrite('reorderJobInstructionItems', input);
  return error === null ? { success: true } : { success: false, error };
}
export const reorderProjectInstructionItems = (): never => unexpectedCall('reorderProjectInstructionItems');
export const updateInstructionItemDetails = (): never => unexpectedCall('updateInstructionItemDetails');

window.uiContractInstructionReads = 0;

answerReads({
  // Stays in flight until the spec releases it: a refused step shows its message before that.
  'instruction-items': () => {
    window.uiContractInstructionReads += 1;
    return new Promise((resolve) => {
      window.uiContractFailInstructionRead = () => resolve({ success: false, error: 'fetch_failed' });
      window.uiContractReleaseInstructionRead = (changes = {}) =>
        resolve({
          success: true,
          items: instructionSteps.map((step) => ({ ...step, ...changes[step.id] })),
        });
    });
  },
});
