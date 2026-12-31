import { Suspense, type ReactNode } from 'react';
import { getOrgMembersForUser } from '@/lib/members/queries';
import type { OrgMemberOption } from '@/components/auftraege/shared/employee-multi-select';
import type { OriginRequestLink } from '@/components/auftraege/shared/origin-request-line';
import { redirect } from 'next/navigation';
import { logError } from '@/lib/logging';

import { resolvePageMembership } from '@/lib/org/page-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { getProjectDocumentsOverview } from '@/lib/documents/actions';
import { getInventoryPickerPage, getProjectMaterialSummary } from '@/lib/inventory/actions';
import { isWorkAbsent } from '@/lib/jobs/work-absence';
import { readProjectOfficeFacts } from '@/lib/projects/project-office-facts';
import { getProjectByNumber } from '@/lib/projects/actions';
import { UrlFlashBanner } from '@/components/ui/banner';
import { ProjectDetailContent } from '@/components/auftraege/project-detail/project-detail-content';
import type { ProjectPageProps } from '@/components/auftraege/project-detail/use-project-detail-state';
import {
  OfficeProjectDownload,
  OfficeProjectPage,
  ProjectChargingBasisSection,
  ProjectOrdersSection,
} from '@/components/auftraege/project-detail/office-project-loader';
import { JOB_BACK } from '@/components/auftraege/job-detail/job-record-labels';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { RouteRedirect } from '@/components/shared/route-redirect';
import ProjectDetailLoading from './loading';
import { getWorkLifecycleSnapshot } from '@/lib/work-lifecycle/actions';
import { getWorkArtifacts } from '@/lib/work-artifacts/actions';
import { getProjectInstructionItems } from '@/lib/jobs/instruction-items-actions';
import { getWorkHandoverWorkspace } from '@/lib/work-handover/actions';
import { getLedProjectOverview, getWorkLead } from '@/lib/projects/work-lead-reads';
import { LedProjectPage } from '@/components/auftraege/project-detail/led-project-overview';
import type { LedProjectOverview } from '@/lib/projects/work-lead-types';
import { readWorkOrders, readWorkScope } from '@/lib/orders/reads';
import { extraOfferWork } from '@/lib/orders/extra-types';
import { readWorkChargingBases } from '@/lib/orders/charging-basis-reads';
import { readWorkSkontoTerms } from '@/lib/offers/reads';
import { workSkontoTermsState } from '@/components/auftraege/job-detail/work-skonto-terms';
import { FieldScopeSection } from '@/components/auftraege/work-pack/field-scope-section';

interface ProjectDetailPageProps {
  params: Promise<{ projectNumber: string }>;
}

type ProjectDetailReadScope = {
  projectNumber: string;
  activeOrgId: string;
  userId: string;
  isAdminOrManager: boolean;
};

/** Admin and Büro read the project's „Projektleitung“; an employee reads the jobs they lead as it. */
async function readWorkLeads(
  projectResultPromise: ReturnType<typeof getProjectByNumber>,
  projectNumber: string,
  isAdminOrManager: boolean,
) {
  if (!isAdminOrManager) {
    return {
      workLeadResult: null,
      ledOverviewResult: await getLedProjectOverview(decodeURIComponent(projectNumber)),
    };
  }
  const result = await projectResultPromise;
  return {
    workLeadResult: result.success
      ? await getWorkLead({ targetType: 'project', targetId: result.details.project.id })
      : null,
    ledOverviewResult: null,
  };
}

/**
 * The leads as readWorkLeads reads them, and the project's orders: with prices
 * and, once the project has one, the agreed Skonto tiers for Admin and Büro,
 * as scope without prices for its „Projektleitung“.
 */
async function readLeadsAndOrders(
  projectResultPromise: ReturnType<typeof getProjectByNumber>,
  projectNumber: string,
  isAdminOrManager: boolean,
) {
  const [project, workLeadReads] = await Promise.all([
    projectResultPromise,
    readWorkLeads(projectResultPromise, projectNumber, isAdminOrManager),
  ]);
  const { ledOverviewResult } = workLeadReads;
  const officeTarget =
    isAdminOrManager && project.success
      ? ({ targetType: 'project', targetId: project.details.project.id } as const)
      : null;
  const chargingPromise = officeTarget ? readWorkChargingBases(officeTarget) : null;
  const [[ordersResult, skontoResult, extrasFailed], leadScopeResult, chargingResult] = await Promise.all([
    officeTarget && chargingPromise
      ? readOrdersAndSkontoTerms(officeTarget, chargingPromise)
      : [null, null, false],
    ledOverviewResult?.success
      ? readWorkScope({ targetType: 'project', targetId: ledOverviewResult.overview.projectId })
      : null,
    chargingPromise,
  ]);
  return {
    ...workLeadReads,
    ordersResult,
    skontoResult,
    extrasFailed,
    leadScopeResult,
    chargingResult,
    officeTarget,
    offerWork: extraOfferWork({
      ordered: Boolean(ordersResult?.success && ordersResult.orders.length > 0),
      versions: chargingResult?.success ? chargingResult.versions : null,
      customer: project.success ? project.details.project.clientId !== null : null,
    }),
  };
}

