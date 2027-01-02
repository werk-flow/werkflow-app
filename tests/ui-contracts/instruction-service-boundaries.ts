import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';
import { holdWrite } from './held-write-boundary';
import { answerReads } from './background-read-boundaries';

/** What differs from the steps before every write: a changed step, a new one, or null for a deleted one. */
export type StepChanges = Record<string, Partial<JobInstructionItemWithDetails> | null>;

declare global {
  interface Window {
    /** How often the steps were read. */
    uiContractInstructionReads: number;
    /** Answers the held read of the steps with the list as it was before every write, but for `changes`. */
    uiContractReleaseInstructionRead: (changes?: StepChanges) => void;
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
  creator: { userId: 'user-1', firstName: 'Anne', lastName: 'Alt', email: null, avatarPath: null },
  lastStatusChangedByProfile: null,
  evidenceRequirements: [],
  predecessors: [],
};

/** The steps the server knows; no contract changes them. */
export const instructionSteps: JobInstructionItemWithDetails[] = [
  firstStep,
  { ...firstStep, id: 'item-2', content: 'Leitung entleeren', sortOrder: 1 },
];

export function stepsWith(changes: StepChanges): JobInstructionItemWithDetails[] {
  const added = Object.keys(changes).filter((id) => !instructionSteps.some((step) => step.id === id));
  return [...instructionSteps, ...added.map((id) => ({ ...firstStep, id }))].flatMap((step) => {
    const change = changes[step.id];
    return change === null ? [] : [{ ...step, ...change }];
  });
}

const savedVersions = new Map<string, number>();

/** Holds the write; an accepted one answers with the changed step. */
async function saveStep(
  kind: string,
  input: { itemId: string } & Partial<Pick<JobInstructionItemWithDetails, 'isCompleted' | 'content'>>,
) {
  const error = await holdWrite(kind, input);
  if (error === 'transport') throw new TypeError('Failed to fetch');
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

// The instruction list's server actions. The contracts only add, tick, edit, move and delete a step,
// so any other call is a contract failure rather than a silent network stand-in.
function unexpectedCall(name: string): never {
  throw new Error(`${name} is not part of the instruction hydration contract`);
}

export const getJobInstructionItems = (): never => unexpectedCall('getJobInstructionItems');
export const getProjectInstructionItems = (): never => unexpectedCall('getProjectInstructionItems');
export async function createJobInstructionItem(input: {
  jobId: string;
  content: string;
  attemptKey: string;
}) {
  const error = await holdWrite('createJobInstructionItem', input);
  if (error !== null) return { success: false, error };
  return {
    success: true,
    item: { ...firstStep, id: input.attemptKey, content: input.content.trim(), sortOrder: 2 },
  };
}
export const createProjectInstructionItem = (): never => unexpectedCall('createProjectInstructionItem');
export const updateJobInstructionItemContent = (input: { itemId: string; content: string }) =>
  saveStep('updateJobInstructionItemContent', input);
export async function deleteJobInstructionItem(input: { itemId: string }) {
  const error = await holdWrite('deleteJobInstructionItem', input);
  return error === null ? { success: true } : { success: false, error };
}
export const toggleJobInstructionItemCompletion = (input: { itemId: string; isCompleted: boolean }) =>
  saveStep('toggleJobInstructionItemCompletion', input);
export async function reorderJobInstructionItems(input: { jobId: string; itemIds: string[] }) {
  const error = await holdWrite('reorderJobInstructionItems', input);
  return error === null ? { success: true } : { success: false, error };
}
export const reorderProjectInstructionItems = (): never => unexpectedCall('reorderProjectInstructionItems');
/** An accepted save answers with the row as the database stamped it, after every other change here. */
export async function updateInstructionItemDetails(input: { itemId: string; notes: string }) {
  const error = await holdWrite('updateInstructionItemDetails', input);
  if (error !== null) return { success: false, error };
  const step = instructionSteps.find(({ id }) => id === input.itemId);
  return { success: true, item: { ...step, notes: input.notes, updatedAt: '2026-10-04T08:00:03.000Z' } };
}

window.uiContractInstructionReads = 0;

answerReads({
  // Stays in flight until the spec releases it: a refused step shows its message before that.
  'instruction-items': () => {
    window.uiContractInstructionReads += 1;
    return new Promise((resolve) => {
      window.uiContractFailInstructionRead = () => resolve({ success: false, error: 'fetch_failed' });
      window.uiContractReleaseInstructionRead = (changes = {}) =>
        resolve({ success: true, items: stepsWith(changes) });
    });
  },
});
