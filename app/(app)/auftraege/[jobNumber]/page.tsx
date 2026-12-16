import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { logError } from '@/lib/logging';

import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { getJobByNumber } from '@/lib/jobs/actions';
import { getJobInstructionItems } from '@/lib/jobs/instruction-items-actions';
import { getJobDocuments } from '@/lib/documents/actions';
import { getInventoryPickerPage, getJobMaterialLines } from '@/lib/inventory/actions';
import { getOrgMembersForUser } from '@/lib/members/queries';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { JobDetailContent } from '@/components/auftraege/job-detail/job-detail-content';
import { WorkOrdersSection } from '@/components/auftraege/job-detail/work-orders-section';
import { FieldWorkPackPage } from '@/components/auftraege/work-pack/field-work-pack-page';
import type { OrgMemberOption } from '@/components/auftraege/shared/employee-multi-select';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { RouteRedirect } from '@/components/shared/route-redirect';
import { getWorkLifecycleSnapshot } from '@/lib/work-lifecycle/actions';
import { getWorkArtifacts } from '@/lib/work-artifacts/actions';
import { getEffectiveResponsibilityHolderForActor } from '@/lib/responsibilities/server';
import { getWorkHandoverWorkspace } from '@/lib/work-handover/actions';
import { getWorkRequestEntries } from '@/lib/requests/work-attach-server';
import { jobDetailHref } from '@/lib/jobs/routes';
import { workLeadPanelFrom } from '@/lib/projects/work-lead-reads';
import { readJobOrders } from '@/lib/orders/reads';
import { extraOfferWork } from '@/lib/orders/extra-types';
import type { JobByNumber } from '@/lib/jobs/job-detail-reads';
import { readJobChargingBases } from '@/lib/orders/charging-basis-reads';
import { readWorkSkontoTerms } from '@/lib/offers/reads';
import { WorkChargingBasisSection } from '@/components/auftraege/job-detail/work-charging-basis-section';
import { workSkontoTermsState } from '@/components/auftraege/job-detail/work-skonto-terms';
import { kiPanelProps } from '@/components/ki/ki-panel-entry';
import { JobDetailPageSkeleton } from '@/components/loading-states/job-detail-page-skeleton';

interface JobDetailPageProps {
  params: Promise<{ jobNumber: string }>;
}

const WORK_LEAD_NOT_READ = { success: false, error: 'load_failed' } as const;

type ServerSupabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/** Starts every read of the manager job page at once; the job-scoped ones wait for the job. */
function loadJobDetailReads(
  supabase: ServerSupabase,
  { jobNumber, activeOrgId, userId }: { jobNumber: string; activeOrgId: string; userId: string },
) {
  const jobResultPromise = getJobByNumber(decodeURIComponent(jobNumber));
  const instructionItemsResultPromise = jobResultPromise.then((result) =>
    result.success ? getJobInstructionItems(result.job.id) : null,
  );
  const documentsResultPromise = jobResultPromise.then((result) =>
    result.success ? getJobDocuments(result.job.id) : null,
  );
  const materialLinesResultPromise = jobResultPromise.then((result) =>
    result.success ? getJobMaterialLines(result.job.id) : null,
  );
  const inventoryOptionsResultPromise = getInventoryPickerPage();
  const lifecycleResultPromise = jobResultPromise.then((result) =>
    result.success ? getWorkLifecycleSnapshot({ targetType: 'job', targetId: result.job.id }) : null,
  );
  const artifactsResultPromise = jobResultPromise.then((result) =>
    result.success ? getWorkArtifacts({ targetType: 'job', targetId: result.job.id }) : null,
  );
  const approvalHolderPromise = getEffectiveResponsibilityHolderForActor({
    organizationId: activeOrgId,
    responsibility: 'work_artifact_approval',
    actorUserId: userId,
  });
  const handoverWorkspacePromise = jobResultPromise.then((result) =>
    result.success ? getWorkHandoverWorkspace({ targetType: 'job', targetId: result.job.id }) : null,
  );
  // The attached requests arrive with the page, so the section opens without a read of its own.
  const requestEntriesPromise = jobResultPromise.then((result) =>
    result.success ? getWorkRequestEntries({ kind: 'job', id: result.job.id }) : null,
  );
  // The „Projektleitung“ of a standalone job; a job of a project shows its project's.
  // Its holdings ride on the office's job read, so a job without a lead reads nothing more;
  // a job read without them shows the section's failure.
  const workLeadPromise = jobResultPromise.then((result) =>
    result.success && !result.job.project
      ? result.workLeads
        ? workLeadPanelFrom(activeOrgId, result.workLeads)
        : WORK_LEAD_NOT_READ
      : null,
  );

  // Origin request (P1-02): read through the RLS-enforced client, so only
  // managers (who may see requests) get the back-link.
  const originRequestPromise = jobResultPromise.then((result) =>
    result.success
      ? supabase
          .from('client_requests')
          .select('id, request_number, summary')
          .eq('converted_job_id', result.job.id)
          .maybeSingle()
      : null,
  );

  return Promise.all([
    jobResultPromise,
    getOrgMembersForUser(activeOrgId, userId),
    instructionItemsResultPromise,
    documentsResultPromise,
    materialLinesResultPromise,
    inventoryOptionsResultPromise,
    lifecycleResultPromise,
    artifactsResultPromise,
    approvalHolderPromise,
    handoverWorkspacePromise,
    originRequestPromise,
    requestEntriesPromise,
    workLeadPromise,
    // The accepted offers the job was converted from, with their prices; a job without one reads none.
    jobResultPromise.then((result) => (result.success ? readJobOrders(result.job.id, result.orders) : null)),
    // The Abrechnungsgrundlage of work without an accepted offer.
    jobResultPromise.then((result) =>
      result.success ? readJobChargingBases(result.job.id, result.hasChargingBasis) : null,
    ),
    // The agreed Skonto tiers of a job with an order of its own.
    jobResultPromise.then((result) =>
      result.success && result.orders?.job
        ? readWorkSkontoTerms({ targetType: 'job', targetId: result.job.id })
        : null,
    ),
  ]);
}

type JobDetailReads = Awaited<ReturnType<typeof loadJobDetailReads>>;
type OriginRequestRead = JobDetailReads[10];

/**
 * The office's „Auftragsumfang“ with its agreed Skonto tiers and its Nachträge, and the
 * Abrechnungsgrundlage of work without an order.
 */
function jobOrdersSection(
  jobId: string,
  { orders: presence, billingParties }: Pick<JobByNumber, 'orders' | 'billingParties'>,
  ordersResult: JobDetailReads[13],
  chargingResult: JobDetailReads[14],
  skontoResult: JobDetailReads[15],
) {
  return (
    <>
      <WorkOrdersSection
        orders={ordersResult?.success ? ordersResult.orders : 'failed'}
        extras={ordersResult?.success ? ordersResult.extras : 'failed'}
        offerWork={extraOfferWork({
          ordered: Boolean(presence?.job || presence?.project),
          versions: chargingResult?.success ? chargingResult.versions : null,
          customer: billingParties ? billingParties.hasClient : null,
        })}
        skontoTerms={skontoResult && workSkontoTermsState(skontoResult)}
      />
      <WorkChargingBasisSection
        target={{ targetType: 'job', targetId: jobId }}
        bases={chargingResult?.success ? { versions: chargingResult.versions } : 'failed'}
        order={presence?.job ? 'present' : presence?.project ? 'project' : 'none'}
      />
    </>
  );
}

/** Only a holder of the handover review may read the workspace; for everyone else the summary stays hidden. */
function handoverWorkspaceFrom(handoverWorkspaceResult: JobDetailReads[9]) {
  return handoverWorkspaceResult?.success
    ? handoverWorkspaceResult.workspace
    : handoverWorkspaceResult?.error === 'work_handover_not_authorized'
      ? 'not_reviewer'
      : null;
}

function originRequestLink(originRequest: OriginRequestRead) {
  if (originRequest?.error) return 'failed';
  const originRequestRow = originRequest?.data ?? null;
  return originRequestRow
    ? {
        label: originRequestRow.request_number
          ? `Anfrage ${originRequestRow.request_number}`
          : `Anfrage „${originRequestRow.summary}“`,
        href: `/anfragen/${originRequestRow.id}`,
      }
    : null;
}

