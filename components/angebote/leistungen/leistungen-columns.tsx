import { Skeleton } from '@/components/ui/skeleton';
import { hiddenHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';

// Their own module, so the skeleton (which the organization switch loads) carries the columns and not
// the rows' code.
export const LEISTUNG_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'name',
    header: 'Leistung',
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-24" />
      </div>
    ),
  },
  { id: 'kind', header: 'Art', skeleton: <Skeleton className="h-4 w-20" /> },
  {
    id: 'price',
    header: 'Verkaufspreis',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-24" />,
  },
  { id: 'cost', header: 'Kostensatz', numeric: true, skeleton: <Skeleton className="ml-auto h-4 w-20" /> },
  { id: 'tax', header: 'MwSt.', className: 'w-20', skeleton: <Skeleton className="h-4 w-10" /> },
  {
    id: 'actions',
    header: hiddenHeader('Aktionen'),
    className: 'w-28',
    skeleton: (
      <div className="flex justify-end gap-1">
        <Skeleton className="size-8" />
        <Skeleton className="size-8" />
      </div>
    ),
  },
];
