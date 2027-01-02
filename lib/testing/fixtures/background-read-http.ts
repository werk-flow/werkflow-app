// Actual route and identity/organization guards for the background read
// transport; the registered readers are replaced by explicit seams.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { z } from '@/lib/zod';
import {
  AuthApiError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  type AuthError,
} from '@supabase/supabase-js';

const organizationId = '10000000-0000-4000-8000-000000000001';
const foreignOrg = '10000000-0000-4000-8000-000000000002';
const jobId = '30000000-0000-4000-8000-000000000001';
// What Supabase Auth answers the identity check: a user, a returned error, or a thrown failure.
let identity: { user: { id: string } | null; error: AuthError | null; throws?: unknown } = {
  user: { id: 'caller' },
  error: null,
};
let memberships: Array<{ orgId: string; role: 'admin' | 'buero' | 'employee' }> = [
  { orgId: organizationId, role: 'admin' },
];
let membershipReads = 0;
let reads: Array<{ kind: string; input: unknown }> = [];
let failRead = false;
const logged: string[] = [];
console.error = (...parts: unknown[]) => {
  logged.push(
    parts
      .map((part) => (part instanceof Error ? `${part.name}: ${part.message}` : JSON.stringify(part)))
      .join(' '),
  );
};
mock.module('server-only', () => ({}));
mock.module('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: organizationId }) }) }));
mock.module('next/cache', () => ({ unstable_cache: (read: unknown) => read }));
mock.module('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => {
        if ('throws' in identity) throw identity.throws;
        return { data: { user: identity.user }, error: identity.error };
      },
    },
  }),
}));
mock.module('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => ({
    from: (table: string) => {
      if (table === 'organization_members') membershipReads += 1;
      const query = {
        select: () => query,
        eq: () => query,
        not: () => query,
        order: () => query,
        limit: () => query,
        then: (resolve: (result: { error: null; data: unknown[] }) => void) => {
          resolve({
            error: null,
            data:
              table === 'organization_members'
                ? memberships.map((member) => ({
                    organization_id: member.orgId,
                    role: member.role,
                    joined_at: '2026-01-01',
                    organizations: {
                      id: member.orgId,
                      name: 'Fixture company',
                      unique_code: 'fixture',
                      employee_records: [],
                    },
                  }))
                : [],
          });
        },
      };
      return query;
    },
  }),
}));

