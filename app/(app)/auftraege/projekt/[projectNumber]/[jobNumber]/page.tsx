import type { ComponentProps } from 'react';
import { redirect } from 'next/navigation';

import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { getJobByNumber } from '@/lib/jobs/actions';
import { getJobInstructionItems } from '@/lib/jobs/instruction-items-actions';
import { isWorkAbsent } from '@/lib/jobs/work-absence';
import { getJobDocuments } from '@/lib/documents/actions';
import { getInventoryPickerPage, getJobMaterialLines } from '@/lib/inventory/actions';
import { readCurrentWorkLeadName } from '@/lib/projects/work-lead-reads';
import { getProjectByNumber } from '@/lib/projects/actions';
import { getOrgMembersForUser } from '@/lib/members/queries';
import type { OrgMemberInfo } from '@/lib/members/actions';
import {
  JobDetailContentDownload,
  OfficeJobPage,
  WorkChargingBasisSection,
  WorkOrdersSection,
} from '@/components/auftraege/job-detail/job-detail-content-loader';
import { FieldWorkPackPage } from '@/components/auftraege/work-pack/field-work-pack-page';
import { kiPanelProps } from '@/components/ki/ki-panel-entry';
import type { OrgMemberOption } from '@/components/auftraege/shared/employee-multi-select';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { RouteRedirect } from '@/components/shared/route-redirect';
import { getWorkLifecycleSnapshot } from '@/lib/work-lifecycle/actions';
import { getWorkArtifacts } from '@/lib/work-artifacts/actions';
import { getWorkRequestEntries } from '@/lib/requests/work-attach-server';
import { getWorkHandoverWorkspace } from '@/lib/work-handover/actions';
import { readJobOrders } from '@/lib/orders/reads';
import { extraOfferWork } from '@/lib/orders/extra-types';
import type { JobByNumber } from '@/lib/jobs/job-detail-reads';
import { readJobChargingBases } from '@/lib/orders/charging-basis-reads';
import { readWorkSkontoTerms } from '@/lib/offers/reads';
import { workSkontoTermsState } from '@/components/auftraege/job-detail/work-skonto-terms';
import NestedJobDetailLoading from './loading';

interface NestedJobDetailPageProps {
  params: Promise<{ projectNumber: string; jobNumber: string }>;
}

type NestedJobDetailReadScope = {
  projectNumber: string;
  jobNumber: string;
  activeOrgId: string;
  userId: string;
};

/** Starts a read of the job once it arrived; null when the job read failed. */
function afterJob<T>(
  jobResultPromise: ReturnType<typeof getJobByNumber>,
  read: (jobId: string) => Promise<T>,
): Promise<T | null> {
  return jobResultPromise.then((result) => (result.success ? read(result.job.id) : null));
}

/**
 * The office's reads of the job's order sections once the job arrived: its orders (none without
 * one), its Abrechnungsgrundlage, and the agreed Skonto tiers of a job with an order of its own.
 */
async function readJobOrderSections(jobResultPromise: ReturnType<typeof getJobByNumber>) {
  const result = await jobResultPromise;
  if (!result.success) return [null, null, null] as const;
  const target = { targetType: 'job', targetId: result.job.id } as const;
  return Promise.all([
    readJobOrders(result.job.id, result.orders),
    readJobChargingBases(result.job.id, result.hasChargingBasis),
    result.orders?.job ? readWorkSkontoTerms(target) : null,
  ]);
}

// Only the office reaches these reads. The URL alone never identifies the lead's project.
async function readParentLead(
  orgId: string,
  projectRead: ReturnType<typeof getProjectByNumber>,
  jobRead: ReturnType<typeof getJobByNumber>,
) {
  const [parent, child] = await Promise.all([projectRead, jobRead]);
  if (!parent.success || !child.success || child.job.project?.id !== parent.details.project.id) return null;
  return readCurrentWorkLeadName(orgId, { targetType: 'project', targetId: parent.details.project.id });
}

