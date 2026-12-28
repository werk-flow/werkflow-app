'use client';

import type { OriginRequestLink } from '../shared/origin-request-line';
import { useState, useCallback, useMemo, type ReactNode } from 'react';
import { useActiveJobs } from '@/hooks/use-active-jobs';
import { useBusinessDayRefresh } from '@/hooks/use-business-day-refresh';

import { DetailColumns } from '@/components/shared/detail-columns';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { UsableContent } from '@/components/shared/usable-content';
import type { WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import type { WorkArtifactSummary } from '@/lib/work-artifacts/types';
import type { WorkRequestEntry } from '@/lib/requests/types';
import type { WorkBillingParties } from '@/lib/billing-parties/types';

import { readInBackground } from '@/lib/data/background-read-client';
import { isJobTimeEventRelevant, JOB_TIME_LIVE_TABLES } from '@/lib/time-tracking/job-time-live-tables';
import { useLiveView } from '@/hooks/use-live-view';
import {
  getJobDisplayTitle,
  type JobWithDetails,
  type JobInstructionItemWithDetails,
  type Project,
} from '@/lib/jobs/types';

import type { OrgMemberOption } from '../shared/employee-multi-select';
import type { OrganizationDocument } from '@/lib/documents/types';
import type { InventoryLocation, InventoryPickerOption, JobMaterialLine } from '@/lib/inventory/types';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import { useJobMainParts, jobSideParts } from './job-detail-columns';
import { WorkLeadSection } from '../project-detail/work-lead-section';
import type { WorkLeadPanel } from '@/lib/projects/work-lead-types';
import { JobDetailContentDialogs, useJobDetailDialogVisibility } from './job-detail-content-dialogs';
import { JobRecord } from './job-record';
import { JobDetailHeader } from './job-detail-header';
import { JobDetailOverview } from './job-detail-overview';
import { useJobDetailAssignments } from './use-job-detail-assignments';
import { useJobDetailMetadataFields } from './use-job-detail-metadata-fields';
import { useJobDetailRefreshGate } from './use-job-detail-refresh-gate';
import { useJobDetailTimeSummary, type JobRecordedTime } from './use-job-detail-time-summary';
import type { IdsWaitingBasketLink } from '@/lib/ids/basket-schemas';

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
  const timeEntries = useMemo(() => timeView.data?.entries ?? [], [timeView.data]);

  return {
    recordedTime: timeView.data,
    timeEntries,
    isLoadingTime: timeView.isLoading,
    isTimeStale: timeView.isStale,
    retryTime: timeView.replace,
  };
}

interface JobDetailContentProps {
  job: JobWithDetails;
  parentProject?: Pick<Project, 'id' | 'name' | 'projectNumber'>;
  members: OrgMemberOption[];
  isAdminOrManager: boolean;
  // Null: the server read failed, and the region shows the failure.
  instructionItems: JobInstructionItemWithDetails[] | null;
  initialArtifacts: WorkArtifactSummary[] | null;
  documents: OrganizationDocument[] | null;
  materialLines: JobMaterialLine[] | null;
  inventoryItems: InventoryPickerOption[] | null;
  inventoryLocations: InventoryLocation[] | null;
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
  /** Admin and Büro on a standalone job: its „Projektleitung“; absent where the screen names none. */
  workLeadPanel?: WorkLeadPanel | 'failed';
  /** Admin and Büro: the server-rendered „Auftragsumfang“ of the offers the job was converted from. */
  ordersSection?: ReactNode;
  /** WerkFlow KI's button for this job, in a released organization (components/ki/ki-panel-entry.tsx). */
  kiPanel?: ReactNode;
}

/** Every hook of the job page, in render order: the live job, dialogs, assignments, fields, time and refresh. */
function useJobDetailContentView({
  job,
  parentProject,
  members,
  isAdminOrManager,
}: Pick<JobDetailContentProps, 'job' | 'parentProject' | 'members' | 'isAdminOrManager'>) {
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
    record: isAdminOrManager && !parentProject,
    applyLiveJobPatch,
  });
  const { recordedTime, timeEntries, isLoadingTime, isTimeStale, retryTime } = useJobDetailTimeEntries(
    liveJob.id,
  );
  const { isDeletingRef, suppressRefreshRef } = useJobDetailRefreshGate(liveJob, isAdminOrManager);
  const timeSummary = useJobDetailTimeSummary({
    jobId: liveJob.id,
    assignments: liveJob.assignments,
    members,
    recordedTime,
  });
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
    timeEntries,
    isLoadingTime,
    isTimeStale,
    retryTime,
    isDeletingRef,
    suppressRefreshRef,
    timeSummary,
    projectInfo,
  };
}