const { getReadRequestPriority } = await import('@/lib/data/read-request-cache');
const { authenticateAndAuthorize } = await import('@/lib/jobs/auth');
function seam(kind: string) {
  return async (...readerArguments: unknown[]) => {
    assert.equal(getReadRequestPriority(), 'background');
    assert.equal((await authenticateAndAuthorize()).success, true);
    const input = readerArguments.length > 1 ? readerArguments : readerArguments[0];
    reads.push({ kind, input });
    if (failRead) throw new Error('sensitive provider detail');
    return { success: true, kind, input };
  };
}
/** A self-service reader: the route checked the identity only; the reader resolves its own caller. */
function selfSeam(kind: string) {
  return async (...readerArguments: unknown[]) => {
    assert.equal(getReadRequestPriority(), 'background');
    reads.push({ kind, input: readerArguments[0] });
    return { success: true, kind, input: readerArguments[0] };
  };
}
mock.module('@/lib/calendar/calendar-undated-read', () => ({ readCalendarQueues: seam('parked-jobs') }));
mock.module('@/lib/time-tracking/entry-read-actions', () => ({
  getTimeEntries: seam('time-entries'),
  getTimeEntriesForJob: seam('time-entries-for-job'),
  getTimeEntriesForProjectJobs: seam('project-job-time-entries'),
  getTimeEntryAuditEvents: seam('time-entry-audit-events'),
}));
mock.module('@/lib/time-tracking/review-actions', () => ({
  getPendingSessionDetails: seam('pending-session-details'),
  getPendingSessions: seam('pending-sessions'),
  getPendingChangeRequests: seam('pending-change-requests'),
}));
mock.module('@/lib/weekly-numbers/reads', () => ({
  readWeeklyOutcomeNumbers: seam('weekly-outcome-numbers'),
}));
mock.module('@/lib/personnel/target-actions', () => ({ getWeeklyTargets: seam('weekly-targets') }));
mock.module('@/lib/vacation/actions', () => ({
  getOwnVacationOverview: seam('own-vacation-overview'),
  getPendingVacationRequestsForApprover: seam('pending-vacation-for-approver'),
  getDecidableApprovedVacationRequests: seam('decidable-approved-vacation'),
  previewVacationRequest: seam('vacation-days-preview'),
}));
mock.module('@/lib/jobs/instruction-items-actions', () => ({
  // The job reader answers the same kind; its own name proves the dispatch below.
  getJobInstructionItems: seam('instruction-items:job'),
  getProjectInstructionItems: seam('instruction-items'),
}));
mock.module('@/lib/jobs/list-actions', () => ({ getProjectJobPage: seam('project-job-page') }));
mock.module('@/lib/jobs/work-list-read', () => ({
  readWorkListPreview: seam('work-list-preview'),
}));
mock.module('@/lib/projects/actions', () => ({
  getNextProjectNumber: seam('next-project-number'),
  getProjectDetails: seam('project-details'),
}));
mock.module('@/lib/requests/actions', () => ({ getNextRequestNumber: seam('next-request-number') }));
mock.module('@/lib/requests/work-attach-server', () => ({
  getRequestWorkTargets: seam('request-work-targets'),
  getWorkRequestEntries: seam('work-request-entries'),
}));
mock.module('@/lib/billing-parties/server', () => ({
  getWorkBillingParties: seam('work-billing-parties'),
  getSiteBillingRecipient: seam('site-billing-recipient'),
  JOB_BILLING_PARTIES_EMBED: '',
  SITE_CONTACTS_EMBED: '',
  jobBillingPartiesFrom: () => null,
}));
mock.module('@/lib/personnel/record-read-actions', () => ({
  suggestPersonnelNumber: seam('next-personnel-number'),
}));
mock.module('@/lib/personnel/school-day-actions', () => ({
  getSchoolDaysForRecord: seam('school-days-for-record'),
}));
mock.module('@/lib/sickness/actions', () => ({
  getOwnSicknessReports: seam('own-sickness-reports'),
  getSicknessReportsForRecord: seam('sickness-reports-for-record'),
}));
mock.module('@/lib/service-cases/actions', () => ({
  getServiceCaseDetailByNumber: seam('service-case-detail'),
  getServiceClientOption: seam('service-client-option'),
}));
mock.module('@/lib/ai/files/thread-files', () => ({ getAiFileUrl: seam('ki-file-url') }));
mock.module('@/lib/ai/thread-reads', () => ({
  getAiThreadPage: seam('ki-thread-page'),
  getAiThreadWindow: seam('ki-thread-window'),
  getAiToolDetail: seam('ki-tool-detail'),
}));
mock.module('@/lib/attention/actions', () => ({ getAttentionOverview: seam('attention-overview') }));
mock.module('@/lib/calendar/actions', () => ({ getAbsenceAffectedVisits: seam('absence-affected-visits') }));
mock.module('@/lib/personnel/lifecycle-actions', () => ({
  getOwnPersonnelActions: selfSeam('own-personnel-actions'),
  getPersonnelLifecycle: seam('personnel-lifecycle'),
}));
mock.module('@/lib/time-corrections/read-actions', () => ({
  getProvisionalTimeSummary: seam('provisional-time-summary'),
  getTimeCorrectionRequests: seam('time-correction-requests'),
  getTimeCorrectionHistoryPage: seam('time-correction-history'),
  getTimeCorrectionFormOptions: seam('time-correction-form-options'),
}));
mock.module('@/lib/time-corrections/planned-visit-reads', () => ({
  getPlannedCorrectionVisits: seam('time-correction-planned-visits'),
}));
mock.module('@/lib/time-tracking/break-policy-read', () => ({
  getBreakPolicy: seam('break-policy'),
}));
mock.module('@/lib/time-tracking/closed-period-reads', () => ({
  getClosedTimePeriods: seam('closed-time-periods'),
}));
mock.module('@/lib/time-tracking/approval-holder-reads', () => ({
  getTimeApprovalHolder: seam('time-approval-holder'),
}));
mock.module('@/lib/members/actions', () => ({
  getOrgMembersAction: seam('organization-member-options'),
  getProfilesByIds: async (userIds: string[]) => {
    reads.push({ kind: 'profiles-by-ids', input: userIds });
    return { success: true, profiles: {} };
  },
}));
mock.module('@/lib/wholesaler-access/connection-read', () => ({ readShopChoices: seam('shop-choices') }));
mock.module('@/lib/jobs/actions', () => ({
  getNextJobNumber: seam('next-job-number'),
  getJobDetails: seam('job-details'),
}));
mock.module('@/lib/parking/actions', () => ({
  getJobParkingContexts: seam('job-parking-contexts'),
  getParkingResponsibleOptions: seam('parking-responsible-options'),
}));
mock.module('@/lib/planning/actions', () => ({
  getPlanningOptions: seam('planning-options'),
  getAssignmentAvailability: seam('assignment-availability'),
}));
mock.module('@/lib/incoming-invoices/comparison-server', () => ({
  readInvoiceOrderOptions: seam('invoice-order-options'),
}));
mock.module('@/lib/jobs/option-server', () => ({
  readEntityOptions: seam('entity-options'),
  readSupplierOptions: seam('supplier-options'),
}));
mock.module('@/lib/dispatch/actions', () => ({
  getJobDispatchCards: seam('job-dispatch-cards'),
  getDispatchOverview: seam('dispatch-overview'),
  previewDispatchReadiness: seam('dispatch-readiness'),
}));
mock.module('@/lib/qualifications/actions', () => ({
  getAssignmentTeamOptions: seam('assignment-team-options'),
}));
mock.module('@/lib/qualifications/requirement-actions', () => ({
  getJobQualificationDetail: seam('job-qualification-detail'),
  getProjectCapabilityRequirements: seam('project-capability-requirements'),
}));
mock.module('@/lib/inventory/actions', () => ({
  getJobMaterialLines: seam('job-material-lines'),
  getInventoryPickerPage: seam('inventory-picker-page'),
  getInventoryPickerOptionsForJob: seam('job-inventory-picker-options'),
}));
mock.module('@/lib/inventory/catalog-actions', () => ({ getArticleTerms: seam('article-terms') }));
mock.module('@/lib/inventory/supplier-catalog-search', () => ({
  searchSupplierCatalog: seam('supplier-catalog-search'),
}));
mock.module('@/lib/clients/actions', () => ({ getClientRelations: seam('client-relations') }));
mock.module('@/lib/clients/preview-read', () => ({ getCustomerPreview: seam('customer-preview') }));
mock.module('@/lib/documents/actions', () => ({
  getAttachableDocuments: seam('attachable-documents'),
  getMaintenanceCoverageDocuments: seam('maintenance-coverage-documents'),
  getDocumentViewSignedUrl: seam('document-view-url'),
  getDocumentLinkEmployees: seam('document-link-employees'),
}));
mock.module('@/lib/responsibilities/substitute-absence-read', () => ({
  getSubstituteAbsences: seam('responsibility-substitute-absences'),
}));
mock.module('@/lib/work-artifacts/actions', () => ({
  getWorkArtifacts: seam('work-artifacts'),
  getWorkArtifactDetail: seam('work-artifact-detail'),
}));
mock.module('@/lib/work-lifecycle/actions', () => ({
  getWorkLifecycleSnapshot: seam('work-lifecycle-snapshot'),
  getApprovedArtifactActionsForTarget: seam('approved-artifact-actions'),
  searchWorkPredecessors: seam('work-predecessor-search'),
}));
mock.module('@/lib/installed-equipment/list-page-server', () => ({
  getInstalledEquipmentPage: seam('equipment-page'),
}));
mock.module('@/lib/settings/customer-number-read', () => ({
  searchAccountingCustomers: seam('accounting-customers'),
}));
mock.module('@/lib/search/global-search-server', () => ({
  searchEverywhere: seam('global-search'),
}));
mock.module('@/lib/service-cases/list-page-server', () => ({
  getServiceCasePage: seam('service-case-page'),
}));
mock.module('@/lib/installed-equipment/replacement-renewal-plan-read', () => ({
  getReplacementRenewalPlan: seam('replacement-renewal-plan'),
}));
mock.module('@/lib/installed-equipment/actions', () => ({
  getInstalledEquipmentDetailByNumber: seam('equipment-detail'),
}));
mock.module('@/lib/installed-equipment/field-history-reads', () => ({
  fieldHistoryInputSchema: z.object({
    jobId: z.string(),
    equipmentId: z.string(),
    before: z.string().nullable(),
  }),
  fieldDocumentsInputSchema: z.object({ jobId: z.string(), equipmentId: z.string() }),
  getFieldEquipmentHistory: seam('equipment-field-history'),
  getFieldEquipmentDocuments: seam('equipment-field-documents'),
}));
mock.module('@/lib/installed-equipment/open-findings-reads', () => ({
  equipmentOpenFindingsInputSchema: z.object({ equipmentId: z.string() }),
  getEquipmentOpenFindings: seam('equipment-open-findings'),
}));
mock.module('@/lib/installed-equipment/source-options-server', () => ({
  getEquipmentSourceOptions: seam('equipment-sources'),
}));
mock.module('@/lib/time-tracking/picker-actions', () => ({ getJobsForPicker: seam('job-picker-jobs') }));
mock.module('@/lib/maintenance/billing-reads', () => ({
  getMaintenanceBillingPage: seam('maintenance-billing'),
}));
mock.module('@/lib/maintenance/actions', () => ({
  getMaintenanceWorkspace: seam('maintenance-workspace'),
  getMaintenanceEvidenceOptions: seam('maintenance-evidence-options'),
}));
mock.module('@/lib/on-call/actions', () => ({ getOnCallOverview: seam('on-call-overview') }));
mock.module('@/lib/service-reports/page-actions', () => ({
  getCompletedVisitPage: seam('completed-maintenance-visits'),
  getServiceReportDelivery: seam('service-report-delivery'),
}));
mock.module('@/lib/invoices/delivery-actions', () => ({
  getInvoiceDeliveryDefaults: seam('invoice-delivery-defaults'),
}));
mock.module('@/lib/invoices/preview-read', () => ({ readInvoicePreview: seam('invoice-preview') }));
mock.module('@/lib/offers/delivery-read', () => ({
  getOfferRevisionDelivery: seam('offer-revision-delivery'),
}));
mock.module('@/lib/offers/reads', () => ({ readOfferPreview: seam('offer-preview') }));
mock.module('@/lib/work-templates/actions', () => ({
  getWorkTemplates: seam('work-templates'),
  getWorkTemplate: seam('work-template-detail'),
  getPublishedWorkTemplates: seam('published-work-templates'),
  getWorkTemplatePreview: seam('work-template-preview'),
}));

