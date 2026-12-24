import type { ReactElement, ReactNode } from 'react';

import { ColumnsTableHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';

/** A column with its share of the table's width, so the loaded rows and their placeholders line up. */
export type MaintenanceColumn = SkeletonColumn & { width: string };

/**
 * The rows of a list on the Wartung page: a table where the page has the room for its action buttons,
 * stacked rows on a phone and on a tablet beside the sidebar.
 */
export function MaintenanceRows({
  columns,
  stacked,
  children,
}: {
  columns: readonly MaintenanceColumn[];
  /** The same rows for a narrow page. */
  stacked: ReactNode;
  /** The table rows. */
  children: ReactNode;
}): ReactElement {
  return (
    <div className="@container/maintenance">
      <div className="divide-y @3xl/maintenance:hidden">{stacked}</div>
      <div className="hidden @3xl/maintenance:block">
        <Table list>
          <colgroup>
            {columns.map(({ id, width }) => (
              <col key={id} style={{ width }} />
            ))}
          </colgroup>
          <ColumnsTableHeader columns={columns} />
          <TableBody>{children}</TableBody>
        </Table>
      </div>
    </div>
  );
}
