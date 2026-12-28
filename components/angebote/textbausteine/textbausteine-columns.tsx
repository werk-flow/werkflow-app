import { FileText } from 'lucide-react';

import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { hiddenHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';

// Their own module, so the skeleton (which the organization switch loads) carries the columns and not
// the rows' code.

export const KIND_FILTER = { label: 'Verwendung', icon: FileText } as const;

export const TEXT_BLOCK_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'name',
    header: 'Textbaustein',
    className: 'w-1/3',
    skeleton: <Skeleton className="h-4 w-2/3" />,
  },
  {
    id: 'kind',
    header: KIND_FILTER.label,
    className: 'w-32',
    skeleton: <Skeleton className="h-4 w-20" />,
  },
  {
    id: 'body',
    header: 'Text',
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    ),
  },
  {
    id: 'actions',
    header: hiddenHeader('Aktionen'),
    className: 'w-14',
    skeleton: <IconButtonSkeleton />,
  },
];