const { GET } = await import('@/app/api/background-read/route');
const { BACKGROUND_READS } = await import('@/lib/data/background-reads');
function request(kind: string, input?: unknown): Request {
  const query = new URLSearchParams({ kind });
  if (input !== undefined) query.set('input', typeof input === 'string' ? input : JSON.stringify(input));
  return new Request(`http://localhost/api/background-read?${query}`);
}
async function check(request: Request, status: number, expected: unknown): Promise<void> {
  const response = await GET(request);
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), expected);
}
const failure = (error: string) => ({ success: false, error });

// Identity first: no registered reader runs for an anonymous or foreign caller.
identity = { user: null, error: null };
await check(request('own-vacation-overview'), 401, failure('not_authenticated'));
identity = { user: { id: 'caller' }, error: null };
memberships = [];
await check(request('own-vacation-overview'), 403, failure('no_active_org'));
// A member whose access starts later has no operational membership, yet reads
// their own personnel items: a self-service read checks the identity only.
reads = [];
await check(request('own-personnel-actions'), 200, { success: true, kind: 'own-personnel-actions' });
assert.deepEqual(reads, [{ kind: 'own-personnel-actions', input: undefined }]);
reads = [];
memberships = [{ orgId: organizationId, role: 'employee' }];
await check(
  request('time-correction-requests', { organizationId: foreignOrg, scope: 'approvals' }),
  403,
  failure('organization_changed'),
);
await check(
  request('service-case-page', { organizationId: foreignOrg, search: '', status: 'open', page: 1 }),
  403,
  failure('organization_changed'),
);
await check(
  request('service-case-detail', { organizationId: foreignOrg, caseNumber: 'SF-1' }),
  403,
  failure('organization_changed'),
);
await check(request('job-picker-jobs', { organizationId: foreignOrg }), 403, failure('organization_changed'));
// An entity picker of another organization, also with that organization's selected ids.
await check(
  request('entity-options', { organizationId: foreignOrg, kind: 'clients', selectedIds: [jobId] }),
  403,
  failure('organization_changed'),
);
await check(
  request('equipment-detail', { organizationId: foreignOrg, equipmentNumber: 'AN-1' }),
  403,
  failure('organization_changed'),
);
await check(
  request('equipment-open-findings', { organizationId: foreignOrg, equipmentId: jobId }),
  403,
  failure('organization_changed'),
);
// The sources of another organization's equipment and work.
await check(
  request('equipment-sources', {
    organizationId: foreignOrg,
    equipmentId: jobId,
    work: { type: 'job', id: jobId },
  }),
  403,
  failure('organization_changed'),
);
assert.equal(reads.length, 0);

