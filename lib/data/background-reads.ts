import 'server-only';

import { getReplacementRenewalPlan } from '@/lib/installed-equipment/replacement-renewal-plan-read';
import { replacementRenewalSchema } from '@/lib/installed-equipment/validation';

import { z } from '@/lib/zod';

import { getAiFileUrl } from '@/lib/ai/files/thread-files';
import { aiFileUrlInputSchema } from '@/lib/ai/files/types';
import { getAiThreadPage, getAiThreadWindow, getAiToolDetail } from '@/lib/ai/thread-reads';
import { aiThreadPageInput, aiThreadWindowInput, aiToolDetailInput } from '@/lib/ai/thread-types';
import { getAttentionOverview } from '@/lib/attention/actions';
import { getAbsenceAffectedVisits } from '@/lib/calendar/actions';
import { absenceAffectedVisitsInputSchema } from '@/lib/calendar/absence-visits-types';
import { readCalendarQueues } from '@/lib/calendar/calendar-undated-read';
import { getClientRelations } from '@/lib/clients/actions';
import { getCustomerPreview } from '@/lib/clients/preview-read';
import { getDispatchOverview, getJobDispatchCards, previewDispatchReadiness } from '@/lib/dispatch/actions';
import { attachableDocumentsInputSchema } from '@/lib/documents/action-schemas';
import {
  getAttachableDocuments,
  getDocumentLinkEmployees,
  getDocumentViewSignedUrl,
  getMaintenanceCoverageDocuments,
} from '@/lib/documents/actions';
import { pickerSearchSchema } from '@/lib/inventory/action-schemas';
import {
  getInventoryPickerOptionsForJob,
  getInventoryPickerPage,
  getJobMaterialLines,
} from '@/lib/inventory/actions';
import { getArticleTerms } from '@/lib/inventory/catalog-actions';
import { searchSupplierCatalog } from '@/lib/inventory/supplier-catalog-search';
import { readShopChoices } from '@/lib/wholesaler-access/connection-read';
import { supplierCatalogSearchInputSchema } from '@/lib/inventory/wholesaler-import-schemas';
import { equipmentListQuerySchema } from '@/lib/installed-equipment/list-page';
import { getInstalledEquipmentDetailByNumber } from '@/lib/installed-equipment/actions';
import {
  fieldDocumentsInputSchema,
  fieldHistoryInputSchema,
  getFieldEquipmentDocuments,
  getFieldEquipmentHistory,
} from '@/lib/installed-equipment/field-history-reads';
import { getInstalledEquipmentPage } from '@/lib/installed-equipment/list-page-server';
import {
  equipmentOpenFindingsInputSchema,
  getEquipmentOpenFindings,
} from '@/lib/installed-equipment/open-findings-reads';
import { getEquipmentSourceOptions } from '@/lib/installed-equipment/source-options-server';
import { getOrgMembersAction, getProfilesByIds } from '@/lib/members/actions';
import { getJobDetails, getNextJobNumber } from '@/lib/jobs/actions';
import { getJobInstructionItems, getProjectInstructionItems } from '@/lib/jobs/instruction-items-actions';
import { workLeadTargetSchema } from '@/lib/projects/work-lead-types';
import { readWorkListPreview } from '@/lib/jobs/work-list-read';
import { getProjectJobPage } from '@/lib/jobs/list-actions';
import { readEntityOptions, readSupplierOptions } from '@/lib/jobs/option-server';
import { readInvoiceOrderOptions } from '@/lib/incoming-invoices/comparison-server';
import { orderOptionSchema, jobOptionRequestSchema, supplierOptionSchema } from '@/lib/jobs/option-types';
import { getJobParkingContexts, getParkingResponsibleOptions } from '@/lib/parking/actions';
import { getAssignmentAvailability, getPlanningOptions } from '@/lib/planning/actions';
import { planningOptionRequestSchema } from '@/lib/planning/option-types';
import { assignmentAvailabilityInputSchema } from '@/lib/planning/schemas';
import { suggestPersonnelNumber } from '@/lib/personnel/record-read-actions';
import { getOwnPersonnelActions, getPersonnelLifecycle } from '@/lib/personnel/lifecycle-actions';
import { getWeeklyTargets } from '@/lib/personnel/target-actions';
import { getNextProjectNumber, getProjectDetails } from '@/lib/projects/actions';
import { getNextRequestNumber } from '@/lib/requests/actions';
import { getRequestWorkTargets, getWorkRequestEntries } from '@/lib/requests/work-attach-server';
import { getSiteBillingRecipient, getWorkBillingParties } from '@/lib/billing-parties/server';
import { BILLING_WORK_KINDS } from '@/lib/billing-parties/types';
import { WORK_TARGET_KINDS } from '@/lib/requests/types';
import { getServiceCaseDetailByNumber, getServiceClientOption } from '@/lib/service-cases/actions';
import { serviceCaseListQuerySchema } from '@/lib/service-cases/list-page';
import { getServiceCasePage } from '@/lib/service-cases/list-page-server';
import { getOwnSicknessReports, getSicknessReportsForRecord } from '@/lib/sickness/actions';
import { getSchoolDaysForRecord } from '@/lib/personnel/school-day-actions';
import { getMaintenanceBillingPage } from '@/lib/maintenance/billing-reads';
import { billingQuerySchema } from '@/lib/maintenance/billing-types';
import { getMaintenanceEvidenceOptions, getMaintenanceWorkspace } from '@/lib/maintenance/actions';
import { getOnCallOverview } from '@/lib/on-call/actions';
import { getCompletedVisitPage, getServiceReportDelivery } from '@/lib/service-reports/page-actions';
import { getInvoiceDeliveryDefaults } from '@/lib/invoices/delivery-actions';
import { readInvoicePreview } from '@/lib/invoices/preview-read';
import { getOfferRevisionDelivery } from '@/lib/offers/delivery-read';
import { offerRevisionRefSchema } from '@/lib/offers/delivery-types';
import { readOfferPreview } from '@/lib/offers/reads';
import { maintenanceWorkspaceQuerySchema } from '@/lib/maintenance/workspace-page';
import { getAssignmentTeamOptions } from '@/lib/qualifications/actions';
import {
  getJobQualificationDetail,
  getProjectCapabilityRequirements,
} from '@/lib/qualifications/requirement-actions';
import {
  getProvisionalTimeSummary,
  getTimeCorrectionFormOptions,
  getTimeCorrectionHistoryPage,
  getTimeCorrectionRequests,
} from '@/lib/time-corrections/read-actions';
import { getPlannedCorrectionVisits } from '@/lib/time-corrections/planned-visit-reads';
import {
  getTimeEntries,
  getTimeEntriesForJob,
  getTimeEntriesForProjectJobs,
  getTimeEntryAuditEvents,
} from '@/lib/time-tracking/entry-read-actions';
import { saveEntryBlockInputSchema } from '@/lib/time-tracking/action-schemas';
import {
  getPendingChangeRequests,
  getPendingSessionDetails,
  getPendingSessions,
} from '@/lib/time-tracking/review-actions';
import { getBreakPolicy } from '@/lib/time-tracking/break-policy-read';
import { getClosedTimePeriods } from '@/lib/time-tracking/closed-period-reads';
import { getTimeApprovalHolder } from '@/lib/time-tracking/approval-holder-reads';
import { getJobsForPicker } from '@/lib/time-tracking/picker-actions';
import { jobPickerRequestSchema } from '@/lib/time-tracking/picker-types';
import {
  getDecidableApprovedVacationRequests,
  getOwnVacationOverview,
  getPendingVacationRequestsForApprover,
  previewVacationRequest,
} from '@/lib/vacation/actions';
import { uuidSchema } from '@/lib/validation/uuid';
import { getWorkArtifactDetail, getWorkArtifacts } from '@/lib/work-artifacts/actions';
import {
  getApprovedArtifactActionsForTarget,
  getWorkLifecycleSnapshot,
  searchWorkPredecessors,
} from '@/lib/work-lifecycle/actions';
import { predecessorQuerySchema } from '@/lib/work-lifecycle/options';
import {
  getPublishedWorkTemplates,
  getWorkTemplate,
  getWorkTemplatePreview,
  getWorkTemplates,
} from '@/lib/work-templates/actions';
import { workTemplatePreviewInputSchema, workTemplateTargetTypeSchema } from '@/lib/work-templates/schemas';
import { getSubstituteAbsences } from '@/lib/responsibilities/substitute-absence-read';
import { searchAccountingCustomers } from '@/lib/settings/customer-number-read';
import { globalSearchInputSchema } from '@/lib/search/global-search-input';
import { searchEverywhere } from '@/lib/search/global-search-server';
import { readWeeklyOutcomeNumbers } from '@/lib/weekly-numbers/reads';