type JobDetailContentView = ReturnType<typeof useJobDetailContentView>;

function useJobSections(content: JobDetailContentProps, view: JobDetailContentView, record: boolean) {
  const { isAdminOrManager, documents } = content;
  const { liveJob } = view;
  const main = useJobMainParts({
    record,
    liveJob,
    isAdminOrManager,
    currentUserId: content.currentUserId,
    members: content.members,
    metadataFields: view.metadataFields,
    instructionItems: content.instructionItems,
    initialArtifacts: content.initialArtifacts,
    documents,
    timeEntries: view.timeEntries,
    setShowClientDialog: view.dialogs.setShowClientDialog,
    billingParties: content.billingParties,
    ordersSection: content.ordersSection,
    openAssignDialog: view.assignment.openAssignDialog,
    isUnassigning: view.assignment.isUnassigning,
    handleUnassign: view.assignment.handleUnassign,
  });
  const side = jobSideParts({
    record,
    liveJob,
    projectInfo: view.projectInfo,
    isAdminOrManager,
    documents,
    materialLines: content.materialLines,
    inventoryItems: content.inventoryItems,
    inventoryLocations: content.inventoryLocations,
    waitingIdsBaskets: content.waitingIdsBaskets,
    isLoadingTime: view.isLoadingTime,
    isTimeStale: view.isTimeStale,
    retryTime: view.retryTime,
    timeSummary: view.timeSummary,
    setShowProjectDialog: view.dialogs.setShowProjectDialog,
    workLeadSection: content.workLeadPanel ? (
      <WorkLeadSection
        targetType="job"
        targetId={liveJob.id}
        panel={content.workLeadPanel === 'failed' ? null : content.workLeadPanel}
        members={content.members}
      />
    ) : null,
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
        {parts.steps}
        {parts.evidence}
        {parts.template}
        {parts.client}
        {parts.billing}
        {parts.team}
      </div>
      <div className="space-y-6">
        {parts.project}
        {parts.lead}
        {parts.dispatch}
        {parts.stock}
        {parts.qualification}
        {parts.files}
        {parts.time}
      </div>
    </DetailColumns>
  );
}

export function JobDetailContent(props: JobDetailContentProps) {
  const { parentProject, members, isAdminOrManager } = props;
  const view = useJobDetailContentView(props);
  const { liveJob, displayTitle, dialogs, projectInfo } = view;

  const record = isAdminOrManager && !parentProject;
  const parts = useJobSections(props, view, record);
  const overview = (
    <JobDetailOverview
      record={
        record
          ? (work) => (
              <JobRecord
                job={liveJob}
                title={displayTitle}
                active={view.isJobActive}
                dialogs={dialogs}
                kiPanel={props.kiPanel}
                {...work}
                parts={parts}
              />
            )
          : undefined
      }
      openEditDialog={() => dialogs.handleEditDialogOpenChange(true)}
      editing={dialogs.showEditDialog}
      liveJob={liveJob}
      parentProject={parentProject}
      displayTitle={displayTitle}
      isAdminOrManager={isAdminOrManager}
      lifecycleSnapshot={props.lifecycleSnapshot}
      handoverWorkspace={props.handoverWorkspace}
      originRequest={props.originRequest}
      requestEntries={props.requestEntries}
    />
  );
  return (
    <>
      {record ? (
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
      )}
      <JobDetailContentDialogs
        dialogs={dialogs}
        liveJob={liveJob}
        parentProject={parentProject}
        projectInfo={projectInfo}
        displayTitle={displayTitle}
        members={members}
        assignment={view.assignment}
        applyLiveJobPatch={view.applyLiveJobPatch}
        isDeletingRef={view.isDeletingRef}
        suppressRefreshRef={view.suppressRefreshRef}
        inlineEditWarningDialog={view.inlineEditWarningDialog}
      />
    </>
  );
}
