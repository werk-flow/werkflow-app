'use client';

import type { ReactElement } from 'react';

import { ListCheckbox } from '@/components/ui/list-checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, hiddenHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';
import type { DocumentTableSortColumn, SortDirection } from './document-library-table-items';

const nameSkeleton = (
  <div className="flex items-start gap-2">
    <Skeleton className="size-4 shrink-0" />
    <div className="min-w-0 flex-1 space-y-1">
      <Skeleton className="h-3.5 w-2/3" />
      <Skeleton className="h-3 w-1/2" />
    </div>
  </div>
);

const NAME = { column: 'name', label: 'Name' } as const;
const TYPE = { column: 'type', label: 'Typ' } as const;
const LINKED_TO = { column: 'linkedTo', label: 'Verknüpft mit' } as const;

/** The widths come from the columns, so a long name never pushes the row menu out of the page. */
export const DOCUMENT_TABLE_CLASS = 'table-fixed text-action';

// One column definition for the loaded header and the skeleton (design canon):
// widths, breakpoints and cell count cannot drift apart. The name appears twice,
// because the type and the links stand under it until the screen has room for
// their own columns; only one of the two is ever displayed. Below `lg` the sidebar leaves a tablet
// room for the name, the date and the row menu alone.
export const DOCUMENT_COLUMNS: readonly SkeletonColumn<DocumentTableSortColumn>[] = [
  {
    id: 'selection',
    header: (
      <>
        {hiddenHeader('Auswahl')}
        <ListCheckbox inert aria-hidden="true" />
      </>
    ),
    className: 'w-7.5 pr-0',
    skeleton: <Skeleton className="size-4.5" />,
  },
  {
    id: 'name-with-details',
    // The sort buttons' words and room, so the loading head shows what stands there.
    header: (
      <div className="flex flex-wrap gap-2">
        {[NAME, TYPE, LINKED_TO].map(({ label }) => (
          <span key={label} className="py-0.5 pr-5.5">
            {label}
          </span>
        ))}
      </div>
    ),
    sort: [NAME, TYPE, LINKED_TO],
    className: '@6xl:hidden',
    skeleton: nameSkeleton,
  },
  {
    id: 'name',
    header: 'Name',
    sort: [NAME],
    className: 'hidden @6xl:table-cell',
    skeleton: nameSkeleton,
  },
  {
    id: 'uploadedBy',
    header: 'Erstellt / Hochgeladen von',
    sort: [{ column: 'uploadedBy', label: <span className="text-left">Erstellt / Hochgeladen von</span> }],
    className: 'hidden w-36 lg:table-cell xl:w-52',
    skeleton: <Skeleton className="h-3 w-24" />,
  },
  {
    id: 'date',
    header: 'Datum',
    sort: [{ column: 'date', label: 'Datum' }],
    className: 'w-28',
    skeleton: <Skeleton className="h-3 w-16" />,
  },
  {
    id: 'size',
    header: 'Größe',
    sort: [{ column: 'size', label: 'Größe' }],
    className: 'hidden w-28 lg:table-cell',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-3 w-14" />,
  },
  {
    id: 'type',
    header: 'Typ',
    sort: [TYPE],
    className: 'hidden w-28 @6xl:table-cell',
    skeleton: <Skeleton className="h-3 w-14" />,
  },
  {
    id: 'linkedTo',
    header: 'Verknüpft mit',
    sort: [LINKED_TO],
    className: 'hidden @6xl:table-cell',
    skeleton: <Skeleton className="h-4 w-2/3" />,
  },
  {
    id: 'actions',
    header: hiddenHeader('Aktionen'),
    className: 'w-14 2xl:w-24',
    skeleton: (
      <div className="flex gap-4 pl-2.5">
        <Skeleton className="size-4" />
        <Skeleton className="hidden size-4 2xl:block" />
      </div>
    ),
  },
];

type DocumentLibraryTableHeaderProps = {
  /** Every visible row is selected, some are, or none is. */
  selected: boolean | 'indeterminate';
  sortColumn: DocumentTableSortColumn;
  sortDirection: SortDirection;
  onSort: (column: DocumentTableSortColumn) => void;
  onToggleAllVisible: () => void;
};

/** The loaded header: the control for all visible rows and the sort buttons over the shared columns. */
export function DocumentLibraryTableHeader({
  selected,
  sortColumn,
  sortDirection,
  onSort,
  onToggleAllVisible,
}: DocumentLibraryTableHeaderProps): ReactElement {
  return (
    <ColumnsTableHeader
      columns={DOCUMENT_COLUMNS.map((column) =>
        column.id === 'selection'
          ? {
              ...column,
              header: (
                <ListCheckbox
                  data-document-selection-circle="true"
                  checked={selected}
                  aria-label={
                    selected === true
                      ? 'Alle sichtbaren Einträge abwählen'
                      : 'Alle sichtbaren Einträge auswählen'
                  }
                  onCheckedChange={onToggleAllVisible}
                />
              ),
            }
          : column,
      )}
      sort={{ currentColumn: sortColumn, currentDirection: sortDirection, onSort }}
    />
  );
}