/**
 * The project's orders and, once it holds one, its agreed Skonto tiers.
 * Without an order, its Nachträge once it holds one or its newest
 * Abrechnungsgrundlage is a Festpreis, which opens them; the third value says
 * that read failed, which only the Nachträge section shows.
 */
async function readOrdersAndSkontoTerms(
  officeTarget: { targetType: 'project'; targetId: string },
  chargingPromise: ReturnType<typeof readWorkChargingBases>,
) {
  const ordersResult = await readWorkOrders(officeTarget);
  if (!ordersResult.success) return [ordersResult, null, false] as const;
  if (ordersResult.orders.length > 0)
    return [ordersResult, await readWorkSkontoTerms(officeTarget), false] as const;
  // A failed read of the Abrechnungsgrundlage shows in its own section; the Nachträge are read anyway.
  const charging = await chargingPromise;
  if (charging.success && charging.versions.length === 0) return [ordersResult, null, false] as const;
  const extrasResult = await readWorkOrders(officeTarget, false);
  if (!extrasResult.success) return [ordersResult, null, true] as const;
  const festpreis = charging.success && charging.versions[0]?.basis.kind === 'festpreis';
  const shown = festpreis || Boolean(extrasResult.extras?.items.length);
  return [shown ? extrasResult : ordersResult, null, false] as const;
}

async function loadProjectDetailReads({
  projectNumber,
  activeOrgId,
  userId,
  isAdminOrManager,
}: ProjectDetailReadScope) {
  const projectResultPromise = getProjectByNumber(decodeURIComponent(projectNumber));
  const documentsResultPromise = projectResultPromise.then(async (result) => {
    if (!result.success) return null;
    return getProjectDocumentsOverview(result.details.project.id, result.details.jobs);
  });
  const materialResultPromise = isAdminOrManager
    ? projectResultPromise.then(async (result) => {
        if (!result.success) return null;
        return getProjectMaterialSummary(result.details.project.id);
      })
    : Promise.resolve(null);
  const inventoryOptionsResultPromise = isAdminOrManager ? getInventoryPickerPage() : Promise.resolve(null);
  const lifecycleResultPromise = projectResultPromise.then((result) =>
    result.success
      ? getWorkLifecycleSnapshot({ targetType: 'project', targetId: result.details.project.id })
      : null,
  );
  const artifactsResultPromise = projectResultPromise.then((result) =>
    result.success ? getWorkArtifacts({ targetType: 'project', targetId: result.details.project.id }) : null,
  );
  const instructionItemsResultPromise = projectResultPromise.then((result) =>
    result.success ? getProjectInstructionItems(result.details.project.id) : null,
  );
  const handoverWorkspacePromise = projectResultPromise.then((result) =>
    result.success
      ? getWorkHandoverWorkspace({ targetType: 'project', targetId: result.details.project.id })
      : null,
  );
  const [
    result,
    membersResult,
    documentsResult,
    materialResult,
    inventoryOptionsResult,
    lifecycleResult,
    artifactsResult,
    instructionItemsResult,
    handoverWorkspaceResult,
    workLeadAndOrderReads,
  ] = await Promise.all([
    projectResultPromise,
    // The create-job dialog assigns employees; only managers open it.
    isAdminOrManager ? getOrgMembersForUser(activeOrgId, userId) : null,
    documentsResultPromise,
    materialResultPromise,
    inventoryOptionsResultPromise,
    lifecycleResultPromise,
    artifactsResultPromise,
    instructionItemsResultPromise,
    handoverWorkspacePromise,
    readLeadsAndOrders(projectResultPromise, projectNumber, isAdminOrManager),
  ]);
  return {
    result,
    membersResult,
    documentsResult,
    materialResult,
    inventoryOptionsResult,
    lifecycleResult,
    artifactsResult,
    instructionItemsResult,
    handoverWorkspaceResult,
    ...workLeadAndOrderReads,
  };
}