// Auth rejecting the token or session itself is a signed-out caller (401).
for (const error of [
  new AuthSessionMissingError(),
  new AuthApiError('invalid JWT', 401, 'bad_jwt'),
  new AuthApiError('revoked refresh', 400, 'refresh_token_not_found'),
  new AuthApiError('reused refresh', 400, 'refresh_token_already_used'),
  new AuthApiError('session timebox reached', 403, 'session_expired'),
  new AuthApiError('deleted user', 403, 'user_not_found'),
  new AuthApiError('banned user', 403, 'user_banned'),
]) {
  identity = { user: null, error };
  await check(request('own-vacation-overview'), 401, failure('not_authenticated'));
}

// Every other failure of the identity check is an availability failure (500):
// it is neither a signed-out caller nor access, and no membership or reader
// runs behind it. Unknown or code-less 401/403 answers belong here too, since
// a gateway or API-key problem answers with those statuses (incident 2026-09-30).
const membershipReadsBeforeFailures = membershipReads;
for (const scenario of [
  { user: null, error: new AuthRetryableFetchError('network unavailable', 0) },
  { user: null, error: new AuthApiError('private provider detail', 503, 'unexpected_failure') },
  { user: null, error: new AuthApiError('rate limited', 429, 'over_request_rate_limit') },
  { user: null, error: new AuthApiError('Invalid API key', 401, undefined) },
  { user: null, error: new AuthApiError('gateway refused', 403, undefined) },
  { user: null, error: new AuthApiError('newer server code', 401, 'code_this_sdk_does_not_know') },
  // An error outranks an accompanying user value.
  { user: { id: 'caller' }, error: new AuthApiError('partial answer', 500, 'unexpected_failure') },
  { user: null, error: null, throws: new TypeError('fetch failed: http://auth.internal/secret-token') },
]) {
  identity = scenario;
  await check(request('own-vacation-overview'), 500, failure('unexpected_error'));
}
identity = { user: { id: 'caller' }, error: null };
assert.equal(reads.length, 0);
assert.equal(membershipReads, membershipReadsBeforeFailures);
// Failure logs carry names, statuses and codes, never the provider's message or request.
assert.ok(logged.length > 0);
for (const line of logged) {
  assert.doesNotMatch(line, /private provider detail|secret-token|Invalid API key|gateway refused/);
}

