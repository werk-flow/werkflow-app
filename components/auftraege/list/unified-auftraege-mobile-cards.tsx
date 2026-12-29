'use client';

import { memo, useContext, useState } from 'react';
import { ListResultRow } from '@/components/shared/list-rows';
import { InlinePending } from '@/components/ui/inline-pending';
import * as display from './unified-auftraege-display';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import {
  getJobDisplayTitle,
  getProjectDisplayTitle,
  type Job,
  type ProjectWithDetails,
} from '@/lib/jobs/types';
import { memoPropsEqual } from '@/lib/ui/memo-equality';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import { JobActionsMenu } from './job-actions-menu';
import { jobDate, NextVisitsContext } from './job-date';
import { ProjectActionsMenu } from './project-actions-menu';
import { UnifiedAuftraegeChildPagination } from './unified-auftraege-desktop-rows';
import type { AuftraegeRowFeedback, UnifiedAuftraegeEntryListProps } from './unified-auftraege-entry-list';
import type {
  UnifiedAuftraegeJobMenuProps,
  UnifiedAuftraegeProjectMenuProps,
} from './unified-auftraege-row-cells';
import { JOB_ROW_CONTENT_CHECKS, PROJECT_ROW_CONTENT_CHECKS } from './unified-auftraege-row-memo';
import { useUnifiedAuftraegeProjectEntry } from './use-unified-auftraege-project-entry';

type JobCardProps = UnifiedAuftraegeJobMenuProps & {
  job: Job;
  clientName: string;
  isAdminOrManager: boolean;
  indented?: boolean | undefined;
  /** The parent project of a child job; its route nests the job's. */
  project?: ProjectWithDetails | undefined;
  isActive?: boolean | undefined;
  /** A draft the server has not confirmed: dimmed, not navigable, no actions. */
  isPending?: boolean | undefined;
  isSettling?: boolean | undefined;
  memberLookup: Map<string, OrgMemberOption>;
  assignedUserIds: string[];
};

const JobCard = memo(function JobCard({
  job,
  clientName,
  isAdminOrManager,
  indented,
  project,
  isActive,
  isPending = false,
  isSettling = false,
  memberLookup,
  assignedUserIds,
  members,
  onJobUpdated,
  onJobDeleted,
  onJobDeleteRequested,
}: JobCardProps) {
  const detailHref = jobDetailHref(job, project);
  const title = getJobDisplayTitle(job);
  const visit = useContext(NextVisitsContext)?.[job.id];
  const { status, meta } = display.phoneSummary(job, jobDate({ job, visit }), isActive);

  return (
    <ListResultRow
      title={title}
      {...(!isPending && { link: { href: detailHref, 'aria-label': title } })}
      pending={isPending}
      {...(indented && { indented })}
      status={status}
      subtitle={display.customerPlace(clientName, job.location, ' · ')}
      meta={
        <>
          {isSettling && <InlinePending active label="Wird aktualisiert" />}
          {meta}
          {assignedUserIds.length > 0 && display.team(assignedUserIds, memberLookup)}
        </>
      }
      actions={
        isAdminOrManager &&
        !isPending && (
          <JobActionsMenu
            job={job}
            detailHref={detailHref}
            clientName={clientName}
            members={members}
            knownProject={project}
            onJobUpdated={onJobUpdated}
            onJobDeleted={onJobDeleted}
            onDeleteRequested={onJobDeleteRequested}
          />
        )
      }
    />
  );
}, memoPropsEqual<JobCardProps>(JOB_ROW_CONTENT_CHECKS));

type ProjectCardProps = UnifiedAuftraegeJobMenuProps &
  UnifiedAuftraegeProjectMenuProps & {
    project: ProjectWithDetails;
    childJobs: Job[];
    pagedChildren?: boolean | undefined;
    projectAssignedUserIds?: string[] | undefined;
    clientName: string;
    isAdminOrManager: boolean;
    clientMap: Record<string, string>;
    activeJobIds: Set<string>;
    rowFeedback: AuftraegeRowFeedback;
    memberLookup: Map<string, OrgMemberOption>;
    jobAssignmentMap: Record<string, string[]>;
  };

