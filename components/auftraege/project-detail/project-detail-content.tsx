'use client';

import { RecordPage } from '@/components/shared/record-page';
import { MetadataSection } from '@/components/shared/metadata-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { LedProjectOverview } from '@/lib/projects/work-lead-types';
import { JOB_BACK } from '../job-detail/job-record-labels';
import { WorkLifecycleCard, WorkLifecycleLoadError } from '../lifecycle/work-lifecycle-card';
import { LedJobsSection } from './led-project-overview';
import { ProjectDetailChildJobsCard } from './project-detail-child-jobs-card';
import { ProjectDetailClient } from './project-detail-client';
import { projectBadges } from './project-detail-badges';
import { buildProjectDetailMetadataFields } from './project-detail-metadata-fields';
import { projectHandover } from './project-detail-overview';
import { ProjectDetailProgressCard } from './project-detail-progress-card';
import { ProjectEvidence, ProjectFiles, ProjectTime } from './project-regions';
import { useProjectDetailState, type ProjectPageProps } from './use-project-detail-state';

type ProjectDetailContentProps = {
  content: ProjectPageProps;
  /** The jobs the viewer leads as the project's „Projektleitung“; null when they lead none. */
  ledOverview: LedProjectOverview | 'failed' | null;
};

/** The project's page for an assigned employee. The office's is a download of its own (`office-project-content.tsx`). */
export function ProjectDetailContent({ content, ledOverview }: ProjectDetailContentProps) {
  const { project, currentUserId, lifecycleSnapshot, handoverWorkspace } = content;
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
  const lifecycle = lifecycleSnapshot ? (
    <WorkLifecycleCard
      initialSnapshot={lifecycleSnapshot}
      targetLabel={liveProject.name}
      isManager={false}
      // An assigned employee reads the project's work state; every project transition is a manager's.
      readOnly
    />
  ) : (
    <WorkLifecycleLoadError />
  );
  return (
    <RecordPage
      variant="standard"
      back={JOB_BACK}
      number={liveProject.projectNumber ?? 'Projekt'}
      state={{
        kind: 'ready',
        title: liveProject.name,
        badges: projectBadges({ liveProject, liveDerivedStatus }),
        main: [
          { id: 'lifecycle', region: lifecycle },
          ...(handoverWorkspace === null
            ? [
                {
                  id: 'handover',
                  region: <RegionLoadError title="Die Übergabe konnte nicht geladen werden" />,
                },
              ]
            : handover
              ? [{ id: 'handover', region: handover.summary() }]
              : []),
          {
            id: 'progress',
            region: <ProjectDetailProgressCard liveDerivedStatus={liveDerivedStatus} jobCounts={null} />,
          },
          { id: 'jobs', region: <ProjectDetailChildJobsCard jobs={liveJobs} project={liveProject} /> },
        ],
        facts: [
          {
            id: 'details',
            title: 'Details',
            state: {
              kind: 'ready',
              content: <MetadataSection fields={metadataFields} variant="compact" isEditable={false} />,
            },
          },
          {
            id: 'client',
            title: 'Kunde',
            state: { kind: 'ready', content: <ProjectDetailClient client={liveClient} /> },
          },
        ],
        continuation: [
          { id: 'scope', region: <>{content.scopeSection}</> },
          ...(ledOverview
            ? [{ id: 'led', region: <LedJobsSection overview={ledOverview} currentUserId={currentUserId} /> }]
            : []),
          {
            id: 'evidence',
            region: <ProjectEvidence state={state} currentUserId={currentUserId} office={false} />,
          },
          { id: 'files', region: <ProjectFiles state={state} office={false} /> },
          { id: 'time', region: <ProjectTime state={state} /> },
        ],
      }}
    />
  );
}