// Closed registry and validated inputs.
for (const bad of [
  request('write-anything'),
  request('time-entries', { organizationId }),
  request('time-entries', '{not json'),
  request('job-dispatch-cards', { jobId: 'not-a-uuid' }),
  request('work-template-detail', { templateId: 'not-a-uuid' }),
  // The unsearched office page comes with the page render.
  request('inventory-picker-page', { search: '' }),
  request('dispatch-readiness', { jobId, occurrenceId: jobId }),
  request('service-case-page', { organizationId, search: '', status: 'archived', page: 1 }),
  new Request(`${request('own-vacation-overview').url}&kind=own-sickness-reports`),
  new Request('http://localhost/api/background-read'),
]) {
  await check(bad, 400, failure('invalid_input'));
}
assert.equal(reads.length, 0);

// Every registered kind reaches exactly its reader, at background priority.
const inputs: Record<string, unknown> = {
  'replacement-renewal-plan': { predecessorId: jobId, planId: jobId, replacementKey: jobId },
  'planning-options': {
    organizationId,
    kind: 'employees',
    query: '',
    offset: 0,
    selectedIds: [],
    defaultUserIds: [],
  },
  'organization-member-options': { organizationId },
  'invoice-order-options': {
    organizationId,
    kind: 'supplier-invoice-orders',
    supplierInvoiceId: jobId,
    query: '',
    offset: 0,
    selectedIds: [],
    purpose: 'filter',
  },
  'supplier-options': {
    organizationId,
    kind: 'inventory-suppliers',
    query: '',
    offset: 0,
    selectedIds: [],
    purpose: 'filter',
  },
  'entity-options': {
    organizationId,
    kind: 'projects',
    query: 'Bad',
    offset: 50,
    selectedIds: [jobId],
    purpose: 'job-project',
    clientId: jobId,
  },
  'time-entries': {
    organizationId,
    from: '2026-09-14T00:00:00.000Z',
    to: '2026-09-20T23:59:59.999Z',
    userId: jobId,
    status: 'pending',
  },
  'time-entry-audit-events': {
    organizationId,
    from: '2026-09-14T00:00:00.000Z',
    to: '2026-09-20T23:59:59.999Z',
    userId: jobId,
  },
  'weekly-targets': { userId: jobId },
  'provisional-time-summary': { organizationId, userId: jobId },
  'profiles-by-ids': { userIds: [jobId] },
  'pending-session-details': [{ id: jobId, version: '2026-07-14T06:00:00.000Z' }],
  'weekly-outcome-numbers': { organizationId },
  'pending-sessions': { organizationId },
  'pending-change-requests': { organizationId },
  'time-correction-requests': { organizationId, scope: 'approvals' },
  'time-correction-history': { organizationId, page: 2 },
  'time-correction-form-options': { organizationId },
  'time-correction-planned-visits': { organizationId, localDate: '2026-10-26', employeeRecordId: jobId },
  'closed-time-periods': { organizationId },
  'break-policy': { organizationId },
  'time-approval-holder': { organizationId },
  'time-entries-for-job': { jobId },
  'parked-jobs': { organizationId },
  'job-dispatch-cards': { jobId },
  'job-qualification-detail': { jobId },
  'job-material-lines': { jobId },
  'shop-choices': { organizationId },
  'work-artifacts': { targetType: 'job', targetId: jobId },
  'work-lifecycle-snapshot': { targetType: 'project', targetId: jobId },
  'equipment-page': { organizationId, search: 'kessel', category: 'all', includeArchived: true, page: 2 },
  'service-case-page': { organizationId, search: '', status: 'open', page: 1 },
  'service-case-detail': { organizationId, caseNumber: 'SF-1' },
  'service-client-option': { organizationId, clientId: jobId },
  'request-work-targets': { organizationId, requestId: jobId, query: ' Heiz ' },
  'work-request-entries': { organizationId, kind: 'service_case', id: jobId },
  'work-billing-parties': { organizationId, kind: 'request', id: jobId },
  'personnel-lifecycle': { employeeRecordId: jobId },
  'sickness-reports-for-record': { employeeRecordId: jobId },
  'school-days-for-record': { employeeRecordId: jobId },
  'job-picker-jobs': { organizationId, query: 'Heizung', limit: 100, selectedJobId: jobId },
  'dispatch-overview': { from: '2026-10-02', to: '2026-10-16' },
  'work-template-detail': { templateId: jobId },
  'project-job-time-entries': { projectId: jobId },
  'equipment-detail': { organizationId, equipmentNumber: 'AN-1' },
  'equipment-sources': { organizationId, equipmentId: jobId, work: { type: 'project', id: jobId } },
  'maintenance-billing': { organizationId, search: '', settled: false, page: 1, includeRows: true },
  'maintenance-workspace': {
    organizationId,
    search: 'kessel',
    overdueOnly: true,
    duePage: 1,
    planPage: 2,
    coveragePage: 3,
  },
  'on-call-overview': { organizationId },
  'completed-maintenance-visits': { organizationId, page: 2 },
  'service-report-delivery': { reportId: jobId },
  'offer-revision-delivery': { offerId: jobId, revision: 2 },
  'offer-preview': { offerId: jobId },
  'invoice-delivery-defaults': { invoiceId: jobId },
  'invoice-preview': { invoiceId: jobId },
  'published-work-templates': { targetType: 'project' },
  'work-template-preview': { versionId: jobId, targetType: 'job', jobId },
  'approved-artifact-actions': { targetType: 'job', targetId: jobId },
  'client-relations': { clientId: jobId },
  'customer-preview': { clientId: jobId },
  'site-billing-recipient': { siteId: jobId },
  'attachable-documents': { targetType: 'job', targetId: jobId, searchQuery: 'Plan', category: 'all' },
  'inventory-picker-page': { search: '', exactItemId: jobId },
  'job-inventory-picker-options': { jobId, search: 'Rohr', exactItemId: jobId },
  'article-terms': { itemId: jobId },
  'supplier-catalog-search': { search: 'Kupferrohr' },
  'dispatch-readiness': { occurrenceId: jobId },
  'assignment-availability': { organizationId, localDate: '2026-11-04' },
  'absence-affected-visits': { employeeRecordId: jobId, startDate: '2026-10-30', endDate: null },
  'maintenance-coverage-documents': { maintenanceCoverageId: jobId },
  'maintenance-evidence-options': { jobId },
  'equipment-field-history': { jobId, equipmentId: jobId, before: '2026-10-01|visit:1' },
  'equipment-field-documents': { jobId, equipmentId: jobId },
  'equipment-open-findings': { organizationId, equipmentId: jobId },
  'next-job-number': { organizationId },
  'next-project-number': { organizationId },
  'next-request-number': { organizationId },
  'next-personnel-number': { organizationId },
  'document-view-url': { organizationId, documentId: jobId },
  'document-link-employees': { organizationId },
  'responsibility-substitute-absences': { organizationId },
  'vacation-days-preview': {
    organizationId,
    startDate: '2026-10-19',
    endDate: '2026-10-23',
    dayPortion: 'full',
  },
  'project-job-page': { projectId: jobId, page: 2 },
  'work-list-preview': { organizationId, targetType: 'job', targetId: jobId },
  'job-details': { jobId },
  'project-details': { projectId: jobId },
  'project-capability-requirements': { projectId: jobId },
  'work-artifact-detail': { artifactId: jobId },
  'instruction-items': { targetType: 'project', targetId: jobId },
  'work-predecessor-search': { organizationId, type: 'job', query: '  Heiz ' },
  'accounting-customers': { organizationId, search: 'H'.repeat(300) },
  'global-search': { organizationId, query: ' 0711 / 123 45 ' },
  'ki-thread-page': { organizationId },
  'ki-thread-window': { organizationId, threadId: jobId },
  'ki-tool-detail': { organizationId, threadId: jobId, key: 'turn:tool:1' },
  'ki-file-url': { organizationId, fileId: jobId },
};
// What each reader receives: some take the bare identifier, the rest the validated object.
const readerArguments: Record<string, unknown> = {
  'offer-preview': jobId,
  'invoice-delivery-defaults': jobId,
  'invoice-preview': jobId,
  'completed-maintenance-visits': { page: 2 },
  'organization-member-options': organizationId,
  'profiles-by-ids': [jobId],
  // The reader takes the organization from the session.
  'weekly-outcome-numbers': undefined,
  'pending-sessions': organizationId,
  'pending-change-requests': organizationId,
  'on-call-overview': organizationId,
  'time-correction-requests': [organizationId, 'approvals'],
  'time-correction-history': [organizationId, 2],
  'time-correction-form-options': organizationId,
  'closed-time-periods': organizationId,
  'break-policy': organizationId,
  'time-approval-holder': organizationId,
  'time-entries-for-job': jobId,
  'job-dispatch-cards': jobId,
  'job-qualification-detail': jobId,
  'job-material-lines': jobId,
  'own-vacation-overview': undefined,
  'shop-choices': undefined,
  'own-sickness-reports': undefined,
  'pending-vacation-for-approver': undefined,
  'decidable-approved-vacation': undefined,
  'service-case-detail': 'SF-1',
  'service-client-option': jobId,
  // The readers never receive the organization: they take it from the session.
  'request-work-targets': { requestId: jobId, query: 'Heiz' },
  'work-request-entries': { kind: 'service_case', id: jobId },
  'work-billing-parties': { kind: 'request', id: jobId },
  'attention-overview': undefined,
  'own-personnel-actions': undefined,
  'personnel-lifecycle': jobId,
  'sickness-reports-for-record': jobId,
  'school-days-for-record': jobId,
  'dispatch-overview': ['2026-10-02', '2026-10-16'],
  'work-templates': undefined,
  'work-template-detail': jobId,
  'project-job-time-entries': jobId,
  'equipment-detail': 'AN-1',
  'equipment-open-findings': { equipmentId: jobId },
  'published-work-templates': 'project',
  'assignment-team-options': undefined,
  'client-relations': jobId,
  'customer-preview': jobId,
  'site-billing-recipient': jobId,
  'inventory-picker-page': ['', jobId],
  'job-inventory-picker-options': [jobId, 'Rohr', jobId],
  'article-terms': jobId,
  'supplier-catalog-search': 'Kupferrohr',
  'parking-responsible-options': undefined,
  'maintenance-coverage-documents': jobId,
  'maintenance-evidence-options': jobId,
  'next-job-number': undefined,
  'next-project-number': undefined,
  'next-request-number': undefined,
  'next-personnel-number': undefined,
  'document-view-url': jobId,
  'document-link-employees': undefined,
  'responsibility-substitute-absences': undefined,
  'assignment-availability': { localDate: '2026-11-04' },
  // The readers never receive the organization: they take it from the session.
  'vacation-days-preview': { startDate: '2026-10-19', endDate: '2026-10-23', dayPortion: 'full' },
  'job-details': jobId,
  'project-details': jobId,
  'project-capability-requirements': jobId,
  'work-artifact-detail': jobId,
  'instruction-items': jobId,
  'work-predecessor-search': { type: 'job', query: 'Heiz' },
  // The search checks the organization against the session itself.
  'global-search': { organizationId, query: '0711 / 123 45' },
};
for (const kind of Object.keys(BACKGROUND_READS)) {
  reads = [];
  const input = inputs[kind];
  const response = await GET(request(kind, input));
  assert.equal(response.status, 200, kind);
  assert.equal(reads.length, 1, kind);
  assert.equal(reads[0]?.kind, kind);
  assert.deepEqual(reads[0]?.input, kind in readerArguments ? readerArguments[kind] : input, kind);
}
reads = [];
await GET(request('instruction-items', { targetType: 'job', targetId: jobId }));
assert.deepEqual(reads, [{ kind: 'instruction-items:job', input: jobId }]);
// A tab from before a deployment names no organization for the Parkplatz.
reads = [];
await check(request('parked-jobs', {}), 200, { success: true, kind: 'parked-jobs', input: {} });
// The dependency dialog opens with the first predecessors; one typed character is no search.
reads = [];
await GET(request('work-predecessor-search', { organizationId, type: 'project', query: '' }));
assert.deepEqual(reads, [{ kind: 'work-predecessor-search', input: { type: 'project', query: '' } }]);
await check(
  request('work-predecessor-search', { organizationId, type: 'project', query: 'H' }),
  400,
  failure('invalid_input'),
);

