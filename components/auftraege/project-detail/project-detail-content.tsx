'use client';

import type { ProjectOfficeFacts } from '@/lib/projects/project-office-facts';
import { WorkLeadSection } from './work-lead-section';
import { BareWorkBillingPartiesSection } from '../shared/work-billing-parties-bare-loader';
import { Plus } from 'lucide-react';
import { ProjectRecord } from './project-record';
import { OFFICE_WORK, type ProjectSteps } from '../lifecycle/work-lifecycle-office';
import { WorkLifecycleCard } from '../lifecycle/work-lifecycle-card';
import type { OriginRequestLink } from '../shared/origin-request-line';
import { useState, useMemo, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';

import { DetailColumns } from '@/components/shared/detail-columns';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { MetadataSection } from '@/components/shared/metadata-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { TextLink } from '@/components/ui/text-link';
import { ContextualDocumentsFrame } from '@/components/dokumente/contextual-documents-layout';
import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { WorkArtifactsSection } from '../artifacts/work-artifacts-section';
import type { WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import type { WorkArtifactSummary } from '@/lib/work-artifacts/types';

import { useRealtimeEvent } from '@/components/realtime/realtime-provider';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import {
  deriveProjectStatus,
  countProjectJobs,
  type Project,
  type Client,
  type Job,
  type JobInstructionItemWithDetails,
  type DerivedProjectStatus,
} from '@/lib/jobs/types';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import type { OrganizationDocument, ProjectJobDocumentGroup } from '@/lib/documents/types';
import type { InventoryLocation, InventoryPickerOption, ProjectMaterialSummary } from '@/lib/inventory/types';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import type { LedProjectOverview, WorkLeadPanel } from '@/lib/projects/work-lead-types';
import { ProjectDetailChildJobsCard } from './project-detail-child-jobs-card';
import { ProjectDetailClientCard } from './project-detail-client-card';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { ProjectDetailDialogs } from './project-detail-dialogs';
import { ProjectDetailHeader } from './project-detail-header';
import { buildProjectDetailMetadataFields } from './project-detail-metadata-fields';
import { projectOverview } from './project-detail-overview';
import { ProjectDetailProgressCard } from './project-detail-progress-card';
import { ProjectDetailTimeSummaryCard } from './project-detail-time-summary-card';
import { LedJobsSection } from './led-project-overview';
import { useProjectDetailDialogState } from './use-project-detail-dialog-state';
import { useProjectDetailTime } from './use-project-detail-time';
import { workArtifactTimeOptions } from '@/lib/work-artifacts/time-options';

const dialogs = lazyDialog<
  React.ComponentProps<typeof ProjectDetailDialogs> & { open: boolean; onOpenChange: (open: boolean) => void }
>(() => import('./project-detail-dialogs').then((module) => module.ProjectDetailDialogs));

interface ProjectDetailContentProps {
  project: Project;
  officeFacts?: ProjectOfficeFacts | null;
  client: Client | null;
  jobs: Job[];
  derivedStatus: DerivedProjectStatus;
  /** Null: the member read failed; creating a job needs it, so the jobs card shows the failure. */
  members: OrgMemberOption[] | null;
  isAdminOrManager: boolean;
  currentUserId: string;
  // Null: the server read failed, and the region shows the failure.
  instructionItems: JobInstructionItemWithDetails[] | null;
  initialArtifacts: WorkArtifactSummary[] | null;
  projectDocuments: OrganizationDocument[] | null;
  jobDocumentGroups: ProjectJobDocumentGroup[];
  materialSummary: ProjectMaterialSummary | null;
  inventoryItems: InventoryPickerOption[] | null;
  inventoryLocations: InventoryLocation[] | null;
  lifecycleSnapshot: WorkLifecycleSnapshot | null;
  handoverWorkspace: WorkHandoverWorkspace | 'not_reviewer' | null;
  // Set when this project was created by converting an Anfrage (P1-02).
  originRequest?: OriginRequestLink;
  /** Admin and Büro: the project's „Projektleitung“; null for everyone else. */
  workLeadPanel: WorkLeadPanel | 'failed' | null;
  /** The jobs the viewer leads as the project's „Projektleitung“; null when they lead none. */
  ledOverview: LedProjectOverview | 'failed' | null;
  /**
   * The server-rendered „Auftragsumfang“: with prices for Admin and Büro,
   * without for the project's „Projektleitung“; null for everyone else.
   */
  scopeSection: ReactNode;
}

type ProjectDetailStateOptions = Pick<
  ProjectDetailContentProps,
  'project' | 'client' | 'jobs' | 'derivedStatus' | 'isAdminOrManager' | 'instructionItems'
>;

type ProjectDetailRealtimeOptions = {
  router: ReturnType<typeof useRouter>;
  liveProjectId: string;
  isAdminOrManager: boolean;
};

function useProjectDetailRealtime({ router, liveProjectId, isAdminOrManager }: ProjectDetailRealtimeOptions) {
  // Server props are the authority for project and job facts: Realtime
  // changes trigger a debounced route refresh, and useProjectDetailState
  // adopts the fresh props during render.
  useRealtimeRouterRefresh({
    tables: [
      'billing_review_signals',
      'work_artifacts',
      'projects',
      'jobs',
      'job_assignments',
      'job_instruction_items',
      'job_instruction_item_evidence_fulfillments',
      'work_handover_packages',
      // A holding named or ended on this project shows or hides „Deine Projektleitung“.
      'work_leads',
    ],
  });

  useRealtimeRouterRefresh({
    tables: [
      'client_sites',
      'client_contacts',
      'profile_signals',
      'job_material_lines',
      'inventory_stock_levels',
      'inventory_movements',
      'inventory_items',
      'inventory_locations',
    ],
    enabled: isAdminOrManager,
  });

  // Deliberate narrow event consumer: leaving the page of a project another
  // session just deleted needs the event itself (DELETE payloads carry the
  // id), not a refetch.
  useRealtimeEvent('projects', (event) => {
    const oldId = event.old?.id;
    if (event.eventType === 'DELETE' && oldId === liveProjectId) {
      router.push('/auftraege');
    }
  });
}

function useProjectArtifactOptions(
  instructionItems: JobInstructionItemWithDetails[] | null,
  projectTimeEntries: ReturnType<typeof useProjectDetailTime>['projectTimeEntries'],
) {
  const artifactEvidenceRequirements = useMemo(
    () => (instructionItems ?? []).flatMap((item) => item.evidenceRequirements),
    [instructionItems],
  );
  const artifactInstructionOptions = useMemo(
    () => (instructionItems ?? []).map((item) => ({ id: item.id, label: item.content })),
    [instructionItems],
  );
  const artifactTimeEntryOptions = useMemo(
    () => projectTimeEntries.flatMap((group) => workArtifactTimeOptions(group.entries, group)),
    [projectTimeEntries],
  );
  return { artifactEvidenceRequirements, artifactInstructionOptions, artifactTimeEntryOptions };
}

// Live state and Realtime wiring of the page. It stays in this file:
// eslint.config.mjs allows the raw useRealtimeEvent import only here.
function useProjectDetailState({
  project,
  jobs,
  client,
  derivedStatus,
  isAdminOrManager,
  instructionItems,
}: ProjectDetailStateOptions) {
  const router = useRouter();
  const [liveProject, setLiveProject] = useState(project);
  const [liveJobs, setLiveJobs] = useState(jobs);
  // Adopted during render, never in an effect (realtime-and-caching checklist).
  const [adoptedProps, setAdoptedProps] = useState({ project, jobs });
  if (project !== adoptedProps.project || jobs !== adoptedProps.jobs) {
    setAdoptedProps({ project, jobs });
    if (project !== adoptedProps.project) setLiveProject(project);
    if (jobs !== adoptedProps.jobs) setLiveJobs(jobs);
  }

  const dialogState = useProjectDetailDialogState();

  // The server's customer row; a changed link shows once the save renders the route.
  const liveClient = client && client.id === liveProject.clientId ? client : null;

  const { timeView, projectTimeEntries, projectTimeSummary, isLoadingTime, timeLoadError } =
    useProjectDetailTime(liveProject.id, liveJobs);

  useProjectDetailRealtime({ router, liveProjectId: liveProject.id, isAdminOrManager });

  const { artifactEvidenceRequirements, artifactInstructionOptions, artifactTimeEntryOptions } =
    useProjectArtifactOptions(instructionItems, projectTimeEntries);

  const counts = useMemo(() => countProjectJobs(liveJobs), [liveJobs]);
  // An employee holds only their own jobs. Keep the server's project-wide status.
  const liveDerivedStatus = isAdminOrManager ? deriveProjectStatus(liveProject, counts) : derivedStatus;

  return {
    liveProject,
    setLiveProject,
    liveJobs,
    setLiveJobs,
    dialogState,
    liveClient,
    timeView,
    projectTimeSummary,
    isLoadingTime,
    timeLoadError,
    artifactEvidenceRequirements,
    artifactInstructionOptions,
    artifactTimeEntryOptions,
    completedCount: counts.completedJobCount,
    inProgressCount: counts.inProgressJobCount,
    parkedCount: counts.parkedJobCount,
    progressJobCounts: isAdminOrManager && counts.jobCount > 0 ? counts : null,
    liveDerivedStatus,
  };
}

type ProjectDetailState = ReturnType<typeof useProjectDetailState>;

export type ProjectDetailSectionProps = {
  content: ProjectDetailContentProps;
  state: ProjectDetailState;
};

/** The office's Auftraggeber and Rechnungsempfänger of the project; its customer card links the customer already. */
function projectBillingSection(projectId: string, clientId: string | null) {
  return <BareWorkBillingPartiesSection bare kind="project" id={projectId} workClientId={clientId} />;
}

/** The project's „Projektleitung“ for Admin and Büro; nothing for everyone else. */
function projectWorkLeadSection({ workLeadPanel, members }: ProjectDetailContentProps, projectId: string) {
  if (!workLeadPanel) return null;
  return (
    <WorkLeadSection
      targetType="project"
      targetId={projectId}
      panel={workLeadPanel === 'failed' ? null : workLeadPanel}
      members={members}
    />
  );
}

export function ProjectDetailContent(content: ProjectDetailContentProps) {
  const { project, members, isAdminOrManager, lifecycleSnapshot } = content;
  const state = useProjectDetailState(content);
  const { liveProject, setLiveProject, liveJobs, dialogState, liveClient, liveDerivedStatus } = state;

  const metadataFields = buildProjectDetailMetadataFields({
    project,
    liveProject,
    liveDerivedStatus,
    isAdminOrManager,
    setLiveProject,
  });

  const shared = { content, state };
  const overview = projectOverview(shared);
  const createJob = () => dialogState.setShowCreateJob(true);
  const jobs = (promoted = false) => (
    <ProjectDetailChildJobsCard
      jobs={liveJobs}
      project={liveProject}
      isAdminOrManager={isAdminOrManager}
      onAssignJobs={() => dialogState.setShowAssignJobsDialog(true)}
      onCreateJob={isAdminOrManager && members && !promoted ? createJob : undefined}
      names={isAdminOrManager ? (content.officeFacts?.names ?? null) : undefined}
      membersFailed={members === null}
    />
  );
  const files = <ProjectFiles {...shared} />;
  if (!isAdminOrManager)
    return (
      <PageShell>
        <ProjectDetailHeader liveProject={liveProject} liveDerivedStatus={liveDerivedStatus} />
        <PageBody>
          {overview.render()}
          <DetailColumns layout="facts-and-work">
            <div className="min-w-0 space-y-6">
              <MetadataSection title="Details" fields={metadataFields} isEditable={false} />
              <ProjectDetailClientCard liveClient={liveClient} onAssignClient={undefined} />
            </div>
            <div className="min-w-0 space-y-6">
              <ProjectDetailProgressCard liveDerivedStatus={liveDerivedStatus} jobCounts={null} />
              {jobs()}
              <ProjectDetailWorkColumn {...shared} files={files} />
            </div>
          </DetailColumns>
        </PageBody>
      </PageShell>
    );
  const projectSteps: ProjectSteps = {
    handover: overview.handover,
    firstJob:
      !liveJobs.length && members
        ? { id: 'first-job', label: 'Auftrag hinzufügen', icon: Plus, onClick: createJob }
        : null,
    record: (work) => (
      <ProjectRecord
        {...shared}
        work={work}
        jobs={jobs(work.promotedAction === 'first-job')}
        files={files}
        lead={projectWorkLeadSection(content, liveProject.id)}
        parties={projectBillingSection(liveProject.id, liveClient?.id ?? null)}
        details={<MetadataSection fields={metadataFields} variant="compact" isEditable />}
      >
        {overview.render(work.promotedAction === 'handover')}
        <ProjectDetailWorkColumn {...shared} />
      </ProjectRecord>
    ),
  };
  return (
    <>
      <WorkLifecycleCard
        initialSnapshot={lifecycleSnapshot}
        targetLabel={liveProject.name}
        isManager
        office={{ work: OFFICE_WORK, projectSteps }}
      />
      {projectDialogs(shared)}
    </>
  );
}

function ProjectDetailWorkColumn({
  content,
  state,
  files,
}: ProjectDetailSectionProps & { files?: ReactNode }) {
  const { isAdminOrManager, initialArtifacts, projectDocuments } = content;
  const { liveProject, timeView } = state;
  return (
    <>
      {content.scopeSection}

      {content.ledOverview && (
        <LedJobsSection overview={content.ledOverview} currentUserId={content.currentUserId} />
      )}

      {initialArtifacts ? (
        <WorkArtifactsSection
          bare={isAdminOrManager}
          targetType="project"
          targetId={liveProject.id}
          initialArtifacts={initialArtifacts}
          isManager={isAdminOrManager}
          currentUserId={content.currentUserId}
          documents={projectDocuments}
          evidenceRequirements={state.artifactEvidenceRequirements}
          instructionOptions={state.artifactInstructionOptions}
          timeEntryOptions={state.artifactTimeEntryOptions}
        />
      ) : (
        <RegionLoadError title="Arbeitsnachweise konnten nicht geladen werden" />
      )}

      {files}
      <ProjectDetailTimeSummaryCard
        bare={isAdminOrManager}
        isLoadingTime={state.isLoadingTime}
        timeLoadError={state.timeLoadError}
        timeStale={timeView.isStale}
        onRetry={timeView.replace}
        projectTimeSummary={state.projectTimeSummary}
      />
    </>
  );
}
function ProjectFiles({ content, state }: ProjectDetailSectionProps) {
  const { projectDocuments, jobDocumentGroups, isAdminOrManager } = content;
  const { liveProject } = state;
  if (isAdminOrManager && projectDocuments === null && content.initialArtifacts !== null) {
    return (
      <ContextualDocumentsFrame bare title="Dokumente">
        <p className="text-action text-muted-foreground">
          Die Dateien sind gerade nicht verfügbar. Unter „
          <TextLink href="#projektdokumente-laden">Arbeitsnachweise</TextLink>“ kannst du sie erneut laden.
        </p>
      </ContextualDocumentsFrame>
    );
  }
  return projectDocuments ? (
    <ContextualDocumentsSection
      showCount={isAdminOrManager}
      bare={isAdminOrManager}
      title="Dokumente"
      {...(!isAdminOrManager && {
        description: 'Projektdateien und verknüpfte Auftragsdokumente an einem Ort.',
      })}
      documents={projectDocuments}
      jobDocumentGroups={jobDocumentGroups}
      documentTarget={{ kind: 'project', projectId: liveProject.id }}
      contextLabel={liveProject.name}
      emphasizeUpload={false}
      canUpload={isAdminOrManager}
      canManage={isAdminOrManager}
    />
  ) : (
    <RegionLoadError title="Dokumente konnten nicht geladen werden" />
  );
}

function projectDialogs({ content, state }: ProjectDetailSectionProps) {
  const { project, members } = content;
  const { liveProject, liveClient, liveJobs, dialogState, setLiveProject } = state;
  const open =
    dialogState.showAssignJobsDialog ||
    dialogState.showClientDialog ||
    dialogState.showCreateJob ||
    dialogState.showDeleteDialog ||
    dialogState.showEditDialog;
  return (
    <dialogs.Dialog
      open={open}
      onOpenChange={(open) => {
        if (!open) closeProjectDialogs(dialogState);
      }}
      {...{ project, liveProject, liveClient, liveJobs, members, dialogState, setLiveProject }}
      completedCount={state.completedCount}
      inProgressCount={state.inProgressCount}
      parkedCount={state.parkedCount}
      setLiveJobs={state.setLiveJobs}
    />
  );
}
function closeProjectDialogs(state: ProjectDetailState['dialogState']) {
  state.setShowAssignJobsDialog(false);
  state.setShowClientDialog(false);
  state.setShowCreateJob(false);
  state.setShowDeleteDialog(false);
  state.setShowEditDialog(false);
}
