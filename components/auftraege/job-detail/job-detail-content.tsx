'use client';

import type { OriginRequestLink } from '../shared/origin-request-line';
import { memo, useState, useCallback, useMemo, type ReactNode } from 'react';
import { useActiveJobs } from '@/hooks/use-active-jobs';
import { useBusinessDayRefresh } from '@/hooks/use-business-day-refresh';

import { DetailColumns } from '@/components/shared/detail-columns';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { StaleRegion } from '@/components/shared/stale-region';
import { UsableContent } from '@/components/shared/usable-content';
import type { WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import type { WorkRequestEntry } from '@/lib/requests/types';
import type { WorkBillingParties } from '@/lib/billing-parties/types';

import { readInBackground } from '@/lib/data/background-read-client';
import { isJobTimeEventRelevant, JOB_TIME_LIVE_TABLES } from '@/lib/time-tracking/job-time-live-tables';
import { useLiveView } from '@/hooks/use-live-view';
import { getJobDisplayTitle, type JobWithDetails, type Project } from '@/lib/jobs/types';

import type { OrgMemberOption } from '../shared/employee-multi-select';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import { useJobMainParts, jobSideParts } from './job-detail-columns';
import { JobChargingBasisSection, JobOrdersSection } from './job-order-sections';
import { WorkLeadSection } from '../project-detail/work-lead-section';
import { JobDetailContentDialogs, useJobDetailDialogVisibility } from './job-detail-content-dialogs';
import { HeldUntilHydrated } from './held-until-hydrated';
import { ProjectLeadFact, type ProjectLead } from './job-record-facts';
import { JobRecord } from './job-record';
import { JobRecordLoading } from './job-record-loading';
import { JobDetailHeader } from './job-detail-header';
import type { JobSteps } from '../lifecycle/work-lifecycle-office';
import { JobDetailOverview } from './job-detail-overview';
import { useJobDetailAssignments } from './use-job-detail-assignments';
import { useJobDetailMetadataFields } from './use-job-detail-metadata-fields';
import { JobRouteRetry } from './job-route-retry';
import { JobDetailRefreshGate, useJobDetailRefreshHolds } from './use-job-detail-refresh-gate';
import { JobRecordedTimeContext } from './job-recorded-time';
import type { JobRecordedTime } from './use-job-detail-time-summary';
import { useJobReads, type JobReads, type JobServerReads } from './use-job-reads';
import type { IdsWaitingBasketLink } from '@/lib/ids/basket-schemas';

// Parts the page hands over finished. They travel in this download (`job-detail-content-loader.tsx`).
export {
  JobChargingBasisSection as WorkChargingBasisSection,
  JobOrdersSection as WorkOrdersSection,
  JobRecordLoading,
};

/** The shown job: the server prop, patched optimistically by saves until the next server read. */
function useJobDetailLiveJob(job: JobWithDetails) {
  const [liveJob, setLiveJob] = useState(job);
  // Adopted during render, never in an effect (realtime-and-caching checklist).
  const [adoptedJob, setAdoptedJob] = useState(job);
  if (job !== adoptedJob) {
    setAdoptedJob(job);
    setLiveJob(job);
  }

  const applyLiveJobPatch = useCallback((updatedJob: Partial<JobWithDetails>) => {
    setLiveJob((current) => ({
      ...current,
      ...updatedJob,
    }));
  }, []);

  return { liveJob, setLiveJob, applyLiveJobPatch };
}

// The background read stays in this file (lib/data/background-read-http.test.ts).
function useJobDetailTimeEntries(jobId: string) {
  const timeView = useLiveView<JobRecordedTime>({
    tables: JOB_TIME_LIVE_TABLES,
    eventFilter: (event): boolean =>
      isJobTimeEventRelevant(
        event,
        timeView.data?.participants.map((participant) => participant.userId) ?? [],
      ),
    read: async ({ signal }) => {
      const result = await readInBackground('time-entries-for-job', { jobId }, signal);
      if (!result.success) return { ok: false };
      return {
        ok: true,
        data: { entries: result.entries, participants: result.participants ?? [] },
      };
    },
    resetKey: jobId,
  });
  useBusinessDayRefresh(timeView.refresh, 'afterFirstMinute');
  const { data, isLoading, isStale, replace } = timeView;
  return useMemo(
    () => ({ recordedTime: data, isLoadingTime: isLoading, isTimeStale: isStale, retryTime: replace }),
    [data, isLoading, isStale, replace],
  );
}

/** Reads the job's recorded time for the sections that show it. */
function JobRecordedTimeProvider({ jobId, children }: { jobId: string; children: ReactNode }) {
  const read = useJobDetailTimeEntries(jobId);
  return <JobRecordedTimeContext value={read}>{children}</JobRecordedTimeContext>;
}

interface JobDetailContentProps extends JobServerReads {
  job: JobWithDetails;
  projectLead?: ProjectLead;
  parentProject?: Pick<Project, 'id' | 'name' | 'projectNumber'>;
  /** The page's own refresh failed: everything here is its last read, inert below its notice. */
  pageStale: boolean;
  isAdminOrManager: boolean;
  /** The office's alone: received IDS baskets for this job, waiting for a takeover. */
  waitingIdsBaskets?: readonly IdsWaitingBasketLink[] | undefined;
  currentUserId: string;
  lifecycleSnapshot: WorkLifecycleSnapshot | null;
  handoverWorkspace: WorkHandoverWorkspace | 'not_reviewer' | null;
  // Set when this job was created by converting an Anfrage (P1-02).
  originRequest?: OriginRequestLink;
  // The requests attached to the job; undefined when the server read failed.
  requestEntries: WorkRequestEntry[] | undefined;
  // Office-only; undefined when the server read failed, and the section reads it.
  billingParties?: WorkBillingParties | undefined;
  /** Admin and Büro: the server-rendered „Auftragsumfang“ of the offers the job was converted from. */
  ordersSection?: ReactNode;
  /** WerkFlow KI's button for this job, in a released organization (components/ki/ki-panel-entry.tsx). */
  kiPanel?: ReactNode;
}

/** Every hook of the job page, in render order: the live job, dialogs, assignments, fields and refresh. */
function useJobDetailContentView({
  job,
  parentProject,
  members,
  isAdminOrManager,
}: Pick<JobDetailContentProps, 'job' | 'isAdminOrManager'> & {
  parentProject: JobDetailContentProps['parentProject'] | undefined;
  members: OrgMemberOption[];
}) {
  const { liveJob, setLiveJob, applyLiveJobPatch } = useJobDetailLiveJob(job);
  const { activeJobIds } = useActiveJobs();
  const displayTitle = getJobDisplayTitle(liveJob);
  const isJobActive = activeJobIds.has(liveJob.id);
  const dialogs = useJobDetailDialogVisibility();
  const assignment = useJobDetailAssignments({
    liveJob,
    setLiveJob,
    dialogMembers: members,
    setShowAssignDialog: dialogs.setShowAssignDialog,
  });
  const { metadataFields, inlineEditWarningDialog } = useJobDetailMetadataFields({
    job,
    liveJob,
    displayTitle,
    isAdminOrManager,
    record: isAdminOrManager,
    applyLiveJobPatch,
  });
  const refreshHolds = useJobDetailRefreshHolds();
  const projectInfo = parentProject ?? liveJob.project;

  return {
    liveJob,
    applyLiveJobPatch,
    displayTitle,
    isJobActive,
    dialogs,
    assignment,
    metadataFields,
    inlineEditWarningDialog,
    refreshHolds,
    projectInfo,
  };
}

type JobDetailContentView = ReturnType<typeof useJobDetailContentView>;

function useJobSections(content: JobDetailContentProps, reads: JobReads, view: JobDetailContentView) {
  const data = { ...content, ...view, ...view.dialogs, reads, record: content.isAdminOrManager };
  const { billingParties, ordersSection } = content;
  const main = useJobMainParts({ ...data, ...view.assignment, billingParties, ordersSection });
  const side = jobSideParts({
    ...data,
    workLeadSection:
      content.parentProject && content.projectLead ? (
        <ProjectLeadFact projectId={content.parentProject.id} lead={content.projectLead} />
      ) : (
        reads.lead && (
          <StaleRegion {...reads.lead.stale}>
            <WorkLeadSection
              targetType="job"
              targetId={view.liveJob.id}
              panel={reads.lead.shown}
              members={reads.members}
              membersFailure={reads.membersFailure}
            />
          </StaleRegion>
        )
      ),
  });
  return { ...main, ...side };
}

export type JobSections = ReturnType<typeof useJobSections>;

function JobDetailContentColumns({ parts }: { parts: JobSections }) {
  return (
    <DetailColumns layout="halves">
      <div className="space-y-6">
        {parts.details}
        {parts.orders}
        {parts.work}
        {parts.template}
        {parts.client}
        {parts.billing}
        {parts.team}
      </div>
      <div className="space-y-6">
        {parts.project}
        {parts.dispatch}
        {parts.stock}
        {parts.qualification}
        {parts.files}
        {parts.time}
      </div>
    </DetailColumns>
  );
}

function JobPage(props: JobDetailContentProps) {
  const { job, parentProject, isAdminOrManager, pageStale } = props;
  const reads = useJobReads(props, job.id);
  const { members } = reads;
  const view = useJobDetailContentView({ job, parentProject, members, isAdminOrManager });
  const { liveJob, displayTitle, dialogs, projectInfo } = view;

  const parts = useJobSections(props, reads, view);
  const recordProps = {
    parentNumber: parentProject?.projectNumber,
    job: liveJob,
    title: displayTitle,
    active: view.isJobActive,
    dialogs,
    kiPanel: props.kiPanel,
    parts,
  };
  const renderRecord: JobSteps['record'] = (work) => <JobRecord {...recordProps} {...work} />;
  const overview = (
    <JobDetailOverview
      record={isAdminOrManager ? renderRecord : undefined}
      openEditDialog={() => dialogs.handleEditDialogOpenChange(true)}
      editing={dialogs.showEditDialog}
      liveJob={liveJob}
      parentProject={parentProject}
      displayTitle={displayTitle}
      isAdminOrManager={isAdminOrManager}
      pageStale={pageStale}
      lifecycleSnapshot={props.lifecycleSnapshot}
      handoverWorkspace={props.handoverWorkspace}
      originRequest={props.originRequest}
      requestEntries={props.requestEntries}
    />
  );
  const page = isAdminOrManager ? (
    overview
  ) : (
    <PageShell>
      <JobDetailHeader
        liveJob={liveJob}
        projectInfo={projectInfo}
        displayTitle={displayTitle}
        isJobActive={view.isJobActive}
        isAdminOrManager={isAdminOrManager}
        showEditDialog={dialogs.showEditDialog}
        handleEditDialogOpenChange={dialogs.handleEditDialogOpenChange}
        setShowDeleteDialog={dialogs.setShowDeleteDialog}
        kiPanel={props.kiPanel}
      />

      <PageBody>
        <UsableContent name="auftrag">
          {overview}
          <JobDetailContentColumns parts={parts} />
        </UsableContent>
      </PageBody>
    </PageShell>
  );
  return (
    <HeldUntilHydrated>
      <JobDetailRefreshGate job={liveJob} isAdminOrManager={isAdminOrManager} {...view.refreshHolds} />
      <JobRecordedTimeProvider jobId={liveJob.id}>{page}</JobRecordedTimeProvider>
      <JobDetailContentDialogs
        dialogs={dialogs}
        liveJob={liveJob}
        parentProject={parentProject}
        projectInfo={projectInfo}
        displayTitle={displayTitle}
        members={members}
        membersFailure={reads.membersFailure}
        assignment={view.assignment}
        applyLiveJobPatch={view.applyLiveJobPatch}
        {...view.refreshHolds}
        inlineEditWarningDialog={view.inlineEditWarningDialog}
      />
    </HeldUntilHydrated>
  );
}

// Unchanged props keep the page as it is while its parent answers a navigation (`job-route-retry.tsx`).
export const JobDetailContent = memo(function JobDetailContent(props: JobDetailContentProps) {
  return (
    <JobRouteRetry>
      <JobPage {...props} />
    </JobRouteRetry>
  );
});
