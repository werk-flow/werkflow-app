'use client';

import { Plus } from 'lucide-react';

import { MetadataSection } from '@/components/shared/metadata-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import type { ProjectOfficeFacts } from '@/lib/projects/project-office-facts';
import { HeldUntilHydrated } from '../job-detail/held-until-hydrated';
import { JobChargingBasisSection, JobOrdersSection } from '../job-detail/job-order-sections';
import { WorkLifecycleCard } from '../lifecycle/work-lifecycle-card';
import { OFFICE_WORK } from '../lifecycle/work-lifecycle-office';
import { OriginRequestLine, type OriginRequestLink } from '../shared/origin-request-line';
import { WorkRequestEntriesSection } from '../shared/work-request-entries-section';
import { lazyProjectDialogs } from './lazy-project-dialogs';
import { OfficeProjectJobs } from './office-project-jobs';
import {
  ProjectEvidence,
  ProjectTime,
  useProjectDetailState,
  type ProjectDetailState,
  type ProjectPageProps,
} from './project-detail-content';
import { buildProjectDetailMetadataFields } from './project-detail-metadata-fields';
import { projectHandover } from './project-detail-overview';
import { ProjectRecord } from './project-record';
import { ProjectRecordLoading } from './project-record-loading';
import {
  useProjectDetailDialogState,
  type ProjectDetailDialogState,
} from './use-project-detail-dialog-state';

// Parts the page hands over finished. They travel in this download (`office-project-loader.tsx`).
export { JobChargingBasisSection, JobOrdersSection, ProjectRecordLoading };

type OfficeProjectContentProps = ProjectPageProps & {
  /** The page's own refresh failed: everything here is its last read, inert below its notice. */
  pageStale: boolean;
  officeFacts: ProjectOfficeFacts | null;
  /** Set when this project was created by converting an Anfrage (P1-02). */
  originRequest: OriginRequestLink;
};

export type OfficeProjectProps = {
  content: OfficeProjectContentProps;
  state: ProjectDetailState;
  dialogState: ProjectDetailDialogState;
};

/** The office's project page: the lifecycle card owns the next step, the record places it. */
export function OfficeProjectContent(content: OfficeProjectContentProps) {
  const state = useProjectDetailState(content, true);
  const dialogState = useProjectDetailDialogState();
  const { liveProject, liveJobs } = state;
  // A stale page makes its Arbeitsstand stale too: the next step must not advise from it.
  const lifecycle = useGroupRead(content.pageStale ? null : content.lifecycleSnapshot, liveProject.id);
  const handoverRead = useGroupRead(content.handoverWorkspace, liveProject.id);
  const handover = projectHandover(handoverRead.shown, liveProject);
  const handoverFailed = content.handoverWorkspace === null;

  // Creating a job needs the current team. An open form keeps the last one and its draft.
  const membersFailed = state.reads.membersFailure !== null;
  const createJob = () => dialogState.setShowCreateJob(true);
  const firstJob = {
    id: 'first-job',
    label: 'Auftrag hinzufügen',
    icon: Plus,
    onClick: createJob,
    preload: lazyProjectDialogs.preload,
    pending: lazyProjectDialogs.useWaiting(dialogState.showCreateJob),
  };
  const props = { content, state, dialogState };
  return (
    <HeldUntilHydrated>
      <WorkLifecycleCard
        initialSnapshot={lifecycle.shown}
        route={{ ...lifecycle.stale, noticeAbove: content.pageStale }}
        targetLabel={liveProject.name}
        isManager
        office={{
          work: OFFICE_WORK,
          projectSteps: {
            // An outdated Übergabe may have moved on too: it stays below, but is no next step.
            handover: (!handoverFailed && !content.pageStale && handover?.step) || null,
            firstJob: liveJobs.length === 0 && !membersFailed ? firstJob : null,
            record: (work) => (
              <ProjectRecord
                {...props}
                work={work}
                jobs={
                  <OfficeProjectJobs
                    jobs={liveJobs}
                    project={liveProject}
                    names={content.officeFacts?.names ?? null}
                    onAssignJobs={() => dialogState.setShowAssignJobsDialog(true)}
                    onCreateJob={membersFailed || work.promotedAction === 'first-job' ? undefined : createJob}
                    membersFailed={membersFailed}
                  />
                }
                details={<ProjectFields {...props} />}
              >
                <ProjectOrigin originRequest={content.originRequest} projectId={liveProject.id} />
                {handoverFailed && !handover && (
                  <RegionLoadError title="Die Übergabe konnte nicht geladen werden" />
                )}
                {handover && (
                  <StaleRegion {...handoverRead.stale}>
                    {handover.summary(work.promotedAction === 'handover' ? 'promoted' : 'secondary')}
                  </StaleRegion>
                )}
                <WorkRequestEntriesSection kind="project" id={liveProject.id} />
                {content.scopeSection}
                <ProjectEvidence state={state} currentUserId={content.currentUserId} office />
                <ProjectTime state={state} office />
              </ProjectRecord>
            ),
          },
        }}
      />
      <ProjectDialogs {...props} />
    </HeldUntilHydrated>
  );
}

/** The request the project came from. After a failed refresh the last one stays, marked as outdated. */
function ProjectOrigin({
  originRequest,
  projectId,
}: Pick<OfficeProjectContentProps, 'originRequest'> & { projectId: string }) {
  const { shown, stale } = useGroupRead<Exclude<OriginRequestLink, 'failed' | null> | 'none'>(
    originRequest === 'failed' ? null : (originRequest ?? 'none'),
    projectId,
  );
  if (!shown || (stale.stale && shown === 'none')) return <OriginRequestLine originRequest="failed" />;
  if (shown === 'none') return null;
  return (
    <StaleRegion {...stale}>
      <OriginRequestLine originRequest={shown} />
    </StaleRegion>
  );
}

function ProjectFields({ content, state }: OfficeProjectProps) {
  const fields = buildProjectDetailMetadataFields({
    ...state,
    project: content.project,
    isAdminOrManager: true,
  });
  return <MetadataSection fields={fields} variant="compact" isEditable />;
}

function ProjectDialogs({ content, state, dialogState }: OfficeProjectProps) {
  const { liveProject, setLiveProject, liveJobs, setLiveJobs, liveClient, counts, reads } = state;
  return (
    <lazyProjectDialogs.Dialog
      open={dialogState.anyOpen}
      onOpenChange={(open) => {
        if (!open) dialogState.closeAll();
      }}
      {...{ liveProject, setLiveProject, liveJobs, setLiveJobs, liveClient, dialogState }}
      project={content.project}
      members={reads.members}
      completedCount={counts.completedJobCount}
      inProgressCount={counts.inProgressJobCount}
      parkedCount={counts.parkedJobCount}
    />
  );
}
