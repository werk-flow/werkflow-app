import type { EffectiveResponsibilityHolder } from '@/lib/responsibilities/resolution';
import type { ClosedTimePeriod } from '@/lib/time-tracking/closed-period-dates';
import { answerReads, unexpectedRead } from './background-read-boundaries';

declare global {
  interface Window {
    answerDispatchRead?: (result: unknown) => void;
    /** Whether the viewer approves time; without it they hold no approval. */
    uiContractApprovalHolder?: EffectiveResponsibilityHolder;
    /** The closed periods; without them every period is open. */
    uiContractClosedPeriods?: ClosedTimePeriod[];
  }
}

const heldDispatchRead = () =>
  new Promise((resolve) => {
    window.answerDispatchRead = (result) => {
      delete window.answerDispatchRead;
      resolve(result);
    };
  });

async function readClientRelations(input: unknown) {
  if (!window.uiContractSavedRelations) return unexpectedRead('client-relations', input);
  if (window.uiContractHoldRelations)
    await new Promise<void>((resolve) => {
      window.uiContractReleaseRelations = resolve;
    });
  return window.uiContractRelationsFailure
    ? { success: false, error: 'fetch_failed' }
    : { success: true, sites: [], contacts: [] };
}

function readJobDetails() {
  if (window.uiContractFixture === 'ki-chat')
    return {
      success: true,
      job: {
        status: window.uiContractKiJobStatus ?? 'nicht_bearbeitet',
        plannedDate: window.uiContractKiPlannedDate ?? null,
      },
    };
  if (window.uiContractSavedRelations || window.uiContractWarnings)
    return { success: true, job: { assignments: [] }, visits: { total: 0, upcomingTotal: 0, upcoming: [] } };
  // The job edit dialog's assignment reads stay in flight: its focus contract
  // asserts the dialog as it opens, before they answer.
  return new Promise(() => undefined);
}

answerReads({
  'dispatch-overview': heldDispatchRead,
  'dispatch-readiness': heldDispatchRead,
  'parking-responsible-options': () => ({
    success: true,
    options: [{ employeeRecordId: 'office-1', label: 'Alex Test' }],
  }),
  'document-link-employees': () => ({ success: true, employees: [] }),
  'closed-time-periods': () => ({ success: true, periods: window.uiContractClosedPeriods ?? [] }),
  'time-approval-holder': () => ({ success: true, holder: window.uiContractApprovalHolder ?? null }),
  'client-relations': readClientRelations,
  'job-details': readJobDetails,
  'assignment-team-options': () => new Promise(() => undefined),
  'next-job-number': () => ({ success: true, jobNumber: 'AUF-2026-156' }),
  'next-project-number': () => ({ success: true, projectNumber: 'P1' }),
  'published-work-templates': () => ({ success: true, data: [] }),
  'next-request-number': () => ({ success: true, requestNumber: 'ANF-2026-0001' }),
  // No contract waits for an own correction or submission.
  'provisional-time-summary': () => ({
    success: true,
    count: 0,
    submissionCount: 0,
    beforeMinutes: 0,
    proposedMinutes: 0,
    days: [],
  }),
});
