'use client';
import Link from 'next/link';
import { useContext, type ReactNode, type Ref } from 'react';
import { InlinePending } from '@/components/ui/inline-pending';
import type { AuftraegeTableColumn } from './unified-auftraege-columns';
import { LiveDot } from '@/components/ui/live-dot';
import { TableActionsCell } from '@/components/ui/row-actions';
import { TableCell } from '@/components/ui/table';
import type { NextJobVisit } from '@/lib/jobs/next-visits';
import {
  getJobDisplayTitle,
  getProjectDisplayTitle,
  type Job,
  type Project,
  type ProjectWithDetails,
} from '@/lib/jobs/types';
import { isAuftraegeColumnVisible, type AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import { JobActionsMenu } from './job-actions-menu';
import { jobDate, NextVisitsContext } from './job-date';
import { ProjectActionsMenu } from './project-actions-menu';
import * as display from './unified-auftraege-display';

/** What a row hands to its `JobActionsMenu`. */
export type UnifiedAuftraegeJobMenuProps = {
  members: OrgMemberOption[];
  onJobUpdated?:
    | ((payload: { job: Job; selectedEmployeeIds?: string[] }) => void | Promise<void>)
    | undefined;
  onJobDeleted?: ((jobId: string) => void | Promise<void>) | undefined;
  onJobDeleteRequested?: ((jobId: string) => void) | undefined;
};

/** What a row hands to its `ProjectActionsMenu`. */
export type UnifiedAuftraegeProjectMenuProps = {
  jobs: Job[];
  onProjectUpdated?:
    | ((payload: { project: Project; selectedJobIds?: string[] }) => void | Promise<void>)
    | undefined;
  onProjectDeleted?: ((projectId: string) => void | Promise<void>) | undefined;
  onProjectDeleteRequested?: ((projectId: string) => void) | undefined;
};

export type UnifiedAuftraegeJobRowCellsProps = UnifiedAuftraegeJobMenuProps & {
  job: Job;
  /** The parent project of a child job. */
  project?: ProjectWithDetails | undefined;
  previewLink?: Ref<HTMLAnchorElement> | undefined;
  detailHref: string;
  clientName: string;
  isActive: boolean;
  isSettling: boolean;
  /** A project's child row: number and title are indented. */
  indented?: boolean | undefined;
  memberLookup: Map<string, OrgMemberOption>;
  assignedUserIds: string[];
  visibleColumns: AuftraegeColumnId[];
  columns: readonly AuftraegeTableColumn[];
};

/** The cells of one job row; the owning table keeps the TableRow. */
export function UnifiedAuftraegeJobRowCells({
  job,
  project,
  detailHref,
  previewLink,
  clientName,
  isActive,
  isSettling,
  indented,
  memberLookup,
  assignedUserIds,
  visibleColumns,
  columns,
  members,
  onJobUpdated,
  onJobDeleted,
  onJobDeleteRequested,
}: UnifiedAuftraegeJobRowCellsProps) {
  const visit = useContext(NextVisitsContext)?.[job.id];
  const values = rowValues(job, clientName, visibleColumns, detailHref, visit, previewLink);
  return entryCells(columns, {
    ...values,
    identity: (
      <div className={indented ? 'flex items-center gap-2 pl-8' : 'flex items-center gap-2'}>
        {values.identity}
        {isActive && <LiveDot />}
        {isSettling && <InlinePending active label="Wird aktualisiert" />}
      </div>
    ),
    mitarbeiter: display.team(assignedUserIds, memberLookup),
    progress: display.missing,
    actions: (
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
    ),
  });
}

type UnifiedAuftraegeProjectRowCellsProps = UnifiedAuftraegeProjectMenuProps & {
  project: ProjectWithDetails;
  previewLink?: Ref<HTMLAnchorElement> | undefined;
  projectHref: string;
  clientName: string;
  isExpanded: boolean;
  onToggle: () => void;
  hasActiveWork: boolean;
  isSettling: boolean;
  trafficLight: 'green' | 'yellow' | 'red';
  allProjectUserIds: string[];
  memberLookup: Map<string, OrgMemberOption>;
  visibleColumns: AuftraegeColumnId[];
  columns: readonly AuftraegeTableColumn[];
};

export function UnifiedAuftraegeProjectRowCells({
  project,
  projectHref,
  previewLink,
  clientName,
  isExpanded,
  onToggle,
  hasActiveWork,
  isSettling,
  trafficLight,
  allProjectUserIds,
  memberLookup,
  visibleColumns,
  columns,
  jobs,
  onProjectUpdated,
  onProjectDeleted,
  onProjectDeleteRequested,
}: UnifiedAuftraegeProjectRowCellsProps) {
  const values = rowValues(project, clientName, visibleColumns, projectHref, undefined, previewLink);
  const progress = display.projectProgress(project, trafficLight);
  return entryCells(columns, {
    ...values,
    identity: (
      <div className="flex items-center gap-2">
        <display.ProjectToggle expanded={isExpanded} onToggle={onToggle} />
        {values.identity}
        {hasActiveWork && <LiveDot />}
        {isSettling && <InlinePending active label="Wird aktualisiert" />}
      </div>
    ),
    status: (
      <>
        {values.status}
        {visibleColumns.includes('status') && <div className="mt-1 2xl:hidden">{progress}</div>}
      </>
    ),
    progress,
    mitarbeiter: !isExpanded && display.team(allProjectUserIds, memberLookup, 4),
    actions: (
      <ProjectActionsMenu
        project={project}
        detailHref={projectHref}
        clientName={clientName}
        jobs={jobs}
        onProjectUpdated={onProjectUpdated}
        onProjectDeleted={onProjectDeleted}
        onDeleteRequested={onProjectDeleteRequested}
      />
    ),
  });
}

type Cells = Partial<Record<AuftraegeTableColumn['id'], ReactNode>>;

/** Confirmed rows and drafts show the same known fields. Only a confirmed row can open. */
export function rowValues(
  record: Job | ProjectWithDetails,
  clientName: string,
  visible: AuftraegeColumnId[],
  href?: string,
  visit?: NextJobVisit,
  previewLink?: Ref<HTMLAnchorElement>,
): Cells {
  const job = 'jobNumber' in record;
  const { pill, source, priority } = display.workState(record);
  const title = job ? getJobDisplayTitle(record) : getProjectDisplayTitle(record);
  const number = (job ? record.jobNumber : record.projectNumber) || '—';
  const customer = display.customerPlace(clientName, job ? record.location : null, ', ');
  const empty = record.parkingReason ? undefined : display.missing;
  const date = job ? jobDate({ job: record, visit, empty }) : (display.projectDates(record) ?? empty);
  const show = (id: AuftraegeColumnId) => isAuftraegeColumnVisible(visible, id);
  const label =
    (show('bezeichnung') && title) || (show('nr') && number) || (show('kunde') && customer) || 'Öffnen';
  // Rows can share a customer, so such a link's name goes on after its visible words.
  const linkName =
    show('bezeichnung') || show('nr') ? undefined : `${label}: ${title === '—' ? number : title}`;
  return {
    identity: (
      <div className="min-w-0 flex-1">
        {href ? (
          <Link
            className={
              show('bezeichnung') || !show('nr')
                ? 'list-title press-link block truncate rounded-sm font-semibold hover:underline focus-control'
                : 'list-title press-link block rounded-sm tabular-nums wrap-anywhere hover:underline focus-control'
            }
            ref={previewLink}
            aria-current={previewLink ? true : undefined}
            href={href}
            aria-label={linkName}
            title={label}
            prefetch={false}
            onClick={(event) => event.stopPropagation()}
          >
            {label}
          </Link>
        ) : (
          <span className="block truncate font-semibold">{label}</span>
        )}
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          {show('bezeichnung') && show('nr') && (
            <span className="max-w-full shrink-0 tabular-nums wrap-anywhere">{number}</span>
          )}
          {show('kunde') && (show('bezeichnung') || show('nr')) && (
            <span className="truncate" title={customer}>
              {show('bezeichnung') && show('nr') && '· '}
              {customer}
            </span>
          )}
        </div>
      </div>
    ),
    status: (
      <div className="flex flex-wrap items-center gap-2">
        {show('status') && pill}
        {show('status') && source && <span className="text-xs text-muted-foreground">{source}</span>}
        {show('prioritaet') && priority}
        {!show('status') && !priority && display.missing}
      </div>
    ),
    datum: (
      <span
        className={
          record.parkingReason
            ? 'text-sm font-normal tabular-nums text-muted-foreground'
            : 'text-sm font-normal tabular-nums'
        }
      >
        {record.parkingReason}
        {record.parkingReason && date && ' · '}
        {date}
      </span>
    ),
    actions: '',
  };
}

function entryCells(columns: readonly AuftraegeTableColumn[], values: Cells) {
  return columns.map(({ id, className }) =>
    id === 'actions' ? (
      <TableActionsCell key={id} className="text-right">
        {values.actions}
      </TableActionsCell>
    ) : (
      <TableCell key={id} identity={id === 'identity'} className={className}>
        {values[id]}
      </TableCell>
    ),
  );
}
