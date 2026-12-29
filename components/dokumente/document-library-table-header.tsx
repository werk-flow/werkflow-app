'use client';

import type { ReactElement } from 'react';

import { ListCheckbox } from '@/components/ui/list-checkbox';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { DOCUMENT_COLUMNS } from './document-library-columns';
import type { DocumentTableSortColumn, SortDirection } from './document-library-table-items';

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