/** The viewer's lead overview: null when they lead nothing here, `failed` when the read failed. */
function ledOverviewFrom(
  result: Awaited<ReturnType<typeof getLedProjectOverview>> | null,
): LedProjectOverview | 'failed' | null {
  if (!result) return null;
  if (result.success) return result.overview;
  return result.error === 'not_authorized' ? null : 'failed';
}

/**
 * The project's „Auftragsumfang“ and „Abrechnungsgrundlage“, rendered here:
 * with prices for the office, as scope without prices for its
 * „Projektleitung“; null for everyone else.
 */
function projectScopeSection({
  ordersResult,
  skontoResult,
  extrasFailed,
  leadScopeResult,
  chargingResult,
  officeTarget,
  offerWork,
}: Pick<
  ProjectDetailReads,
  | 'ordersResult'
  | 'skontoResult'
  | 'extrasFailed'
  | 'leadScopeResult'
  | 'chargingResult'
  | 'officeTarget'
  | 'offerWork'
>): ReactNode {
  if (ordersResult && officeTarget)
    return (
      <>
        <ProjectOrdersSection
          key={`orders:${officeTarget.targetId}`}
          orders={ordersResult.success ? ordersResult.orders : 'failed'}
          extras={!ordersResult.success || extrasFailed ? 'failed' : ordersResult.extras}
          offerWork={offerWork}
          skontoTerms={skontoResult && workSkontoTermsState(skontoResult)}
        />
        <ProjectChargingBasisSection
          key={`basis:${officeTarget.targetId}`}
          target={officeTarget}
          bases={chargingResult?.success ? { versions: chargingResult.versions } : 'failed'}
          // Recording waits for an order read that found none.
          order={!ordersResult.success ? 'unknown' : ordersResult.orders.length > 0 ? 'present' : 'none'}
        />
      </>
    );
  if (!leadScopeResult) return null;
  return <FieldScopeSection scope={leadScopeResult.success ? leadScopeResult.scope : 'failed'} />;
}

type ProjectDetailReads = Awaited<ReturnType<typeof loadProjectDetailReads>>;

/** The page regions fed by the project's secondary reads. */
function projectDetailRegions(
  {
    membersResult,
    documentsResult,
    materialResult,
    inventoryOptionsResult,
    lifecycleResult,
    artifactsResult,
    instructionItemsResult,
    handoverWorkspaceResult,
    workLeadResult,
    ordersResult,
    skontoResult,
    extrasFailed,
    leadScopeResult,
    chargingResult,
    officeTarget,
    offerWork,
  }: ProjectDetailReads,
  isAdminOrManager: boolean,
) {
  // Null: the office's member read failed, and the jobs show the failure
  // instead of the create-job action. An employee never reads the members.
  const members: OrgMemberOption[] | null = !membersResult
    ? []
    : membersResult.success
      ? membersResult.members.map((member) => ({
          userId: member.user_id,
          firstName: member.first_name,
          lastName: member.last_name,
          role: member.role,
        }))
      : null;

  // A failed read stays null so that its region shows the failure instead of an empty list.
  // The instruction read is manager-only: an employee's refused read stays empty. The documents
  // read admits every caller who may open the project, so its failure shows for every role.
  const documents = documentsResult?.success ? documentsResult.projectDocuments : null;
  const instructionItems = instructionItemsResult?.success
    ? instructionItemsResult.items
    : isAdminOrManager
      ? null
      : [];
  const jobDocumentGroups = documentsResult?.success ? documentsResult.jobDocumentGroups : null;
  const materialSummary = materialResult?.success ? materialResult.summary : null;
  const inventoryItems = inventoryOptionsResult?.success ? inventoryOptionsResult.items : null;
  const inventoryLocations = inventoryOptionsResult?.success ? inventoryOptionsResult.locations : null;
  // Only a holder of the handover review may read the workspace; for everyone else the summary stays hidden.
  const handoverWorkspace = handoverWorkspaceResult?.success
    ? handoverWorkspaceResult.workspace
    : handoverWorkspaceResult?.error === 'work_handover_not_authorized'
      ? 'not_reviewer'
      : null;

  return {
    members,
    instructionItems,
    initialArtifacts: artifactsResult?.success ? artifactsResult.artifacts : null,
    documents,
    jobDocumentGroups,
    materialSummary,
    inventoryItems,
    inventoryLocations,
    lifecycleSnapshot: lifecycleResult?.success ? lifecycleResult.snapshot : null,
    handoverWorkspace,
    ...(workLeadResult && { workLeadPanel: workLeadResult.success ? workLeadResult.panel : 'failed' }),
    scopeSection: projectScopeSection({
      ordersResult,
      skontoResult,
      extrasFailed,
      leadScopeResult,
      chargingResult,
      officeTarget,
      offerWork,
    }),
  } satisfies Partial<ProjectPageProps>;
}