type ProjectEntry = ReturnType<typeof useUnifiedAuftraegeProjectEntry>;

type ProjectCardBodyProps = Pick<ProjectCardProps, 'project' | 'clientName' | 'memberLookup'> & {
  entry: ProjectEntry;
  projectHref: string;
  isPending: boolean;
  isSettling: boolean;
  expanded: boolean;
  compactRow: boolean;
};

type ProjectCardHeaderProps = UnifiedAuftraegeProjectMenuProps &
  ProjectCardBodyProps &
  Pick<ProjectCardProps, 'isAdminOrManager'> & {
    onToggle: () => void;
  };

/** The project's own card row, above its child job cards. */
function ProjectCardHeader({
  isAdminOrManager,
  onToggle,
  jobs,
  onProjectUpdated,
  onProjectDeleted,
  onProjectDeleteRequested,
  ...bodyProps
}: ProjectCardHeaderProps) {
  const {
    compactRow,
    project,
    projectHref,
    clientName,
    isPending,
    isSettling,
    expanded,
    entry,
    memberLookup,
  } = bodyProps;
  const title = getProjectDisplayTitle(project);
  const toggle = !isPending && (
    <display.ProjectToggle expanded={expanded} onToggle={onToggle} card={compactRow} />
  );
  const progress = (
    <>
      {display.projectProgress(project, entry.trafficLight)}
      {!expanded && entry.allProjectUserIds.length > 0 && display.team(entry.allProjectUserIds, memberLookup)}
    </>
  );
  const { status, meta } = display.phoneSummary(
    project,
    display.projectDates(project),
    entry.hasActiveWork,
    progress,
    compactRow,
  );
  return (
    <div className={compactRow ? 'relative' : undefined}>
      <ListResultRow
        title={title}
        {...(!isPending && { link: { href: projectHref, 'aria-label': title } })}
        pending={isPending}
        leading={!compactRow && toggle}
        status={status}
        subtitle={clientName}
        meta={
          <>
            {isSettling && <InlinePending active label="Wird aktualisiert" />}
            {meta}
          </>
        }
        actions={
          isAdminOrManager &&
          !isPending && (
            <div className={compactRow ? 'mb-8' : undefined}>
              <ProjectActionsMenu
                project={project}
                detailHref={projectHref}
                clientName={clientName}
                jobs={jobs}
                onProjectUpdated={onProjectUpdated}
                onProjectDeleted={onProjectDeleted}
                onDeleteRequested={onProjectDeleteRequested}
              />
            </div>
          )
        }
      />
      {compactRow && toggle && <div className="absolute right-0 bottom-1">{toggle}</div>}
    </div>
  );
}

type ProjectCardChildJobsProps = UnifiedAuftraegeJobMenuProps &
  Pick<
    ProjectCardProps,
    'project' | 'clientName' | 'isAdminOrManager' | 'activeJobIds' | 'rowFeedback' | 'memberLookup'
  > & {
    entry: ProjectEntry;
  };

/** The indented child job cards of an expanded project card. */
function ProjectCardChildJobs({
  project,
  entry,
  clientName,
  isAdminOrManager,
  activeJobIds,
  rowFeedback,
  memberLookup,
  ...jobMenuProps
}: ProjectCardChildJobsProps) {
  const { childJobs, clientMap, jobAssignmentMap } = entry;
  return (
    <div className="divide-y border-t">
      {childJobs.map((job) => (
        <JobCard
          key={job.id}
          job={job}
          clientName={job.clientId ? clientMap[job.clientId] || '—' : clientName}
          isAdminOrManager={isAdminOrManager}
          indented
          project={project}
          isActive={activeJobIds.has(job.id)}
          isPending={rowFeedback.pendingIds.has(job.id)}
          isSettling={rowFeedback.settlingIds.has(job.id)}
          memberLookup={memberLookup}
          assignedUserIds={jobAssignmentMap[job.id] ?? []}
          {...jobMenuProps}
        />
      ))}
    </div>
  );
}