function memberOptions(rows: Extract<JobDetailReads[1], { success: true }>['members']): OrgMemberOption[] {
  return rows.map((member) => ({
    userId: member.user_id,
    firstName: member.first_name,
    lastName: member.last_name,
    role: member.role,
  }));
}

/** A missing or forbidden job leaves the page; a failed read must not look like one. */
function jobReadRefusal(error: string) {
  if (error === 'fetch_failed' || error === 'unexpected_error') {
    return (
      <RegionLoadError title="Der Auftrag konnte nicht geladen werden">
        Der Auftrag ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
      </RegionLoadError>
    );
  }
  return (
    <RouteRedirect href="/auftraege">
      <JobDetailPageSkeleton />
    </RouteRedirect>
  );
}

async function JobDetailData({ params }: JobDetailPageProps) {
  const { jobNumber } = await params;
  const { user, membership } = await resolvePageMembership();
  if (!membership) redirect('/auftraege');

  const activeOrgId = membership.orgId;
  const isAdminOrManager = canDoOfficeWork(membership.role);
  if (!isAdminOrManager) {
    return <FieldWorkPackPage jobNumber={jobNumber} currentUserId={user.id} />;
  }
  const supabase = await createSupabaseServerClient();
  const [
    result,
    membersResult,
    instructionItemsResult,
    documentsResult,
    materialLinesResult,
    inventoryOptionsResult,
    lifecycleResult,
    artifactsResult,
    approvalHolder,
    handoverWorkspaceResult,
    originRequest,
    requestEntriesResult,
    workLeadResult,
    ordersResult,
    chargingResult,
    skontoResult,
  ] = await loadJobDetailReads(supabase, { jobNumber, activeOrgId, userId: user.id });

  if (!result.success) return jobReadRefusal(result.error);

  if (!membersResult.success) {
    return (
      <RegionLoadError title="Der Auftrag konnte nicht geladen werden">
        Die Mitarbeiterliste ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
      </RegionLoadError>
    );
  }

  const { job } = result;
  const members = memberOptions(membersResult.members);

  // A failed read stays null so that its region shows the failure instead of an empty list.
  const instructionItems = instructionItemsResult?.success ? instructionItemsResult.items : null;
  const documents = documentsResult?.success ? documentsResult.documents : null;
  const materialLines = materialLinesResult?.success ? materialLinesResult.lines : null;
  const inventoryItems = inventoryOptionsResult.success ? inventoryOptionsResult.items : null;
  const inventoryLocations = inventoryOptionsResult.success ? inventoryOptionsResult.locations : null;
  const handoverWorkspace = handoverWorkspaceFrom(handoverWorkspaceResult);
  if (job.project?.projectNumber) {
    redirect(jobDetailHref(job, job.project));
  }

  if (originRequest?.error) logError('Job detail: origin request read failed', originRequest.error);

  return (
    <JobDetailContent
      job={job}
      members={members}
      isAdminOrManager={isAdminOrManager}
      canApproveWorkArtifacts={Boolean(approvalHolder)}
      instructionItems={instructionItems}
      initialArtifacts={artifactsResult?.success ? artifactsResult.artifacts : null}
      documents={documents}
      materialLines={materialLines}
      inventoryItems={inventoryItems}
      inventoryLocations={inventoryLocations}
      currentUserId={user.id}
      originRequest={originRequestLink(originRequest)}
      requestEntries={requestEntriesResult?.success ? requestEntriesResult.entries : undefined}
      billingParties={result.billingParties}
      waitingIdsBaskets={result.waitingIdsBaskets}
      lifecycleSnapshot={lifecycleResult?.success ? lifecycleResult.snapshot : null}
      handoverWorkspace={handoverWorkspace}
      ordersSection={jobOrdersSection(job.id, result, ordersResult, chargingResult, skontoResult)}
      {...kiPanelProps(activeOrgId, user.id, membership.role, { kind: 'auftrag', id: job.id })}
      {...(workLeadResult ? { workLeadPanel: workLeadResult.success ? workLeadResult.panel : 'failed' } : {})}
    />
  );
}

export default function JobDetailPage({ params }: JobDetailPageProps) {
  return (
    <Suspense fallback={<JobDetailPageSkeleton />}>
      <JobDetailData params={params} />
    </Suspense>
  );
}
