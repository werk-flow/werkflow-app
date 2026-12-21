import { MoreHorizontal } from 'lucide-react';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { hiddenHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';

// Its own module, so the skeleton (which the organization switch overlay of
// every page loads) carries the columns and not the table's row code.
// One column definition for the loaded table and its skeleton.
export const PACKAGE_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'name',
    header: 'Leistungspaket',
    className: 'w-[280px]',
    skeleton: <Skeleton className="h-4 w-2/3" />,
  },
  { id: 'lines', header: 'Inhalt', skeleton: <Skeleton className="h-4 w-3/4" /> },
  { id: 'version', header: 'Fassung', className: 'w-[100px]', skeleton: <Skeleton className="h-4 w-8" /> },
  {
    id: 'actions',
    header: hiddenHeader('Aktionen'),
    className: 'w-14',
    skeleton: (
      <ButtonSkeleton variant="ghost" size="icon">
        <MoreHorizontal />
      </ButtonSkeleton>
    ),
  },
];
