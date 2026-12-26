'use client';

import { memo, useContext } from 'react';

import { RecordRow } from '@/components/shared/record-rows';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { LiveDot } from '@/components/ui/live-dot';
import { useActiveJobs } from '@/hooks/use-active-jobs';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { NextJobVisit } from '@/lib/jobs/next-visits';
import { shownDays, type NextVisits } from '@/lib/jobs/shown-date';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import {
  getJobDisplayTitle,
  calculateTrafficLightFromCounts,
  getProjectDisplayTitle,
  type Job,
  type ProjectWithDetails,
} from '@/lib/jobs/types';
import type { UnifiedListEntry } from '@/lib/jobs/unified-list';
import { memoPropsEqual, sameFields } from '@/lib/ui/memo-equality';
import { formatGermanDate } from '@/lib/utils';
import { TrafficLight } from '../project-detail/project-detail-status';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import { JobActionsMenu } from './job-actions-menu';
import { NextVisitsContext, visitLines } from './job-date';
import { ProjectActionsMenu } from './project-actions-menu';
import * as display from './unified-auftraege-display';
import type {
  UnifiedAuftraegeJobMenuProps,
  UnifiedAuftraegeProjectMenuProps,
} from './unified-auftraege-row-cells';
import { JOB_ROW_CONTENT_CHECKS, PROJECT_ROW_CONTENT_CHECKS } from './unified-auftraege-row-memo';
import { useAuftraegeRowSettings } from './use-auftraege-row-settings';

/** One list for every row without people, so its memo holds. */
const NOBODY: string[] = [];

type SharedRowProps = {
  isAdminOrManager: boolean;
  isArchive: boolean;
  memberLookup: ReadonlyMap<string, OrgMemberOption>;
  visibleColumns: AuftraegeColumnId[];
};

/** Waits for a date and people. A finished, cancelled or parked record does not, so its row misses neither. */
function isWaiting(record: Job | ProjectWithDetails, isArchive: boolean) {
  if (isArchive || display.isParked(record)) return false;
  return !('jobNumber' in record) || (record.status !== 'fertig' && record.executionState !== 'cancelled');
}

/**
 * A phone's date column holds no dash behind a timed start: there it opens the second line, and the end's time
 * stays with the job. Read aloud, the span is whole at every width.
 */
function visitDays(visit: NextJobVisit) {
  const { date, time, end, endDay } = visitLines(visit);
  if (!end) return { date, ...(time && { time }) };
  return {
    date: (
      <>
        {date}
        <span className="sr-only sm:not-sr-only"> –</span>
      </>
    ),
    time: (
      <>
        <span aria-hidden className="sm:hidden">
          – {endDay}
        </span>
        <span className="sr-only sm:not-sr-only">{end}</span>
      </>
    ),
  };
}

/** When somebody comes next, else the planned date. Only `open` work may say that it has neither. */
function workDate(record: Job | ProjectWithDetails, visit: NextJobVisit | undefined, open: boolean) {
  if (visit) return { dateLabel: 'Nächster Einsatz', ...visitDays(visit) };
  const job = 'jobNumber' in record;
  const start = job ? record.plannedDate : record.plannedStartDate;
  const end = !job && record.plannedEndDate ? formatGermanDate(record.plannedEndDate) : null;
  const time = job ? record.plannedTime : end;
  if (!start) return { date: end ? `– ${end}` : open ? null : '—' };
  return {
    dateLabel: 'Geplant',
    date: `${formatGermanDate(start)}${end ? ' –' : ''}`,
    ...(time && { time }),
  };
}

/** Two people by name, the rest as a number. Unfinished work says when it has nobody. */
function peopleNames(
  userIds: readonly string[],
  memberLookup: ReadonlyMap<string, OrgMemberOption>,
  waiting: boolean,
) {
  const names = userIds.map((id) => {
    const member = memberLookup.get(id);
    return member ? `${member.firstName} ${member.lastName}`.trim() : 'Unbekannt';
  });
  const more = names.length > 2 ? ` +${names.length - 2}` : '';
  if (!names.length) return waiting ? 'Noch niemand' : '';
  return names.slice(0, 2).join(', ') + more;
}

