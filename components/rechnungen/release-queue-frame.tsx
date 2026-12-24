import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';

// Its own module, so the skeleton carries the page's frame and not the table's row code.

/** The page's head, the same while it loads. */
export const RELEASE_PAGE = {
  title: 'Freigabe',
  back: { label: 'Rechnungen', href: '/rechnungen' },
  summary: 'Vorgelegte Rechnungen: unauffällige gemeinsam, auffällige einzeln freigeben.',
};

/** The two groups, each with what the Admin does with it. */
export const UNREMARKABLE_GROUP = {
  title: 'Unauffällig',
  note: 'Nichts Ungewöhnliches: Du gibst sie gemeinsam frei.',
};
export const UNUSUAL_GROUP = {
  title: 'Auffällig',
  note: 'Öffne jede einzeln und gib sie frei oder mit einem Hinweis zurück.',
};

export function releaseLabel(batch: number, waiting: number): string {
  return batch < waiting ? `Die ältesten ${batch} freigeben` : `Alle unauffälligen freigeben (${batch})`;
}

export const RELEASE_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'client',
    header: 'Kunde',
    skeleton: (
      <>
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="mt-1 h-3 w-2/3" />
      </>
    ),
  },
  { id: 'kind', header: 'Art', className: 'w-44', skeleton: <Skeleton className="h-4 w-24" /> },
  {
    id: 'submitted',
    header: 'Vorgelegt',
    className: 'w-48',
    skeleton: (
      <>
        <Skeleton className="h-4 w-28" />
        <Skeleton className="mt-1 h-3 w-24" />
      </>
    ),
  },
  {
    id: 'gross',
    header: 'Brutto',
    className: 'w-36',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-20" />,
  },
];

export function ReleaseRowsSkeleton() {
  return (
    <>
      <ListPageRows composed>
        {[0, 1].map((row) => (
          <ListResultSkeleton
            key={row}
            status={<span className="h-5 w-16" />}
            subtitle="Auftrag"
            // Kind, name and time take two lines on a phone.
            meta={<span className="h-8" />}
          />
        ))}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={RELEASE_COLUMNS} />
          <TableBody>
            <SkeletonRows columns={RELEASE_COLUMNS} rows={2} interactive />
          </TableBody>
        </Table>
      </div>
    </>
  );
}
