import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { HistoryLayout } from './entry-history-read';

// The page's loading view draws these rows before the history's own code arrives, so this file imports
// none of that code and no control: what it imports loads with every page that can lead here.

// Entry rows do nothing on click, so neither they nor their skeletons hover.
const ENTRY_HISTORY_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'employee', header: 'Mitarbeiter', skeleton: <Skeleton className="h-4 w-32" /> },
  { id: 'type', header: 'Typ', skeleton: <Skeleton className="h-4 w-20" /> },
  { id: 'timestamp', header: 'Zeitstempel', skeleton: <Skeleton className="h-4 w-32" /> },
  { id: 'status', header: 'Status', skeleton: <Skeleton className="h-5 w-20 rounded-full" /> },
  { id: 'manual', header: 'Manuell', skeleton: <Skeleton className="h-4 w-8" /> },
  { id: 'reviewedAt', header: 'Bearbeitet am', skeleton: <Skeleton className="h-4 w-32" /> },
  {
    id: 'actions',
    header: 'Aktionen',
    className: 'text-right',
    skeleton: <Skeleton className="ml-auto h-8 w-28" />,
  },
];

export function EntryHistoryHeaderRow() {
  return (
    <TableRow>
      {ENTRY_HISTORY_COLUMNS.map((column) => (
        <TableHead key={column.id} className={column.className}>
          {column.header}
        </TableHead>
      ))}
    </TableRow>
  );
}

/** The activities layout shows its rows as cards at every width, so its skeleton does too. */
export function EntryHistorySkeleton({ layout }: { layout: HistoryLayout }) {
  return (
    <>
      <SkeletonList count={5} className={layout === 'entries' ? 'md:hidden' : ''}>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-40" />
        </div>
      </SkeletonList>
      {layout === 'entries' ? (
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <EntryHistoryHeaderRow />
            </TableHeader>
            <TableBody>
              <SkeletonRows columns={ENTRY_HISTORY_COLUMNS} rows={5} />
            </TableBody>
          </Table>
        </div>
      ) : null}
    </>
  );
}
