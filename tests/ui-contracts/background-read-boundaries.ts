// Isolated stand-in for `@/lib/data/background-read-client`: the fixtures own
// the reads their components perform; any other kind is a contract violation.
import { readPlanningOptionContract } from './planning-option-service-boundaries';
import { readEntityOptionContract } from './option-service-boundaries';
import { readTimeCorrectionFormOptionsContract } from './calendar-views-service-boundaries';
import {
  contractDispatchCards,
  getWorkLifecycleSnapshot,
  readPredecessorsContract,
} from './lifecycle-boundaries';
import { readApprovalContract } from './approval-service-boundaries';
import {
  pendingDetailsContract,
  readOwnCorrectionContract,
  readTimeApprovalContract,
} from './time-approval-boundaries';
import { readMaterialLinesContract, readMaterialPickerContract } from './material-boundaries';
import { readSupplierCatalogContract } from './supplier-catalog-boundaries';
import { getOwnPersonnelActions, getPersonnelLifecycle } from './personnel-boundaries';
import {
  readAffectedVisitsContract,
  readOwnSicknessContract,
  readRecordSicknessContract,
} from './absence-service-boundaries';
import { readOwnVacationContract, readVacationDaysContract } from './own-vacation-service-boundaries';
import { readPlannedVisitsContract } from './correction-timeline-boundaries';
import {
  readSignatureViewContract,
  readWorkArtifactDetailContract,
  waitForHeldList,
} from './work-artifact-boundaries';
import { readDraftJobAccessContract } from './device-draft-boundaries';
import { readRequestWorkTargetsContract } from './request-attach-boundaries';
import { readRequestFormContract } from './request-record-boundaries';
import {
  readBreakRuleWeekEntries,
  readBreakRuleWeekPolicy,
  readBreakRuleWeekTargetsLive,
} from './break-rule-week-boundaries';
import { contractDocument } from './document-upload-boundaries';
import { customerSearch } from './accounting-boundaries';
import { readGlobalSearchContract } from './global-search-boundaries';
import { readOnCallOverviewContract } from './worker-start-service-boundaries';
import { readKiThreadWindowContract, readKiToolDetailContract } from './ki-chat-boundaries';
import { readKiFileUrlContract } from './ki-files-boundaries';
import { instructionSteps } from './instruction-service-boundaries';
import { readServiceListContract } from './service-list-boundaries';
import { readServiceReportDeliveryContract } from './service-report-delivery-boundaries';
import { getInvoiceDeliveryDefaults } from './invoice-editor-service-boundaries';
import { readOfferRevisionDeliveryContract } from './offer-delivery-boundaries';
import { readOfferPreviewContract } from './offer-list-boundaries';
import {
  readCaseBillingContract,
  readSiteBillingRecipientContract,
} from './billing-parties-service-boundaries';
import { readMaintenanceEvidenceContract } from './maintenance-dialog-boundaries';
import { readShopChoicesContract } from './ids-shop-boundaries';
import { readParkedJobsContract, readParkingContextsContract } from './calendar-service-boundaries';
import { readAttentionOverviewContract } from './aufgaben-boundaries';
import { readEquipmentContract } from './equipment-actions-boundaries';
import { readSubstituteAbsencesContract } from './personnel-settings-service-boundaries';
import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';
import { absenceAffectedVisitsInputSchema } from '@/lib/calendar/absence-visits-types';

declare global {
  interface Window {
    /** How often the steps were read. */
    uiContractInstructionReads: number;
    /** Answers the open read of the steps with the list as it was before every write, but for `changes`. */
    uiContractReleaseInstructionRead: (
      changes?: Record<string, Partial<JobInstructionItemWithDetails>>,
    ) => void;
    uiContractFailInstructionRead: () => void;
    answerDispatchRead?: (result: unknown) => void;
  }
}

window.uiContractInstructionReads = 0;

