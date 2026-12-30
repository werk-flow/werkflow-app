// Isolated stand-ins for the writes of Einstellungen → Mitarbeiter: each waits in the write gate until the
// spec accepts it or refuses it with a code. The preview answers from the people the spec named.
import type { ActionResult } from '@/lib/action-result';
import type { ResponsibilityPreview } from '@/lib/responsibilities/actions';
import type {
  ResponsibilityConfigurationMode,
  OrganizationResponsibility,
} from '@/lib/responsibilities/types';
import type { SubstituteAbsenceSpan } from '@/lib/responsibilities/substitute-absence';
import { holdWrite } from './held-write-boundary';
import { answerReads } from './background-read-boundaries';

type Configuration = {
  responsibility: OrganizationResponsibility;
  mode: ResponsibilityConfigurationMode;
  employeeRecordIds: string[];
};

declare global {
  interface Window {
    /** The tables whose changes refresh the page. */
    uiContractPersonnelTables: string[];
    /** The version of the rule that a preview reads; another admin's save gives it a new one. */
    uiContractConfigurationId: string;
    /** What the delegation dialog's own read answers, and how often it asked. Null fails the read. */
    uiContractSubstituteAbsences: { spans: SubstituteAbsenceSpan[] | null; reads: number };
  }
}
window.uiContractPersonnelTables = [];
window.uiContractConfigurationId = '00000000-0000-4000-8000-0000000000e9';
window.uiContractSubstituteAbsences = { spans: [], reads: 0 };

export function useRealtimeRouterRefresh({ tables }: { tables: readonly string[] }) {
  window.uiContractPersonnelTables = [
    ...new Set([...window.uiContractPersonnelTables, ...tables]),
  ].toSorted();
  return () => undefined;
}

export function readSubstituteAbsencesContract() {
  const state = window.uiContractSubstituteAbsences;
  state.reads += 1;
  return state.spans ? { success: true, absences: state.spans } : { success: false, error: 'load_failed' };
}

const held = async (kind: string, input: unknown): Promise<ActionResult> => {
  const refusal = await holdWrite(kind, input);
  return refusal ? { success: false, error: refusal } : { success: true };
};

export async function previewResponsibilityConfiguration(
  input: Configuration,
): Promise<ActionResult<{ preview: ResponsibilityPreview }>> {
  const expectedConfigurationId = window.uiContractConfigurationId;
  const answer = await held('previewResponsibilityConfiguration', input);
  if (!answer.success) return answer;
  return {
    success: true,
    preview: {
      responsibility: input.responsibility,
      mode: input.mode,
      expectedConfigurationId,
      businessDate: '2037-03-02',
      effectiveHolderIds: input.employeeRecordIds,
      gainedHolderIds: input.employeeRecordIds.slice(1),
      lostHolderIds: [],
    },
  };
}

export const applyResponsibilityConfiguration = (input: Configuration) =>
  held('applyResponsibilityConfiguration', input);
export const createResponsibilityDelegation = (input: unknown) =>
  held('createResponsibilityDelegation', input);
export const endResponsibilityDelegation = (delegationId: string) =>
  held('endResponsibilityDelegation', { delegationId });
export const publishPersonnelOnboardingTemplate = (input: unknown) =>
  held('publishPersonnelOnboardingTemplate', input);

answerReads({
  'responsibility-substitute-absences': () => readSubstituteAbsencesContract(),
});