/** The words of a row, without the parts the company hides. */
function workSummary(
  record: Job | ProjectWithDetails,
  visible: readonly AuftraegeColumnId[],
  {
    clientName,
    people,
    visit,
    open,
  }: { clientName: string; people: string; visit: NextJobVisit | undefined; open: boolean },
) {
  const job = 'jobNumber' in record;
  const show = (id: AuftraegeColumnId) => visible.includes(id);
  const words = [
    show('bezeichnung') && (job ? getJobDisplayTitle(record) : getProjectDisplayTitle(record)),
    show('nr') && (job ? record.jobNumber : record.projectNumber),
    record.parkingReason,
    show('kunde') && [clientName, job && record.location].filter(Boolean).join(', '),
    show('mitarbeiter') && people,
  ].filter((word): word is string => Boolean(word));
  return {
    title: words[0] ?? 'Öffnen',
    meta: words.slice(1).join(' · '),
    ...(show('datum') ? workDate(record, visit, open) : { date: '' }),
  };
}

/** The state at the row's right end; on a phone under the text, the pill first. */
function workStatus(
  record: Job | ProjectWithDetails,
  visible: readonly AuftraegeColumnId[],
  isActive: boolean,
  trafficLight?: 'green' | 'yellow' | 'red',
) {
  const { pill, source, priority } = display.workState(record);
  const status = visible.includes('status');
  return (
    <div className="flex flex-wrap items-center gap-2 sm:flex-row-reverse">
      {status && <span className="flex flex-wrap gap-2">{pill}</span>}
      {status && source && <span className="text-xs text-muted-foreground">{source}</span>}
      {visible.includes('prioritaet') && priority}
      {status && trafficLight && <TrafficLight status={trafficLight} />}
      {isActive && <LiveDot />}
    </div>
  );
}

type JobMenuProps = Pick<UnifiedAuftraegeJobMenuProps, 'members' | 'onJobUpdated' | 'onJobDeleted'>;

type JobRowProps = JobMenuProps &
  SharedRowProps & {
    job: Job;
    /** The parent project of a child job; its route nests the job's. */
    project?: ProjectWithDetails | undefined;
    clientName: string;
    assignedUserIds: string[];
    visit: NextJobVisit | undefined;
    visitsKnown: boolean;
    isActive: boolean;
  };

const JobRow = memo(
  function JobRow({
    job,
    project,
    clientName,
    assignedUserIds,
    visit,
    visitsKnown,
    isActive,
    isAdminOrManager,
    isArchive,
    memberLookup,
    visibleColumns,
    ...menu
  }: JobRowProps) {
    const detailHref = jobDetailHref(job, project);
    const waiting = isWaiting(job, isArchive);
    const people = peopleNames(assignedUserIds, memberLookup, waiting);
    return (
      <RecordRow
        kind="dated"
        longTitle
        {...workSummary(job, visibleColumns, { clientName, people, visit, open: visitsKnown && waiting })}
        link={{ href: detailHref, prefetch: false }}
        status={workStatus(job, visibleColumns, isActive)}
        actions={
          isAdminOrManager && (
            <JobActionsMenu
              {...menu}
              job={job}
              detailHref={detailHref}
              clientName={clientName || '—'}
              knownProject={project}
            />
          )
        }
      />
    );
  },
  memoPropsEqual<JobRowProps>({
    ...JOB_ROW_CONTENT_CHECKS,
    // The route render after a save rebuilds every visit; the row shows its day and times only.
    visit: (previous, next) => sameFields(previous.visit, next.visit),
  }),
);

type ListProps = JobMenuProps &
  SharedRowProps & {
    /** Missing where they were not read: a row without a date then does not claim to be open. */
    nextVisits: NextVisits | undefined;
    clientMap: Record<string, string>;
    jobAssignmentMap: Record<string, string[]>;
    activeJobIds: ReadonlySet<string>;
  };

function JobRows({
  jobs,
  project,
  nextVisits,
  clientMap,
  jobAssignmentMap,
  activeJobIds,
  ...row
}: ListProps & { jobs: readonly Job[]; project?: ProjectWithDetails }) {
  return jobs.map((job) => (
    <li key={job.id}>
      <JobRow
        {...row}
        job={job}
        project={project}
        clientName={clientMap[job.clientId ?? project?.clientId ?? ''] ?? ''}
        assignedUserIds={jobAssignmentMap[job.id] ?? NOBODY}
        visit={nextVisits?.[job.id]}
        visitsKnown={Boolean(nextVisits)}
        isActive={activeJobIds.has(job.id)}
      />
    </li>
  ));
}