// Every registered kind, with its valid input: no reader runs for a caller
// without identity, and none for an input that names another organization.
reads = [];
identity = { user: null, error: null };
for (const kind of Object.keys(BACKGROUND_READS)) {
  await check(request(kind, inputs[kind]), 401, failure('not_authenticated'));
}
identity = { user: { id: 'caller' }, error: null };
const organizationNamingKinds: string[] = [];
for (const kind of Object.keys(BACKGROUND_READS)) {
  const input = inputs[kind];
  if (typeof input !== 'object' || input === null || !('organizationId' in input)) continue;
  organizationNamingKinds.push(kind);
  await check(request(kind, { ...input, organizationId: foreignOrg }), 403, failure('organization_changed'));
}
assert.equal(reads.length, 0);
// The moved effect reads that name no record, or sign a file address, name
// their organization; the id reads rely on their reader's organization filter.
for (const kind of [
  'parked-jobs',
  'next-job-number',
  'next-project-number',
  'next-request-number',
  'next-personnel-number',
  'document-view-url',
  'document-link-employees',
  'responsibility-substitute-absences',
  'vacation-days-preview',
  'work-predecessor-search',
  'work-list-preview',
  'time-correction-planned-visits',
  'global-search',
]) {
  assert.ok(organizationNamingKinds.includes(kind), `${kind} names its organization`);
}

