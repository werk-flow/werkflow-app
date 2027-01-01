'use client';

import { useState, useMemo, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';

import { DetailColumns } from '@/components/shared/detail-columns';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { MetadataSection } from '@/components/shared/metadata-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { useRealtimeEvent } from '@/components/realtime/realtime-provider';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { OrganizationDocument, ProjectJobDocumentGroup } from '@/lib/documents/types';
import {
  deriveProjectStatus,
  countProjectJobs,
  type Project,
  type Client,
  type Job,
  type JobInstructionItemWithDetails,
  type DerivedProjectStatus,
} from '@/lib/jobs/types';
import type { LedProjectOverview } from '@/lib/projects/work-lead-types';
import { isEventForRow } from '@/lib/realtime/events';
import { workArtifactTimeOptions } from '@/lib/work-artifacts/time-options';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import type { WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import { WorkArtifactsSection } from '../artifacts/work-artifacts-section';
import { PROJECT_DOCUMENTS } from '../job-detail/job-record-labels';
import { WorkLifecycleCard, WorkLifecycleLoadError } from '../lifecycle/work-lifecycle-card';
import { LedJobsSection } from './led-project-overview';
import { ProjectDetailChildJobsCard } from './project-detail-child-jobs-card';
import { ProjectDetailClientCard } from './project-detail-client-card';
import { ProjectDetailHeader } from './project-detail-header';
import { buildProjectDetailMetadataFields } from './project-detail-metadata-fields';
import { projectHandover } from './project-detail-overview';
import { ProjectDetailProgressCard } from './project-detail-progress-card';
import { ProjectDetailTimeSummaryCard } from './project-detail-time-summary-card';
import { useProjectDetailTime } from './use-project-detail-time';
import { useProjectReads, type ProjectServerReads } from './use-project-reads';

/** What the project's page reads for every role. */
export type ProjectPageProps = ProjectServerReads & {
  project: Project;
  client: Client | null;
  jobs: Job[];
  derivedStatus: DerivedProjectStatus;
  currentUserId: string;
  lifecycleSnapshot: WorkLifecycleSnapshot | null;
  handoverWorkspace: WorkHandoverWorkspace | 'not_reviewer' | null;
  /**
   * The server-rendered „Auftragsumfang“: with prices for Admin and Büro,
   * without for the project's „Projektleitung“; null for everyone else.
   */
  scopeSection: ReactNode;
};

type ProjectDetailContentProps = ProjectPageProps & {
  /** The jobs the viewer leads as the project's „Projektleitung“; null when they lead none. */
  ledOverview: LedProjectOverview | 'failed' | null;
};

type ProjectDetailRealtimeOptions = {
  router: ReturnType<typeof useRouter>;
  liveProject: Project;
  office: boolean;
};

function useProjectDetailRealtime({ router, liveProject, office }: ProjectDetailRealtimeOptions) {
  const { id: liveProjectId, clientId } = liveProject;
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
      'clients',
      'client_sites',
      'client_contacts',
      'profile_signals',
      'job_material_lines',
      'inventory_stock_levels',
      'inventory_movements',
      'inventory_items',
      'inventory_locations',
    ],
    enabled: office,
    // Another project's customer cannot show here.
    eventFilter: (event) => event.table !== 'clients' || (!!clientId && isEventForRow(event, clientId)),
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
export function useProjectDetailState(content: ProjectPageProps, office: boolean) {
  const { project, jobs, client, derivedStatus } = content;
  const router = useRouter();
  const reads = useProjectReads(content, project.id);
  const [liveProject, setLiveProject] = useState(project);
  const [liveJobs, setLiveJobs] = useState(jobs);
  // Adopted during render, never in an effect (realtime-and-caching checklist).
  const [adoptedProps, setAdoptedProps] = useState({ project, jobs });
  if (project !== adoptedProps.project || jobs !== adoptedProps.jobs) {
    setAdoptedProps({ project, jobs });
    if (project !== adoptedProps.project) setLiveProject(project);
    if (jobs !== adoptedProps.jobs) setLiveJobs(jobs);
  }

  // The server's customer row; a changed link shows once the save renders the route.
  const liveClient = client && client.id === liveProject.clientId ? client : null;

  const { timeView, projectTimeEntries, projectTimeSummary, isLoadingTime, timeLoadError } =
    useProjectDetailTime(liveProject.id, liveJobs);

  useProjectDetailRealtime({ router, liveProject, office });

  const artifactOptions = useProjectArtifactOptions(reads.instructions.shown, projectTimeEntries);

  const counts = useMemo(() => countProjectJobs(liveJobs), [liveJobs]);
  // An employee holds only their own jobs. Keep the server's project-wide status.
  const liveDerivedStatus = office ? deriveProjectStatus(liveProject, counts) : derivedStatus;

  return {
    reads,
    liveProject,
    setLiveProject,
    liveJobs,
    setLiveJobs,
    liveClient,
    timeView,
    projectTimeSummary,
    isLoadingTime,
    timeLoadError,
    ...artifactOptions,
    counts,
    liveDerivedStatus,
  };
}

export type ProjectDetailState = ReturnType<typeof useProjectDetailState>;

/** The project's page for an assigned employee. The office's is a download of its own (`office-project-content.tsx`). */
export function ProjectDetailContent(content: ProjectDetailContentProps) {
  const { project, currentUserId, lifecycleSnapshot, handoverWorkspace, ledOverview } = content;
  const state = useProjectDetailState(content, false);
  const { liveProject, setLiveProject, liveJobs, liveClient, liveDerivedStatus } = state;
  const metadataFields = buildProjectDetailMetadataFields({
    project,
    liveProject,
    liveDerivedStatus,
    isAdminOrManager: false,
    setLiveProject,
  });
  const handover = projectHandover(handoverWorkspace, liveProject);
  return (
    <PageShell>
      <ProjectDetailHeader liveProject={liveProject} liveDerivedStatus={liveDerivedStatus} />
      <PageBody>
        <div className="mb-6">
          {lifecycleSnapshot ? (
            <WorkLifecycleCard
              initialSnapshot={lifecycleSnapshot}
              targetLabel={liveProject.name}
              isManager={false}
              // An assigned employee reads the project's work state; every project transition is a manager's.
              readOnly
            />
          ) : (
            <WorkLifecycleLoadError />
          )}
          {handoverWorkspace === null && (
            <RegionLoadError title="Die Übergabe konnte nicht geladen werden" className="mt-4" />
          )}
          {handover && <div className="mt-4">{handover.summary()}</div>}
        </div>
        <DetailColumns layout="facts-and-work">
          <div className="min-w-0 space-y-6">
            <MetadataSection title="Details" fields={metadataFields} isEditable={false} />
            <ProjectDetailClientCard liveClient={liveClient} />
          </div>
          <div className="min-w-0 space-y-6">
            <ProjectDetailProgressCard liveDerivedStatus={liveDerivedStatus} jobCounts={null} />
            <ProjectDetailChildJobsCard jobs={liveJobs} project={liveProject} />
            {content.scopeSection}
            {ledOverview && <LedJobsSection overview={ledOverview} currentUserId={currentUserId} />}
            <ProjectEvidence state={state} currentUserId={currentUserId} office={false} />
            <ProjectFiles state={state} office={false} />
            <ProjectTime state={state} office={false} />
          </div>
        </DetailColumns>
      </PageBody>
    </PageShell>
  );
}

const NO_DOCUMENTS: OrganizationDocument[] = [];
const NO_DOCUMENT_GROUPS: ProjectJobDocumentGroup[] = [];
type ProjectRegionProps = { state: ProjectDetailState; office: boolean };

export function ProjectEvidence({
  state,
  office,
  currentUserId,
}: ProjectRegionProps & { currentUserId: string }) {
  const { artifacts, documents, documentsFailure } = state.reads;
  if (!artifacts.shown) return <RegionLoadError title="Arbeitsnachweise konnten nicht geladen werden" />;
  return (
    <StaleRegion {...artifacts.stale}>
      <WorkArtifactsSection
        bare={office}
        targetType="project"
        targetId={state.liveProject.id}
        initialArtifacts={artifacts.shown}
        isManager={office}
        currentUserId={currentUserId}
        documents={documents.shown ?? NO_DOCUMENTS}
        documentsFailure={documentsFailure}
        evidenceRequirements={state.artifactEvidenceRequirements}
        instructionOptions={state.artifactInstructionOptions}
        timeEntryOptions={state.artifactTimeEntryOptions}
      />
    </StaleRegion>
  );
}

export function ProjectFiles({
  state,
  office,
  pageStale = false,
}: ProjectRegionProps & {
  /** The whole page shows its last read, so its files are outdated too. */
  pageStale?: boolean;
}) {
  const { liveProject } = state;
  const { documents, documentGroups } = state.reads;
  if (!documents.shown) return <RegionLoadError title="Dokumente konnten nicht geladen werden" />;
  return (
    <StaleRegion {...documents.stale}>
      <ContextualDocumentsSection
        showCount={office}
        groupPhotos={office}
        bare={office}
        {...PROJECT_DOCUMENTS}
        {...(!office && { description: 'Projektdateien und verknüpfte Auftragsdokumente an einem Ort.' })}
        documents={documents.shown}
        jobDocumentGroups={documentGroups.shown ?? NO_DOCUMENT_GROUPS}
        documentTarget={{ kind: 'project', projectId: liveProject.id }}
        contextLabel={liveProject.name}
        canUpload={office}
        canManage={office}
        // An open dialog stands outside the inert region, so it holds its own write back.
        retryStale={
          pageStale || documents.stale.stale
            ? async () => {
                await documents.stale.onRetry();
              }
            : undefined
        }
      />
    </StaleRegion>
  );
}

export function ProjectTime({ state, office }: ProjectRegionProps) {
  const { timeView, isLoadingTime, timeLoadError, projectTimeSummary } = state;
  return (
    <ProjectDetailTimeSummaryCard
      bare={office}
      isLoadingTime={isLoadingTime}
      timeLoadError={timeLoadError}
      timeStale={timeView.isStale}
      onRetry={timeView.replace}
      projectTimeSummary={projectTimeSummary}
    />
  );
}