/**
 * The closed set of read-only readers a page may run in the background over
 * `GET /api/background-read` instead of the browser's serialized Server Action
 * queue (pre-Wave-3 step 3, decision D3). Every reader keeps its own identity,
 * membership and subject checks; the route adds cookie identity and the
 * active-organization equality for inputs that name one. Add a kind here, in
 * the client's import inventory test, and nowhere else.
 */
const isoTimestamp = z.string().datetime({ offset: true });
const organizationInput = z.object({ organizationId: uuidSchema });
const jobInput = z.object({ jobId: uuidSchema });
const projectInput = z.object({ projectId: uuidSchema });
const employeeRecordInput = z.object({ employeeRecordId: uuidSchema });
const targetInput = z.object({ targetType: z.enum(['job', 'project']), targetId: uuidSchema });
const noInput = z.object({});
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function defineRead<Input, Result>(
  input: z.ZodType<Input>,
  read: (input: Input) => Promise<Result>,
): {
  input: z.ZodType<Input>;
  read: (input: Input) => Promise<Result>;
} {
  return { input, read };
}

export const BACKGROUND_READS = {
  'planning-options': defineRead(planningOptionRequestSchema, (input) => getPlanningOptions(input)),
  // Separate the office pickers from the job labels used by time history.
  'entity-options': defineRead(jobOptionRequestSchema, (input) => readEntityOptions(input)),
  'invoice-order-options': defineRead(orderOptionSchema, (input) => readInvoiceOrderOptions(input)),
  'supplier-options': defineRead(supplierOptionSchema, (input) => readSupplierOptions(input)),
  // The Parkplatz alone for `{}`, as a tab from before a deployment asks for it.
  'parked-jobs': defineRead(organizationInput.partial(), readCalendarQueues),
  'job-parking-contexts': defineRead(noInput, () => getJobParkingContexts()),
  'organization-member-options': defineRead(organizationInput, (input) =>
    getOrgMembersAction(input.organizationId),
  ),
  'time-entries': defineRead(
    z.object({
      organizationId: uuidSchema,
      from: isoTimestamp,
      to: isoTimestamp,
      userId: uuidSchema.optional(),
      status: z.enum(['pending', 'approved', 'rejected', 'pending_delete']).optional(),
    }),
    (input) =>
      getTimeEntries({
        organizationId: input.organizationId,
        from: input.from,
        to: input.to,
        ...(input.userId !== undefined ? { userId: input.userId } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      }),
  ),
  // Admin and Büro filter direct changes by the person whose time changed.
  'time-entry-audit-events': defineRead(
    z.object({
      organizationId: uuidSchema,
      from: isoTimestamp,
      to: isoTimestamp,
      userId: uuidSchema.optional(),
    }),
    (input) =>
      getTimeEntryAuditEvents({
        organizationId: input.organizationId,
        from: input.from,
        to: input.to,
        ...(input.userId !== undefined ? { userId: input.userId } : {}),
      }),
  ),
  'weekly-targets': defineRead(z.object({ userId: uuidSchema }), (input) => getWeeklyTargets(input)),
  'own-vacation-overview': defineRead(noInput, () => getOwnVacationOverview()),
  'own-sickness-reports': defineRead(noInput, () => getOwnSicknessReports()),
  'provisional-time-summary': defineRead(
    z.object({ organizationId: uuidSchema, userId: uuidSchema }),
    (input) => getProvisionalTimeSummary(input),
  ),
  'profiles-by-ids': defineRead(z.object({ userIds: z.array(uuidSchema).max(1_000) }), (input) =>
    getProfilesByIds(input.userIds),
  ),
  'pending-session-details': defineRead(saveEntryBlockInputSchema.shape.entries, getPendingSessionDetails),
  // Admin's figures on the start page; the reader refuses every other role.
  'weekly-outcome-numbers': defineRead(organizationInput, () => readWeeklyOutcomeNumbers()),
  'pending-sessions': defineRead(organizationInput, (input) => getPendingSessions(input.organizationId)),
  'pending-change-requests': defineRead(organizationInput, (input) =>
    getPendingChangeRequests(input.organizationId),
  ),
  'time-correction-requests': defineRead(
    z.object({ organizationId: uuidSchema, scope: z.literal('approvals') }),
    (input) => getTimeCorrectionRequests(input.organizationId, input.scope),
  ),
  // The people of the correction dialog, read when it opens; its job picker is an entity search.
  'time-correction-form-options': defineRead(organizationInput, (input) =>
    getTimeCorrectionFormOptions(input.organizationId),
  ),
  // The planned visits a forgotten day's timeline starts from: the caller's own day, or Admin and Büro another person's.
  'time-correction-planned-visits': defineRead(
    z.object({ organizationId: uuidSchema, localDate: isoDate, employeeRecordId: uuidSchema.optional() }),
    (input) => getPlannedCorrectionVisits(input),
  ),
  // The closed periods every surface that edits recorded time asks before it offers an edit.
  'closed-time-periods': defineRead(organizationInput, (input) => getClosedTimePeriods(input.organizationId)),
  // The break rule with its versions, read again by an open week when the rule is saved.
  'break-policy': defineRead(organizationInput, (input) => getBreakPolicy(input.organizationId)),
  // The caller's own time_approval holder, which every surface that offers a time review asks.
  'time-approval-holder': defineRead(organizationInput, (input) =>
    getTimeApprovalHolder(input.organizationId),
  ),
  'time-correction-history': defineRead(
    z.object({ organizationId: uuidSchema, page: z.number().int().min(1).max(1_000_000) }),
    (input) => getTimeCorrectionHistoryPage(input.organizationId, input.page),
  ),
  'pending-vacation-for-approver': defineRead(noInput, () => getPendingVacationRequestsForApprover()),
  'decidable-approved-vacation': defineRead(noInput, () => getDecidableApprovedVacationRequests()),
  'time-entries-for-job': defineRead(jobInput, (input) => getTimeEntriesForJob(input.jobId)),
  'project-job-time-entries': defineRead(z.object({ projectId: uuidSchema }), (input) =>
    getTimeEntriesForProjectJobs(input.projectId),
  ),
  'job-dispatch-cards': defineRead(jobInput, (input) => getJobDispatchCards(input.jobId)),
  'dispatch-overview': defineRead(z.object({ from: isoDate, to: isoDate }), (input) =>
    getDispatchOverview(input.from, input.to),
  ),
  'job-qualification-detail': defineRead(jobInput, (input) => getJobQualificationDetail(input.jobId)),
  'job-material-lines': defineRead(jobInput, (input) => getJobMaterialLines(input.jobId)),
  'work-artifacts': defineRead(targetInput, (input) => getWorkArtifacts(input)),
  'work-lifecycle-snapshot': defineRead(targetInput, (input) => getWorkLifecycleSnapshot(input)),
  // Live list pages refresh through the reader of their first render; the
  // route checks the organization, and the reader parses the query again.
  'equipment-page': defineRead(equipmentListQuerySchema.extend({ organizationId: uuidSchema }), (input) =>
    getInstalledEquipmentPage(input),
  ),
  'service-case-page': defineRead(
    serviceCaseListQuerySchema.extend({ organizationId: uuidSchema }),
    (input) => getServiceCasePage(input),
  ),
  // Case and equipment numbers repeat across organizations, so a detail read
  // names its organization and an organization switch refuses it.
  // The sites, contacts and equipment of the one customer a service form chose.
  'service-client-option': defineRead(
    z.object({ organizationId: uuidSchema, clientId: uuidSchema }),
    (input) => getServiceClientOption(input.clientId),
  ),
  // The open work a request can be attached to, narrowed by a search.
  'request-work-targets': defineRead(
    z.object({ organizationId: uuidSchema, requestId: uuidSchema, query: z.string().trim().max(120) }),
    (input) => getRequestWorkTargets({ requestId: input.requestId, query: input.query }),
  ),
  // The requests attached to one job, project or Servicefall.
  'work-request-entries': defineRead(
    z.object({ organizationId: uuidSchema, kind: z.enum(WORK_TARGET_KINDS), id: uuidSchema }),
    (input) => getWorkRequestEntries({ kind: input.kind, id: input.id }),
  ),
  // The Auftraggeber and Rechnungsempfänger of one request, job, project or Servicefall.
  'work-billing-parties': defineRead(
    z.object({ organizationId: uuidSchema, kind: z.enum(BILLING_WORK_KINDS), id: uuidSchema }),
    (input) => getWorkBillingParties({ kind: input.kind, id: input.id }),
  ),
  'service-case-detail': defineRead(
    z.object({ organizationId: uuidSchema, caseNumber: z.string().trim().min(1).max(100) }),
    (input) => getServiceCaseDetailByNumber(input.caseNumber),
  ),
  'equipment-detail': defineRead(
    z.object({ organizationId: uuidSchema, equipmentNumber: z.string().trim().min(1).max(100) }),
    (input) => getInstalledEquipmentDetailByNumber(input.equipmentNumber),
  ),
  // The exact sources of one equipment: the revisions and releases of the one
  // job or project its source dialog chose, or without one its own documents.
  'equipment-sources': defineRead(
    z.object({
      organizationId: uuidSchema,
      equipmentId: uuidSchema,
      work: z.object({ type: z.enum(['job', 'project']), id: uuidSchema }).nullable(),
    }),
    (input) => getEquipmentSourceOptions(input),
  ),
  'attention-overview': defineRead(noInput, () => getAttentionOverview()),
  'own-personnel-actions': defineRead(noInput, () => getOwnPersonnelActions()),
  'personnel-lifecycle': defineRead(employeeRecordInput, (input) =>
    getPersonnelLifecycle(input.employeeRecordId),
  ),
  'sickness-reports-for-record': defineRead(employeeRecordInput, (input) =>
    getSicknessReportsForRecord(input.employeeRecordId),
  ),
  'school-days-for-record': defineRead(employeeRecordInput, (input) =>
    getSchoolDaysForRecord(input.employeeRecordId),
  ),
  'job-picker-jobs': defineRead(jobPickerRequestSchema, (input) => getJobsForPicker(input)),
  'maintenance-billing': defineRead(billingQuerySchema, getMaintenanceBillingPage),
  'replacement-renewal-plan': defineRead(replacementRenewalSchema, getReplacementRenewalPlan),
  'maintenance-workspace': defineRead(
    maintenanceWorkspaceQuerySchema.extend({ organizationId: uuidSchema }),
    (input) => getMaintenanceWorkspace(input),
  ),
  // „Bereitschaft jetzt“ on the dashboard, for every member.
  'on-call-overview': defineRead(organizationInput, (input) => getOnCallOverview(input.organizationId)),
  'completed-maintenance-visits': defineRead(
    z.object({ organizationId: uuidSchema, page: z.number().int().min(1).max(1_000_000) }),
    (input) => getCompletedVisitPage({ page: input.page }),
  ),
  'service-report-delivery': defineRead(z.object({ reportId: uuidSchema }), (input) =>
    getServiceReportDelivery(input),
  ),
  'invoice-delivery-defaults': defineRead(z.object({ invoiceId: uuidSchema }), (input) =>
    getInvoiceDeliveryDefaults(input.invoiceId),
  ),
  'invoice-preview': defineRead(z.object({ invoiceId: uuidSchema }), (input) =>
    readInvoicePreview(input.invoiceId),
  ),
  'offer-revision-delivery': defineRead(offerRevisionRefSchema, (input) => getOfferRevisionDelivery(input)),
  'offer-preview': defineRead(z.object({ offerId: uuidSchema }), (input) => readOfferPreview(input.offerId)),
  'work-templates': defineRead(noInput, () => getWorkTemplates()),
  'work-template-detail': defineRead(z.object({ templateId: uuidSchema }), (input) =>
    getWorkTemplate(input.templateId),
  ),
  // Option, entity and preview reads a dialog or picker starts when it opens.
  'published-work-templates': defineRead(z.object({ targetType: workTemplateTargetTypeSchema }), (input) =>
    getPublishedWorkTemplates(input.targetType),
  ),
  'work-template-preview': defineRead(workTemplatePreviewInputSchema, (input) =>
    getWorkTemplatePreview(input),
  ),
  'approved-artifact-actions': defineRead(targetInput, (input) => getApprovedArtifactActionsForTarget(input)),
  'assignment-team-options': defineRead(noInput, () => getAssignmentTeamOptions()),
  // A read by record id: the reader filters by the caller's organization.
  'absence-affected-visits': defineRead(absenceAffectedVisitsInputSchema, (input) =>
    getAbsenceAffectedVisits(input),
  ),
  'assignment-availability': defineRead(
    assignmentAvailabilityInputSchema.extend({ organizationId: uuidSchema }),
    (input) => getAssignmentAvailability({ localDate: input.localDate }),
  ),
  'client-relations': defineRead(z.object({ clientId: uuidSchema }), (input) =>
    getClientRelations(input.clientId),
  ),
  // The customer the office's list shows beside itself.
  'customer-preview': defineRead(z.object({ clientId: uuidSchema }), (input) =>
    getCustomerPreview(input.clientId),
  ),
  // The Rechnungsempfänger an Einsatzort records, the recipient forms' one-click choice.
  'site-billing-recipient': defineRead(z.object({ siteId: uuidSchema }), (input) =>
    getSiteBillingRecipient(input.siteId),
  ),
  'attachable-documents': defineRead(attachableDocumentsInputSchema, (input) =>
    getAttachableDocuments(input),
  ),
  // The unsearched office page comes with the page render; the background read
  // only searches or resolves one item.
  'inventory-picker-page': defineRead(
    z
      .object({ search: pickerSearchSchema, exactItemId: uuidSchema.optional() })
      .refine((input) => input.search !== '' || input.exactItemId !== undefined),
    (input) => getInventoryPickerPage(input.search, input.exactItemId),
  ),
  // The office's open article once the listed page no longer holds it; a field worker is refused.
  'article-terms': defineRead(z.object({ itemId: uuidSchema }), (input) => getArticleTerms(input.itemId)),
  // „Im Shop bestellen“ reads the wholesalers with a stored login when it opens; a field worker is refused.
  'shop-choices': defineRead(organizationInput, () => readShopChoices()),
  // The office's search of the imported wholesaler catalogs; a field worker is refused.
  'supplier-catalog-search': defineRead(supplierCatalogSearchInputSchema, (input) =>
    searchSupplierCatalog(input.search),
  ),
  'job-inventory-picker-options': defineRead(
    z.object({ jobId: uuidSchema, search: pickerSearchSchema, exactItemId: uuidSchema.optional() }),
    (input) => getInventoryPickerOptionsForJob(input.jobId, input.search, input.exactItemId),
  ),
  'dispatch-readiness': defineRead(
    z.union([z.strictObject({ jobId: uuidSchema }), z.strictObject({ occurrenceId: uuidSchema })]),
    (input) => previewDispatchReadiness(input),
  ),
  'parking-responsible-options': defineRead(noInput, () => getParkingResponsibleOptions()),
  'maintenance-coverage-documents': defineRead(z.object({ maintenanceCoverageId: uuidSchema }), (input) =>
    getMaintenanceCoverageDocuments(input.maintenanceCoverageId),
  ),
  'maintenance-evidence-options': defineRead(jobInput, (input) => getMaintenanceEvidenceOptions(input.jobId)),
  // The work pack's „Verlauf und Dokumente“ of one Anlage of the job.
  'equipment-field-history': defineRead(fieldHistoryInputSchema, (input) => getFieldEquipmentHistory(input)),
  // The office's open Mängel of one Anlage; a switched organization refuses the stale read.
  'equipment-open-findings': defineRead(
    equipmentOpenFindingsInputSchema.extend({ organizationId: uuidSchema }),
    (input) => getEquipmentOpenFindings({ equipmentId: input.equipmentId }),
  ),
  'equipment-field-documents': defineRead(fieldDocumentsInputSchema, (input) =>
    getFieldEquipmentDocuments(input),
  ),
  // A create dialog suggests the next free number when it opens. Each
  // generator selects the highest number of the organization and writes
  // nothing; the input names the organization, so a switch refuses the stale
  // suggestion.
  'next-job-number': defineRead(organizationInput, () => getNextJobNumber()),
  'next-project-number': defineRead(organizationInput, () => getNextProjectNumber()),
  'next-request-number': defineRead(organizationInput, () => getNextRequestNumber()),
  'next-personnel-number': defineRead(organizationInput, () => suggestPersonnelNumber()),
  // Reads a dialog or section starts when it opens or when its input changes.
  // A read that names no record, or hands out access to a file, names its
  // organization, so a switch refuses it. A read of one record by its id
  // relies on the reader's organization filter, as the other id reads above.
  'document-view-url': defineRead(z.object({ organizationId: uuidSchema, documentId: uuidSchema }), (input) =>
    getDocumentViewSignedUrl(input.documentId),
  ),
  'document-link-employees': defineRead(organizationInput, () => getDocumentLinkEmployees()),
  // The owner's substitute picker reads absences when the delegation dialog opens.
  'responsibility-substitute-absences': defineRead(organizationInput, () => getSubstituteAbsences()),
  'vacation-days-preview': defineRead(
    z.object({
      organizationId: uuidSchema,
      startDate: isoDate,
      endDate: isoDate,
      dayPortion: z.enum(['full', 'half_day']),
    }),
    (input) =>
      previewVacationRequest({
        startDate: input.startDate,
        endDate: input.endDate,
        dayPortion: input.dayPortion,
      }),
  ),
  'project-job-page': defineRead(
    z.object({ projectId: uuidSchema, page: z.number().int().min(1).max(1_000_000) }),
    (input) => getProjectJobPage(input),
  ),
  'work-list-preview': defineRead(workLeadTargetSchema.extend({ organizationId: uuidSchema }), (input) =>
    readWorkListPreview(input),
  ),
  'job-details': defineRead(jobInput, (input) => getJobDetails(input.jobId)),
  'project-details': defineRead(projectInput, (input) => getProjectDetails(input.projectId)),
  'project-capability-requirements': defineRead(projectInput, (input) =>
    getProjectCapabilityRequirements(input.projectId),
  ),
  'work-artifact-detail': defineRead(z.object({ artifactId: uuidSchema }), (input) =>
    getWorkArtifactDetail(input.artifactId),
  ),
  'instruction-items': defineRead(targetInput, (input) =>
    input.targetType === 'project'
      ? getProjectInstructionItems(input.targetId)
      : getJobInstructionItems(input.targetId),
  ),
  // The dependency dialog's predecessors of one kind: the first ones as it opens, then its search.
  'work-predecessor-search': defineRead(
    predecessorQuerySchema.extend({ organizationId: uuidSchema }),
    (input) => searchWorkPredecessors({ type: input.type, query: input.query }),
  ),
  'accounting-customers': defineRead(
    organizationInput.extend({ search: z.string().max(300) }),
    searchAccountingCustomers,
  ),
  // The header search: one settled query through every domain list the caller's role reaches.
  'global-search': defineRead(globalSearchInputSchema, (input) => searchEverywhere(input)),
  // WerkFlow KI: a page of the caller's own threads, and a thread's window as it opens or pages back.
  'ki-thread-page': defineRead(aiThreadPageInput, (input) => getAiThreadPage(input)),
  'ki-thread-window': defineRead(aiThreadWindowInput, (input) => getAiThreadWindow(input)),
  'ki-tool-detail': defineRead(aiToolDetailInput, (input) => getAiToolDetail(input)),
  // Opening a file of the person's thread signs its address when they ask for it.
  'ki-file-url': defineRead(aiFileUrlInputSchema, (input) => getAiFileUrl(input)),
} as const;

export type BackgroundReadKind = keyof typeof BACKGROUND_READS;
export type BackgroundReadInput<Kind extends BackgroundReadKind> = z.infer<
  (typeof BACKGROUND_READS)[Kind]['input']
>;
export type BackgroundReadResult<Kind extends BackgroundReadKind> = Awaited<
  ReturnType<(typeof BACKGROUND_READS)[Kind]['read']>
>;

export function isBackgroundReadKind(value: string): value is BackgroundReadKind {
  return Object.hasOwn(BACKGROUND_READS, value);
}

/**
 * Reads of a caller's own personnel items, which a member whose access starts
 * later (prestart) opens before any operational membership exists. The route
 * checks only the identity for them; the reader resolves its self-service
 * caller (lib/org/self-service-context.ts) and its own record. The prestart
 * page's task list failed for every such member while the route asked for an
 * operational membership first (standalone screen audit, 2026-10-17).
 */
export const SELF_SERVICE_READS: ReadonlySet<BackgroundReadKind> = new Set<BackgroundReadKind>([
  'own-personnel-actions',
]);
