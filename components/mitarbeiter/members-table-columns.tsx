import { ListResultRow } from '@/components/shared/list-rows';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ColumnsTableHeader,
  hiddenHeader,
  SkeletonRows,
  type SkeletonColumn,
} from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';

// The status skeletons double as their loading state in the live rows.
export const STATUS_SKELETON = <Skeleton className="h-[22px] w-24" />;
export const PROGRESS_SKELETON = (
  <div className="flex items-center gap-2">
    <Skeleton className="h-1 w-14" />
    <Skeleton className="h-4 w-8" />
  </div>
);

// One column definition for the loaded table and its skeleton (design canon).
const MEMBER_COLUMNS: readonly SkeletonColumn[] = [
  // Takes the room the other columns leave and cuts long text.
  {
    id: 'name',
    header: 'Name',
    className: 'min-w-56 max-w-0',
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="h-3.5 w-2/3" />
        <Skeleton className="h-3 w-3/4" />
      </div>
    ),
  },
  { id: 'role', header: 'Rolle', className: 'w-32', skeleton: <Skeleton className="h-[22px] w-20" /> },
  { id: 'status', header: 'Status', className: 'w-52', skeleton: STATUS_SKELETON },
  // The minimum keeps a narrow table scrolling instead of breaking the day's reason inside words.
  { id: 'progress', header: 'Tagesfortschritt', className: 'w-48 min-w-48', skeleton: PROGRESS_SKELETON },
  { id: 'joined', header: 'Beigetreten', className: 'w-28', skeleton: <Skeleton className="h-4 w-20" /> },
];

const MEMBER_ACTIONS_COLUMN: SkeletonColumn = {
  id: 'actions',
  action: true,
  header: hiddenHeader('Aktionen'),
  skeleton: (
    <div className="ml-auto flex size-9 items-center justify-center">
      <Skeleton className="size-4" />
    </div>
  ),
};

export function memberColumns(showActions: boolean): readonly SkeletonColumn[] {
  return showActions ? [...MEMBER_COLUMNS, MEMBER_ACTIONS_COLUMN] : MEMBER_COLUMNS;
}

// Here, not beside the table: the route skeleton loads with the app shell, so it
// must not pull the live table, its menus and dialogs into every page.
/** Same frame as the loaded list; rows hover because loaded rows navigate. */
export function MembersTableSkeleton({ count, showActions }: { count: number; showActions: boolean }) {
  return (
    <>
      <div className="divide-y md:hidden">
        {Array.from({ length: count }, (_, index) => (
          <ListResultRow
            key={index}
            loading
            title=""
            status={STATUS_SKELETON}
            subtitle="E-Mail"
            meta="Beigetreten"
            link={{ href: '#' }}
            actions={showActions}
          />
        ))}
      </div>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={memberColumns(showActions)} />
          <TableBody>
            <SkeletonRows columns={memberColumns(showActions)} rows={count} interactive />
          </TableBody>
        </Table>
      </div>
    </>
  );
}