const ProjectCard = memo(function ProjectCard({
  project,
  childJobs: initialChildJobs,
  pagedChildren = false,
  projectAssignedUserIds,
  clientName,
  isAdminOrManager,
  clientMap: initialClientMap,
  activeJobIds,
  rowFeedback,
  memberLookup,
  jobAssignmentMap: initialAssignmentMap,
  jobs,
  onProjectUpdated,
  onProjectDeleted,
  onProjectDeleteRequested,
  ...jobMenuProps
}: ProjectCardProps) {
  const [expanded, setExpanded] = useState(false);
  const entry = useUnifiedAuftraegeProjectEntry({
    project,
    expanded,
    initialChildJobs,
    pagedChildren,
    projectAssignedUserIds,
    initialClientMap,
    initialAssignmentMap,
    activeJobIds,
  });
  const isPending = rowFeedback.pendingIds.has(project.id);
  const projectHref = projectDetailHref(project);

  return (
    <div>
      <ProjectCardHeader
        compactRow={pagedChildren}
        project={project}
        entry={entry}
        projectHref={projectHref}
        clientName={clientName}
        memberLookup={memberLookup}
        isAdminOrManager={isAdminOrManager}
        isPending={isPending}
        isSettling={rowFeedback.settlingIds.has(project.id)}
        expanded={expanded}
        onToggle={() => setExpanded(!expanded)}
        jobs={jobs}
        onProjectUpdated={onProjectUpdated}
        onProjectDeleted={onProjectDeleted}
        onProjectDeleteRequested={onProjectDeleteRequested}
      />

      {expanded && pagedChildren && <UnifiedAuftraegeChildPagination childPage={entry.childPage} />}
      {expanded && entry.childJobs.length > 0 && (
        <ProjectCardChildJobs
          project={project}
          entry={entry}
          clientName={clientName}
          isAdminOrManager={isAdminOrManager}
          activeJobIds={activeJobIds}
          rowFeedback={rowFeedback}
          memberLookup={memberLookup}
          {...jobMenuProps}
        />
      )}
    </div>
  );
}, memoPropsEqual<ProjectCardProps>(PROJECT_ROW_CONTENT_CHECKS));

/** The mobile card list: standalone jobs and projects with their expandable child jobs. */
export function UnifiedAuftraegeMobileCards({
  entries,
  pagedChildren,
  projectAssignmentMap,
  clientMap,
  isAdminOrManager,
  activeJobIds,
  rowFeedback,
  memberLookup,
  jobAssignmentMap,
  jobMenuProps,
  projectMenuProps,
}: UnifiedAuftraegeEntryListProps) {
  return (
    <div className={pagedChildren ? 'divide-y @3xl:hidden' : 'divide-y md:hidden'}>
      {entries.map((entry) => {
        if (entry.type === 'standalone-job') {
          return (
            <JobCard
              key={`job-${entry.job.id}`}
              job={entry.job}
              clientName={entry.job.clientId ? clientMap[entry.job.clientId] || '—' : '—'}
              isAdminOrManager={isAdminOrManager}
              isActive={activeJobIds.has(entry.job.id)}
              isPending={rowFeedback.pendingIds.has(entry.job.id)}
              isSettling={rowFeedback.settlingIds.has(entry.job.id)}
              memberLookup={memberLookup}
              assignedUserIds={jobAssignmentMap[entry.job.id] ?? []}
              {...jobMenuProps}
            />
          );
        }
        return (
          <ProjectCard
            key={`project-${entry.project.id}`}
            project={entry.project}
            childJobs={entry.childJobs}
            pagedChildren={pagedChildren}
            projectAssignedUserIds={projectAssignmentMap[entry.project.id]}
            clientName={entry.project.clientId ? clientMap[entry.project.clientId] || '—' : '—'}
            isAdminOrManager={isAdminOrManager}
            clientMap={clientMap}
            activeJobIds={activeJobIds}
            rowFeedback={rowFeedback}
            memberLookup={memberLookup}
            jobAssignmentMap={jobAssignmentMap}
            {...jobMenuProps}
            {...projectMenuProps}
          />
        );
      })}
    </div>
  );
}