type OriginRequestScope = {
  admin: ReturnType<typeof createSupabaseAdminClient>;
  activeOrgId: string;
  projectId: string;
};

// Origin request (P1-02), for the office alone.
async function readProjectOriginRequest({
  admin,
  activeOrgId,
  projectId,
}: OriginRequestScope): Promise<OriginRequestLink> {
  const { data: originRequestRow, error: originRequestError } = await admin
    .from('client_requests')
    .select('id, request_number, summary')
    .eq('organization_id', activeOrgId)
    .eq('converted_project_id', projectId)
    .maybeSingle();
  if (originRequestError) logError('Project detail: origin request read failed', originRequestError);

  return originRequestError
    ? 'failed'
    : originRequestRow
      ? {
          label: originRequestRow.request_number
            ? `Anfrage ${originRequestRow.request_number}`
            : `Anfrage „${originRequestRow.summary}“`,
          href: `/anfragen/${originRequestRow.id}`,
        }
      : null;
}

/** The office keeps the last project after a failed refresh; without one, the failure stands in the record's frame. */
async function projectReadFailure(readKey: string | null) {
  const message = 'Das Projekt konnte nicht geladen werden';
  if (!readKey) return <RegionLoadError title={message} />;
  const { RecordPageFrame } = await import('@/components/shared/record-page-frame');
  // An empty fallback reserves the title without using the URL or a navigation preview.
  const failure = (
    <RecordPageFrame
      variant="standard"
      back={JOB_BACK}
      number="Projekt"
      fallback=""
      state={{ kind: 'failed', message }}
    />
  );
  return <OfficeProjectPage readKey={readKey} failure={failure} />;
}

// Every answer returns its page alone: a sibling on one path only would move `OfficeProjectPage`, and React
// would start it anew after a failed refresh instead of keeping its last project.
async function ProjectDetailData({ projectNumber }: { projectNumber: string }) {
  const { user, membership } = await resolvePageMembership();
  if (!membership) redirect('/auftraege');

  const activeOrgId = membership.orgId;
  const isAdminOrManager = canDoOfficeWork(membership.role);
  const readKey = isAdminOrManager ? `${activeOrgId}/${user.id}/${projectNumber}` : null;

  const reads = await loadProjectDetailReads({
    projectNumber,
    activeOrgId,
    userId: user.id,
    isAdminOrManager,
  });
  const { result } = reads;

  // A missing or forbidden project leaves the page or shows the lead's view; a failed read decides neither.
  if (!result.success && !isWorkAbsent(result.error)) {
    return projectReadFailure(readKey);
  }

  // A „Projektleitung“ who works on none of the jobs reads the project through the lead's view.
  const ledOverview = ledOverviewFrom(reads.ledOverviewResult);
  if (!result.success && ledOverview) {
    return ledOverview === 'failed' ? (
      <RegionLoadError title="Das Projekt konnte nicht geladen werden" />
    ) : (
      <LedProjectPage
        overview={ledOverview}
        scopeSection={projectScopeSection({ ...reads, ordersResult: null, officeTarget: null })}
        currentUserId={user.id}
      />
    );
  }

  if (!result.success) {
    return (
      <RouteRedirect href="/auftraege">
        <ProjectDetailLoading />
      </RouteRedirect>
    );
  }

  const { project, client, jobs, derivedStatus } = result.details;
  const page = {
    project,
    client,
    jobs,
    derivedStatus,
    currentUserId: user.id,
    ...projectDetailRegions(reads, isAdminOrManager),
  };
  if (!readKey) {
    return <ProjectDetailContent {...page} ledOverview={ledOverview} />;
  }
  const [officeFacts, originRequest] = await Promise.all([
    readProjectOfficeFacts(membership, result.details),
    readProjectOriginRequest({ admin: createSupabaseAdminClient(), activeOrgId, projectId: project.id }),
  ]);
  return (
    <OfficeProjectPage {...page} readKey={readKey} officeFacts={officeFacts} originRequest={originRequest} />
  );
}

function DeletedJobBanner() {
  return (
    <Suspense fallback={null}>
      <UrlFlashBanner paramKey="deleted_job" messageTemplate="Auftrag „{name}“ wurde erfolgreich gelöscht." />
    </Suspense>
  );
}

export default async function ProjectDetailPage({ params }: ProjectDetailPageProps) {
  const { projectNumber } = await params;

  return (
    <>
      <OfficeProjectDownload />
      <ProjectDetailData projectNumber={projectNumber} />
      <DeletedJobBanner />
    </>
  );
}
