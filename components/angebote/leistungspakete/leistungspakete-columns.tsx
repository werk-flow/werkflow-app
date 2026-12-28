import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { hiddenHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';

// Their own module, so the skeleton (which the organization switch loads) carries the columns and not
// the rows' code.
export const PACKAGE_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'name',
    header: 'Leistungspaket',
    className: 'w-2/5',
    skeleton: <Skeleton className="h-4 w-2/3" />,
  },
  {
    id: 'lines',
    header: 'Inhalt',
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    ),
  },
  { id: 'version', header: 'Fassung', className: 'w-24', skeleton: <Skeleton className="h-4 w-8" /> },
  {
    id: 'actions',
    header: hiddenHeader('Aktionen'),
    className: 'w-14',
    skeleton: <IconButtonSkeleton />,
  },
];
