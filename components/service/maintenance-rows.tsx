import type { MouseEvent, ReactElement, ReactNode } from 'react';
import { MapPin } from 'lucide-react';

import { ListResultRow } from '@/components/shared/list-rows';
import { PlainButton } from '@/components/ui/plain-button';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell } from '@/components/ui/table';
import { formatGermanDate } from '@/lib/utils';
import type { ServiceRowPreview } from './service-list-rows';

/**
 * A column with its own width; the one without takes the rest. `max-w-0` keeps every cell's content from
 * widening its column, so the headers stay in place when the rows replace their placeholders.
 */
export type MaintenanceColumn = SkeletonColumn & { width?: string; className: 'max-w-0' };

export function formatMaintenanceDate(value: string | null): string {
  return formatGermanDate(value, { empty: 'Nicht festgelegt' });
}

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

/** The row shown beside the list, and how another one takes its place. */
export type MaintenanceRowPreview = ServiceRowPreview<{ id: string }>;

/** A click on a table row shows it beside the list. Its own links and buttons keep their click. */
export function previewOnClick(id: string, { preview }: MaintenanceRowPreview) {
  return (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest('a, button')) return;
    preview?.(id);
  };
}

/** The keyboard's way to the preview: the row's own words as a button, where the page is wide enough. */
export function PreviewOpener({
  id,
  label,
  preview: { current, opener, preview },
  children,
}: {
  id: string;
  /** What the preview shows; it holds the words the button shows. */
  label: string;
  preview: MaintenanceRowPreview;
  children: ReactNode;
}): ReactNode {
  if (!preview) return children;
  const shown = current?.id === id;
  return (
    <PlainButton
      ref={shown ? opener : null}
      aria-label={`Vorschau: ${label}`}
      aria-pressed={shown}
      className="block max-w-full text-left max-2xl:pointer-events-none"
      onClick={() => preview(id)}
    >
      {children}
    </PlainButton>
  );
}

/** Where the work is, and the job that carries it once there is one. */
export function MaintenanceSite({
  siteName,
  jobNumber,
}: {
  siteName: string;
  jobNumber: string | null;
}): ReactElement {
  return (
    <span className="flex items-start gap-1">
      <MapPin aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
      <span className="min-w-0 wrap-anywhere">
        {siteName}
        {jobNumber && (
          <>
            {' · '}
            <span className="inline-block max-w-full">Auftrag {jobNumber}</span>
          </>
        )}
      </span>
    </span>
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

/** The placeholder of a cell with a first and a second line. */
export const TWO_LINES = (
  <>
    <Skeleton className="h-4 w-40 max-w-full" />
    <Skeleton className="mt-1 h-3 w-24 max-w-full" />
  </>
);

/** The rows of a list on the Wartung page while they load, in the frame of the loaded ones. */
export function MaintenanceRowsSkeleton({
  columns,
  rows,
  action,
}: {
  columns: readonly MaintenanceColumn[];
  rows: number;
  /** The placeholder of a stacked row's first button. */
  action: ReactNode;
}): ReactElement {
  return (
    <MaintenanceRows
      columns={columns}
      stacked={Array.from({ length: rows }, (_, row) => (
        <div key={row}>
          <ListResultRow
            loading
            title=""
            status={<Skeleton className="h-5 w-16" />}
            subtitle=" "
            meta={<span>&nbsp;</span>}
          />
          <div className="py-3.5 pt-0">{action}</div>
        </div>
      ))}
    >
      <SkeletonRows columns={columns} rows={rows} />
    </MaintenanceRows>
  );
}
