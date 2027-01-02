'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';

import { useRealtimeEvent } from '@/components/realtime/realtime-provider';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import {
  countProjectJobs,
  deriveProjectStatus,
  type Client,
  type DerivedProjectStatus,
  type Job,
  type JobInstructionItemWithDetails,
  type Project,
} from '@/lib/jobs/types';
import { isEventForRow } from '@/lib/realtime/events';
import { workArtifactTimeOptions } from '@/lib/work-artifacts/time-options';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import type { WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import { useProjectDetailTime } from './use-project-detail-time';
import type { PageRead } from '../job-detail/use-job-reads';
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
export function useProjectDetailState(content: ProjectPageProps & PageRead, office: boolean) {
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