async function loadNestedJobDetailReads({
  projectNumber,
  jobNumber,
  activeOrgId,
  userId,
}: NestedJobDetailReadScope) {
  const projectResultPromise = getProjectByNumber(decodeURIComponent(projectNumber));
  const jobResultPromise = getJobByNumber(decodeURIComponent(jobNumber));
  const instructionItemsResultPromise = afterJob(jobResultPromise, getJobInstructionItems);
  const documentsResultPromise = afterJob(jobResultPromise, getJobDocuments);
  const materialLinesResultPromise = afterJob(jobResultPromise, getJobMaterialLines);
  const inventoryOptionsResultPromise = getInventoryPickerPage();
  const lifecycleResultPromise = jobResultPromise.then((result) =>
    result.success ? getWorkLifecycleSnapshot({ targetType: 'job', targetId: result.job.id }) : null,
  );
  const artifactsResultPromise = jobResultPromise.then((result) =>
    result.success ? getWorkArtifacts({ targetType: 'job', targetId: result.job.id }) : null,
  );
  const handoverWorkspacePromise = jobResultPromise.then((result) =>
    result.success ? getWorkHandoverWorkspace({ targetType: 'job', targetId: result.job.id }) : null,
  );
  // The attached requests arrive with the page, so the section opens without a read of its own.
  const requestEntriesPromise = afterJob(jobResultPromise, (id) =>
    getWorkRequestEntries({ kind: 'job', id }),
  );

  const [
    projectResult,
    projectLead,
    jobResult,
    membersResult,
    instructionItemsResult,
    documentsResult,
    materialLinesResult,
    inventoryOptionsResult,
    lifecycleResult,
    artifactsResult,
    handoverWorkspaceResult,
    requestEntriesResult,
    [ordersResult, chargingResult, skontoResult],
  ] = await Promise.all([
    projectResultPromise,
    readParentLead(activeOrgId, projectResultPromise, jobResultPromise),
    jobResultPromise,
    getOrgMembersForUser(activeOrgId, userId),
    instructionItemsResultPromise,
    documentsResultPromise,
    materialLinesResultPromise,
    inventoryOptionsResultPromise,
    lifecycleResultPromise,
    artifactsResultPromise,
    handoverWorkspacePromise,
    requestEntriesPromise,
    readJobOrderSections(jobResultPromise),
  ]);
  return {
    projectResult,
    projectLead,
    jobResult,
    membersResult,
    instructionItemsResult,
    documentsResult,
    materialLinesResult,
    inventoryOptionsResult,
    lifecycleResult,
    artifactsResult,
    handoverWorkspaceResult,
    requestEntriesResult,
    ordersResult,
    chargingResult,
    skontoResult,
  };
}

/** The page regions fed by the job's member list and secondary reads. */
function nestedJobDetailRegions(
  {
    instructionItemsResult,
    documentsResult,
    materialLinesResult,
    inventoryOptionsResult,
    lifecycleResult,
    artifactsResult,
    handoverWorkspaceResult,
    requestEntriesResult,
    ordersResult,
    chargingResult,
    skontoResult,
  }: Awaited<ReturnType<typeof loadNestedJobDetailReads>>,
  memberRows: readonly OrgMemberInfo[] | null,
  // The job read: its order presence and billing parties sit beside the job.
  { job, orders, billingParties }: Pick<JobByNumber, 'orders' | 'billingParties'> & { job: { id: string } },
) {
  // A failed read stays null so that its region or picker shows the failure instead of an empty list.
  const instructionItems = instructionItemsResult?.success ? instructionItemsResult.items : null;
  const documents = documentsResult?.success ? documentsResult.documents : null;
  const materialLines = materialLinesResult?.success ? materialLinesResult.lines : null;
  const inventoryItems = inventoryOptionsResult.success ? inventoryOptionsResult.items : null;
  const inventoryLocations = inventoryOptionsResult.success ? inventoryOptionsResult.locations : null;
  // Only a holder of the handover review may read the workspace; for everyone else the summary stays hidden.
  const handoverWorkspace = handoverWorkspaceResult?.success
    ? handoverWorkspaceResult.workspace
    : handoverWorkspaceResult?.error === 'work_handover_not_authorized'
      ? 'not_reviewer'
      : null;

  const members: OrgMemberOption[] | null =
    memberRows?.map((member) => ({
      userId: member.user_id,
      firstName: member.first_name,
      lastName: member.last_name,
      role: member.role,
    })) ?? null;

  return {
    members,
    instructionItems,
    initialArtifacts: artifactsResult?.success ? artifactsResult.artifacts : null,
    documents,
    materialLines,
    inventoryItems,
    inventoryLocations,
    lifecycleSnapshot: lifecycleResult?.success ? lifecycleResult.snapshot : null,
    handoverWorkspace,
    requestEntries: requestEntriesResult?.success ? requestEntriesResult.entries : undefined,
    ordersSection: (
      <>
        <WorkOrdersSection
          key={`orders:${job.id}`}
          orders={ordersResult?.success ? ordersResult.orders : 'failed'}
          extras={ordersResult?.success ? ordersResult.extras : 'failed'}
          offerWork={extraOfferWork({
            ordered: Boolean(orders?.job || orders?.project),
            versions: chargingResult?.success ? chargingResult.versions : null,
            customer: billingParties ? billingParties.hasClient : null,
          })}
          skontoTerms={skontoResult && workSkontoTermsState(skontoResult)}
        />
        <WorkChargingBasisSection
          key={`basis:${job.id}`}
          target={{ targetType: 'job', targetId: job.id }}
          bases={chargingResult?.success ? { versions: chargingResult.versions } : 'failed'}
          order={orders?.job ? 'present' : orders?.project ? 'project' : 'none'}
        />
      </>
    ),
  } satisfies Partial<ComponentProps<typeof OfficeJobPage>>;
}