type ProjectRowProps = ListProps &
  Pick<UnifiedAuftraegeProjectMenuProps, 'jobs' | 'onProjectUpdated' | 'onProjectDeleted'> & {
    project: ProjectWithDetails;
    childJobs: Job[];
  };

/** A project with its planned days, which the list sorts it by, and its people. Its jobs stay behind one line. */
const ProjectRow = memo(
  function ProjectRow({
    project,
    childJobs,
    jobs,
    onProjectUpdated,
    onProjectDeleted,
    ...list
  }: ProjectRowProps) {
    const { visibleColumns, nextVisits } = list;
    const clientName = list.clientMap[project.clientId ?? ''] ?? '';
    const detailHref = projectDetailHref(project);
    const waiting = isWaiting(project, list.isArchive);
    const people = peopleNames(
      [...new Set(childJobs.flatMap((job) => list.jobAssignmentMap[job.id] ?? []))],
      list.memberLookup,
      waiting,
    );
    // The page can list only some of the project's jobs, so both numbers are the project's own.
    const jobCount = Math.max(project.jobCount, childJobs.length);
    return (
      <>
        <RecordRow
          kind="dated"
          longTitle
          {...workSummary(project, visibleColumns, {
            clientName,
            people,
            visit: undefined,
            open: Boolean(nextVisits) && waiting && !childJobs.some((job) => shownDays(job, nextVisits)),
          })}
          link={{ href: detailHref, prefetch: false }}
          status={workStatus(
            project,
            visibleColumns,
            childJobs.some((job) => list.activeJobIds.has(job.id)),
            calculateTrafficLightFromCounts(project, project.jobCount, project.completedJobCount),
          )}
          actions={
            list.isAdminOrManager && (
              <ProjectActionsMenu
                project={project}
                detailHref={detailHref}
                clientName={clientName || '—'}
                jobs={jobs}
                onProjectUpdated={onProjectUpdated}
                onProjectDeleted={onProjectDeleted}
              />
            )
          }
        />
        {childJobs.length > 0 && (
          <FormDisclosure
            className="pb-3"
            label={`${jobCount} ${jobCount === 1 ? 'Auftrag' : 'Aufträge'} im Projekt, ${project.completedJobCount} erledigt`}
          >
            <ul className="ml-2 divide-y border-l pl-4">
              <JobRows {...list} jobs={childJobs} project={project} />
            </ul>
          </FormDisclosure>
        )}
      </>
    );
  },
  memoPropsEqual<ProjectRowProps>({
    ...PROJECT_ROW_CONTENT_CHECKS,
    // Rebuilt with every route render; the row shows the visits of its own jobs only.
    nextVisits: (previous, next) =>
      Boolean(previous.nextVisits) === Boolean(next.nextVisits) &&
      next.childJobs.every((job) => sameFields(previous.nextVisits?.[job.id], next.nextVisits?.[job.id])),
  }),
);

/** The jobs and projects of a customer or a person, one row each at every width. */
export function WorkRows({
  entries,
  members,
  hideClientColumn,
  onProjectUpdated,
  onProjectDeleted,
  ...list
}: Omit<ListProps, 'memberLookup' | 'activeJobIds' | 'nextVisits'> &
  Pick<ProjectRowProps, 'onProjectUpdated' | 'onProjectDeleted'> & {
    entries: readonly UnifiedListEntry[];
    hideClientColumn?: boolean | undefined;
  }) {
  const { activeJobIds } = useActiveJobs();
  const nextVisits = useContext(NextVisitsContext);
  const settings = useAuftraegeRowSettings({
    members,
    visibleColumns: list.visibleColumns,
    hideClientColumn,
  });
  const rows = {
    ...list,
    nextVisits,
    activeJobIds,
    members: settings.shownMembers,
    memberLookup: settings.memberLookup,
    visibleColumns: settings.effectiveVisibleColumns,
  };
  const jobs = entries.flatMap((entry) => (entry.type === 'project' ? entry.childJobs : [entry.job]));
  return (
    <ul className="divide-y">
      {entries.map((entry) =>
        entry.type === 'project' ? (
          <li key={entry.project.id}>
            <ProjectRow
              {...rows}
              project={entry.project}
              childJobs={entry.childJobs}
              jobs={jobs}
              onProjectUpdated={onProjectUpdated}
              onProjectDeleted={onProjectDeleted}
            />
          </li>
        ) : (
          <JobRows key={entry.job.id} {...rows} jobs={[entry.job]} />
        ),
      )}
    </ul>
  );
}
