import type { ReactElement, ReactNode } from 'react';

import { ColumnsTableHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell } from '@/components/ui/table';

/**
 * A column with its own width; the one without takes the rest. `max-w-0` keeps every cell's content from
 * widening its column, so the headers stay in place when the rows replace their placeholders.
 */
export type MaintenanceColumn = SkeletonColumn & { width?: string; className: 'max-w-0' };

const RECORD_NUMBER = /(\p{Lu}+(?:-\d+)+)/u;

/**
 * Text from the server with its record numbers („AUF-2037-102“) kept whole where the line breaks. Only a
 * number longer than the whole line breaks itself.
 */
export function RecordText({ children }: { children: string | null }): ReactNode {
  return children?.split(RECORD_NUMBER).map((part, index) =>
    RECORD_NUMBER.test(part) ? (
      <span key={index} className="inline-block max-w-full">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** A cell beside cells of several lines: its first line, pill or button shares the line of the others. */
export function MaintenanceCell({ children }: { children: ReactNode }): ReactElement {
  return (
    <TableCell style={{ verticalAlign: 'baseline' }} className="max-w-0 pb-3 wrap-anywhere">
      {children}
    </TableCell>
  );
}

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