// A thrown reader never leaks its message.
failRead = true;
await check(request('own-sickness-reports'), 500, failure('unexpected_error'));

// The client starts every read at once and treats a bad envelope as a failure.
const { readInBackground } = await import('@/lib/data/background-read-client');
const originalFetch = globalThis.fetch;
const pending: Array<{ url: URL; init: RequestInit | undefined; resolve: (response: Response) => void }> = [];
globalThis.fetch = Object.assign(
  (input: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((resolve) =>
      pending.push({ url: new URL(String(input), 'http://localhost'), init, resolve }),
    ),
  { preconnect: originalFetch.preconnect },
);
try {
  const first = readInBackground('own-vacation-overview', {});
  const second = readInBackground('job-dispatch-cards', { jobId });
  assert.equal(pending.length, 2, 'both reads start without waiting for a Server Action');
  for (const item of pending) {
    assert.equal(item.url.pathname, '/api/background-read');
    assert.equal(item.init?.cache, 'no-store');
    assert.equal(item.init?.credentials, 'same-origin');
    assert.equal(item.init?.method ?? 'GET', 'GET');
  }
  assert.equal(pending[1]?.url.searchParams.get('input'), JSON.stringify({ jobId }));
  const cards = { success: true, cards: [] };
  pending[1]?.resolve(Response.json(cards));
  assert.deepEqual(await second, cards);
  pending[0]?.resolve(Response.json({ success: true, overview: null }));
  assert.deepEqual(await first, { success: true, overview: null });
  for (const response of [
    Response.json({ overview: 1 }),
    Response.json({ success: true }, { status: 500 }),
    new Response('private upstream detail', { status: 502 }),
  ]) {
    const result = readInBackground('own-vacation-overview', {});
    pending.at(-1)?.resolve(response);
    assert.deepEqual(await result, { success: false, error: 'background_read_failed' });
  }
  const denied = readInBackground('own-vacation-overview', {});
  pending.at(-1)?.resolve(Response.json(failure('not_authorized'), { status: 403 }));
  assert.deepEqual(await denied, failure('not_authorized'));
} finally {
  globalThis.fetch = originalFetch;
}
