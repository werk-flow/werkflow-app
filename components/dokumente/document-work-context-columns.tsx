import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListResultRow } from '@/components/shared/list-rows';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ColumnsTableHeader,
  hiddenHeader,
  SkeletonRows,
  type SkeletonColumn,
} from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { DOCUMENT_COLUMNS, DOCUMENT_TABLE_CLASS } from './document-library-columns';

const SHARED_COLUMNS = new Set(['date', 'size', 'type', 'actions']);

// The library's own columns, so nothing moves between the tabs. The chevron takes the place of the
// checkbox: nothing is selected here. The uploader and the links have no column, because a record has
// neither, and closed records are what the view opens with.
export const WORK_CONTEXT_COLUMNS: readonly SkeletonColumn[] = [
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

/** The view's loading frame: closed records, from the same parts as the loaded ones. */
export function WorkContextSkeleton() {
  return (
    <>
      <div className="hidden md:block">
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
            leading={<IconButtonSkeleton className="-ml-3" />}
            subtitle=" "
            meta={'\u00a0'}
            actions
          />
        ))}
      </div>
    </>
  );
}
