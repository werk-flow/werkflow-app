'use client';

import { Fragment, useMemo, useState, type ComponentType, type ReactElement } from 'react';

import { ListResultRow } from '@/components/shared/list-rows';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ColumnsTableHeader,
  hiddenHeader,
  SkeletonRows,
  type SkeletonColumn,
} from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import type { DocumentEmployee, OrganizationDocument } from '@/lib/documents/types';
import { buildWorkContextGroups } from '@/lib/documents/work-context-groups';
import type { Client, Job, ProjectWithDetails } from '@/lib/jobs/types';
import { DOCUMENT_COLUMNS, DOCUMENT_TABLE_CLASS } from './document-library-table-header';
import { getDocumentActionHandlers, type DocumentRowActions } from './document-row-actions';
import { toWorkContextRecords, type WorkContextRecord } from './document-work-context-records';
import {
  FilePhoneRow,
  FileTableRow,
  RecordPhoneRow,
  RecordTableRow,
  RecordToggle,
} from './document-work-context-row-parts';

const SHARED_COLUMNS = new Set(['date', 'size', 'type', 'actions']);

// The library's own columns, so nothing moves between the tabs. The chevron takes the place of the
// checkbox: nothing is selected here. The uploader and the links have no column, because a record has
// neither, and closed records are what the view opens with.
const WORK_CONTEXT_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'expand',
    header: hiddenHeader('Aufklappen'),
    className: 'w-10',
    skeleton: <Skeleton className="size-4" />,
  },
  {
    id: 'name',
    header: 'Name',
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="h-3.5 w-2/3" />
        <Skeleton className="h-3 w-1/2" />
        <div className="pt-2 lg:hidden">
          <Skeleton className="h-3 w-1/4" />
        </div>
      </div>
    ),
  },
  ...DOCUMENT_COLUMNS.filter((column) => SHARED_COLUMNS.has(column.id)),
];

type DocumentWorkContextViewProps = {
  documents: OrganizationDocument[];
  /** Clears the library's search and filters while they narrow the view; null when nothing narrows it. */
  onResetFilters: (() => void) | null;
  jobs: Job[];
  projects: ProjectWithDetails[];
  clients: Client[];
  employees: DocumentEmployee[];
  isItemPending: (documentId: string) => boolean;
  rowActions: DocumentRowActions;
};

type RecordRowsProps = Pick<DocumentWorkContextViewProps, 'isItemPending' | 'rowActions'> & {
  records: WorkContextRecord[];
  expandedIds: ReadonlySet<string>;
  onToggle: (rowId: string) => void;
  RecordRow: typeof RecordTableRow;
  FileRow: ComponentType<Parameters<typeof FileTableRow>[0]>;
};

/** Every record with, once it is open, its own files and then its jobs with theirs. */
function RecordRows({
  records,
  expandedIds,
  onToggle,
  isItemPending,
  rowActions,
  RecordRow,
  FileRow,
}: RecordRowsProps): ReactElement[] {
  const fileRows = (record: WorkContextRecord, inProjectJob: boolean) =>
    record.documents.map((document) => (
      <FileRow
        key={document.id}
        document={document}
        inProjectJob={inProjectJob}
        isPending={isItemPending(document.id)}
        handlers={getDocumentActionHandlers(document, rowActions)}
      />
    ));

  return records.map((record) => {
    const expanded = expandedIds.has(record.rowId);
    return (
      <Fragment key={record.rowId}>
        <RecordRow record={record} toggle={{ expanded, onToggle: () => onToggle(record.rowId) }} />
        {expanded && fileRows(record, false)}
        {expanded &&
          record.jobs.map((job) => (
            <Fragment key={job.rowId}>
              <RecordRow record={job} toggle={null} />
              {fileRows(job, true)}
            </Fragment>
          ))}
      </Fragment>
    );
  });
}

/** The set of open records and its toggle. */
function useExpandedRowIds() {
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set());

  function toggleExpanded(id: string): void {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  return { expandedIds, toggleExpanded };
}

/** The library's files under the projects, jobs, customers and employees they are linked to. */
export function DocumentWorkContextView({
  documents,
  onResetFilters,
  jobs,
  projects,
  clients,
  employees,
  isItemPending,
  rowActions,
}: DocumentWorkContextViewProps) {
  const { expandedIds, toggleExpanded } = useExpandedRowIds();
  const records = useMemo(
    () => toWorkContextRecords(buildWorkContextGroups({ documents, jobs, projects, clients, employees })),
    [clients, documents, employees, jobs, projects],
  );

  if (records.length === 0 && onResetFilters) {
    return (
      <EmptyState
        title="Keine verknüpften Dateien gefunden"
        reason="Zu Suche und Filtern passt keine verknüpfte Datei."
        onReset={onResetFilters}
      />
    );
  }
  if (records.length === 0) {
    return (
      <EmptyState
        title="Noch keine Verknüpfungen mit Dateien"
        reason="Keine Datei der Ablage ist mit einem Auftrag, Projekt, Kunden oder Mitarbeiter verknüpft."
        nextStep="Verknüpfe eine Datei über „Verknüpfungen verwalten“ in ihrem Aktionsmenü; dann erscheint sie hier."
      />
    );
  }

  const rows = { records, expandedIds, onToggle: toggleExpanded, isItemPending, rowActions };
  return (
    <>
      <div className="@container hidden md:block">
        <Table list className={DOCUMENT_TABLE_CLASS} scrollLabel="Dokumente">
          <ColumnsTableHeader columns={WORK_CONTEXT_COLUMNS} />
          <TableBody>
            <RecordRows {...rows} RecordRow={RecordTableRow} FileRow={FileTableRow} />
          </TableBody>
        </Table>
      </div>
      <div className="divide-y md:hidden">
        <RecordRows {...rows} RecordRow={RecordPhoneRow} FileRow={FilePhoneRow} />
      </div>
    </>
  );
}

/** The view's loading frame: closed records, from the same parts as the loaded ones. */
export function WorkContextSkeleton() {
  return (
    <>
      <div className="@container hidden md:block">
        <Table list className={DOCUMENT_TABLE_CLASS} scrollLabel="Dokumente">
          <ColumnsTableHeader columns={WORK_CONTEXT_COLUMNS} />
          <TableBody>
            <SkeletonRows columns={WORK_CONTEXT_COLUMNS} interactive />
          </TableBody>
        </Table>
      </div>
      <div className="divide-y md:hidden">
        {Array.from({ length: 7 }, (_, index) => (
          <ListResultRow
            key={index}
            loading
            title=""
            leading={<RecordToggle kind="Auftrag" expanded={false} onToggle={() => undefined} />}
            subtitle=" "
            meta={'\u00a0'}
            actions
          />
        ))}
      </div>
    </>
  );
}
