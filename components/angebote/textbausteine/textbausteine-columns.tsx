import { MoreHorizontal } from 'lucide-react';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { hiddenHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';

// Its own module, so the skeleton (which the organization switch overlay of
// every page loads) carries the columns and not the table's row code.
// One column definition for the loaded table and its skeleton.
export const TEXT_BLOCK_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'name',
    header: 'Textbaustein',
    className: 'w-[260px]',
    skeleton: <Skeleton className="h-4 w-2/3" />,
  },
  { id: 'kind', header: 'Für', className: 'w-[140px]', skeleton: <Skeleton className="h-4 w-20" /> },
  { id: 'body', header: 'Text', skeleton: <Skeleton className="h-4 w-3/4" /> },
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