export async function readInBackground(kind: string, input: unknown, signal?: AbortSignal): Promise<unknown> {
  if (kind === 'dispatch-overview' || kind === 'dispatch-readiness')
    return new Promise((resolve) => {
      window.answerDispatchRead = (result) => {
        delete window.answerDispatchRead;
        resolve(result);
      };
    });
  if (kind === 'parking-responsible-options')
    return { success: true, options: [{ employeeRecordId: 'office-1', label: 'Alex Test' }] };
  if (kind === 'document-link-employees') return { success: true, employees: [] };
  // Stays in flight until the spec releases it: a refused step shows its message before that.
  if (kind === 'instruction-items') {
    window.uiContractInstructionReads += 1;
    return new Promise((resolve) => {
      window.uiContractFailInstructionRead = () => resolve({ success: false, error: 'fetch_failed' });
      window.uiContractReleaseInstructionRead = (changes = {}) =>
        resolve({
          success: true,
          items: instructionSteps.map((step) => ({ ...step, ...changes[step.id] })),
        });
    });
  }
  if (kind === 'closed-time-periods') return { success: true, periods: [] };
  if (kind === 'pending-session-details') return pendingDetailsContract(input);
  if (kind === 'time-approval-holder') return { success: true, holder: null };
  if (kind === 'parked-jobs') return readParkedJobsContract();
  if (kind === 'job-parking-contexts') return readParkingContextsContract();
  if (window.uiContractFixture === 'request-record') return readRequestFormContract(kind, input);
  if (kind === 'client-relations' && window.uiContractSavedRelations) {
    if (window.uiContractHoldRelations)
      await new Promise<void>((resolve) => {
        window.uiContractReleaseRelations = resolve;
      });
    return window.uiContractRelationsFailure
      ? { success: false, error: 'fetch_failed' }
      : { success: true, sites: [], contacts: [] };
  }
  if (kind === 'job-details' && window.uiContractFixture === 'ki-chat')
    return {
      success: true,
      job: {
        status: window.uiContractKiJobStatus ?? 'nicht_bearbeitet',
        plannedDate: window.uiContractKiPlannedDate ?? null,
      },
    };
  if (kind === 'job-details' && (window.uiContractSavedRelations || window.uiContractWarnings))
    return { success: true, job: { assignments: [] }, visits: { total: 0, upcomingTotal: 0, upcoming: [] } };
  if (kind === 'planning-options') return readPlanningOptionContract(input, signal);
  if (kind === 'entity-options' || kind === 'supplier-options') return readEntityOptionContract(input);
  if (kind === 'next-job-number') return { success: true, jobNumber: 'AUF-2026-156' };
  if (kind === 'published-work-templates') return { success: true, data: [] };
  if (kind === 'next-request-number') return { success: true, requestNumber: 'ANF-2026-0001' };
  if (kind === 'request-work-targets') return readRequestWorkTargetsContract(input);
  if (kind === 'accounting-customers') return customerSearch(input);
  if (kind === 'global-search') return readGlobalSearchContract(input);
  if (kind === 'time-correction-history') return readOwnCorrectionContract();
  if (kind === 'time-correction-form-options') return readTimeCorrectionFormOptionsContract();
  if (kind === 'job-dispatch-cards') {
    window.uiContractServices.navigation.push('read-dispatch');
    await window.uiContractLifecycle.readsHeld;
    return window.uiContractLifecycle.failDispatch
      ? { success: false, error: 'load_failed' }
      : { success: true, cards: contractDispatchCards() };
  }
  if (kind === 'work-lifecycle-snapshot') return getWorkLifecycleSnapshot();
  if (kind === 'work-predecessor-search') return readPredecessorsContract(input);
  if (kind === 'pending-vacation-for-approver' || kind === 'decidable-approved-vacation')
    return readApprovalContract(kind);
  if (
    kind === 'pending-sessions' ||
    kind === 'pending-change-requests' ||
    kind === 'time-correction-requests'
  )
    return readTimeApprovalContract(kind);
  if (kind === 'time-correction-planned-visits') return readPlannedVisitsContract(input);
  if (kind === 'job-material-lines') return readMaterialLinesContract();
  if (kind === 'maintenance-evidence-options') return readMaintenanceEvidenceContract();
  if (kind === 'shop-choices') return readShopChoicesContract(signal);
  if (kind === 'inventory-picker-page' || kind === 'job-inventory-picker-options')
    return readMaterialPickerContract();
  if (kind === 'supplier-catalog-search') return readSupplierCatalogContract();
  if (kind === 'absence-affected-visits')
    return readAffectedVisitsContract(absenceAffectedVisitsInputSchema.parse(input));
  if (kind === 'own-sickness-reports') return readOwnSicknessContract();
  if (kind === 'own-vacation-overview') return readOwnVacationContract();
  if (kind === 'vacation-days-preview') return readVacationDaysContract();
  if (kind === 'sickness-reports-for-record') return readRecordSicknessContract();
  if (kind === 'time-entries') return readBreakRuleWeekEntries(input);
  // No contract waits for an own correction or submission.
  if (kind === 'provisional-time-summary')
    return { success: true, count: 0, submissionCount: 0, beforeMinutes: 0, proposedMinutes: 0, days: [] };
  // No contract closes a period.
  if (kind === 'closed-time-periods') return { success: true, periods: [] };
  if (kind === 'break-policy') return readBreakRuleWeekPolicy();
  // The week views read their targets: without them a week owes no overtime.
  if (kind === 'weekly-targets') return readBreakRuleWeekTargetsLive();
  if (kind === 'work-artifact-detail') return readWorkArtifactDetailContract();
  if (kind === 'work-artifacts') {
    await waitForHeldList();
    return readDraftJobAccessContract();
  }
  if (kind === 'document-view-url') return readSignatureViewContract();
  if (kind === 'own-personnel-actions') {
    window.uiContractAufgaben.ownActionReads += 1;
    return getOwnPersonnelActions();
  }
  if (kind === 'attention-overview') return readAttentionOverviewContract();
  // The chat's threads open empty: the spec drives each turn (ki-chat-boundaries.tsx).
  if (kind === 'ki-thread-window') return readKiThreadWindowContract(input);
  if (kind === 'ki-tool-detail') return readKiToolDetailContract(input);
  if (kind === 'ki-file-url') return readKiFileUrlContract(input);
  if (kind === 'on-call-overview') return readOnCallOverviewContract();
  if (kind === 'service-case-page' || kind === 'equipment-page') return readServiceListContract(kind);
  if (kind === 'service-report-delivery') return readServiceReportDeliveryContract();
  if (kind === 'invoice-delivery-defaults' && input && typeof input === 'object' && 'invoiceId' in input)
    return getInvoiceDeliveryDefaults(String(input.invoiceId));
  if (kind === 'equipment-detail' || kind === 'equipment-sources' || kind === 'equipment-open-findings')
    return readEquipmentContract(kind, input);
  if (kind === 'offer-revision-delivery') return readOfferRevisionDeliveryContract(input);
  if (kind === 'attachable-documents' && window.uiContractFixture === 'office-files')
    return { success: true, documents: [contractDocument('plan', 'Plan.pdf')], hasMore: false };
  if (kind === 'work-billing-parties' && window.uiContractFixture === 'billing-parties')
    return readCaseBillingContract();
  if (kind === 'responsibility-substitute-absences') return readSubstituteAbsencesContract();
  if (kind === 'offer-preview') return readOfferPreviewContract(input);
  if (kind === 'site-billing-recipient') return readSiteBillingRecipientContract();
  if (kind === 'personnel-lifecycle' && input && typeof input === 'object' && 'employeeRecordId' in input)
    return getPersonnelLifecycle(String(input.employeeRecordId));
  // The job edit dialog's assignment reads stay in flight: its focus contract
  // asserts the dialog as it opens, before they answer.
  if (kind === 'job-details' || kind === 'assignment-team-options') return new Promise(() => undefined);
  throw new Error(`Unexpected background read in the UI fixture: ${kind} ${JSON.stringify(input)}`);
}