async function NestedJobDetailData({
  projectNumber,
  jobNumber,
}: {
  projectNumber: string;
  jobNumber: string;
}) {
  const { user, membership } = await resolvePageMembership();
  if (!membership) redirect('/auftraege');

  const activeOrgId = membership.orgId;
  const isAdminOrManager = canDoOfficeWork(membership.role);
  if (!isAdminOrManager) {
    return (
      <FieldWorkPackPage
        jobNumber={jobNumber}
        expectedProjectNumber={projectNumber}
        currentUserId={user.id}
      />
    );
  }
  const reads = await loadNestedJobDetailReads({ projectNumber, jobNumber, activeOrgId, userId: user.id });
  const { projectResult, jobResult, membersResult } = reads;

  // Missing or forbidden work leaves the page, also while the other read fails; a failed read alone must
  // not look like it, and keeps the last page of the job.
  const absent = [jobResult, projectResult].some((read) => !read.success && isWorkAbsent(read.error));
  const readKey = `${activeOrgId}/${user.id}/${projectNumber}/${jobNumber}`;
  if (!absent && !jobResult.success) {
    return (
      <OfficeJobPage
        readKey={readKey}
        failure={<RegionLoadError title="Der Auftrag konnte nicht geladen werden" />}
      />
    );
  }

  if (!absent && !projectResult.success) {
    return (
      <OfficeJobPage
        readKey={readKey}
        failure={<RegionLoadError title="Das Projekt konnte nicht geladen werden" />}
      />
    );
  }

  if (!projectResult.success || !jobResult.success) {
    return (
      <RouteRedirect href="/auftraege">
        <NestedJobDetailLoading />
      </RouteRedirect>
    );
  }

  const { project } = projectResult.details;
  const { job } = jobResult;
  const regions = nestedJobDetailRegions(
    reads,
    membersResult.success ? membersResult.members : null,
    jobResult,
  );
  if (job.project?.id !== project.id) {
    return (
      <RouteRedirect href="/auftraege">
        <NestedJobDetailLoading />
      </RouteRedirect>
    );
  }

  return (
    <OfficeJobPage
      readKey={readKey}
      job={job}
      projectLead={reads.projectLead?.success ? { name: reads.projectLead.name } : 'failed'}
      parentProject={{
        id: project.id,
        name: project.name,
        projectNumber: project.projectNumber,
      }}
      isAdminOrManager={isAdminOrManager}
      currentUserId={user.id}
      billingParties={jobResult.billingParties}
      waitingIdsBaskets={jobResult.waitingIdsBaskets}
      {...kiPanelProps(activeOrgId, user.id, membership.role, { kind: 'auftrag', id: job.id })}
      {...regions}
    />
  );
}

export default async function NestedJobDetailPage({ params }: NestedJobDetailPageProps) {
  const { projectNumber, jobNumber } = await params;

  return (
    <>
      <JobDetailContentDownload />
      <NestedJobDetailData projectNumber={projectNumber} jobNumber={jobNumber} />
    </>
  );
}
