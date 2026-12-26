import { CircleDashed, UserRound } from 'lucide-react';

import { Skeleton } from '@/components/ui/skeleton';
import type { SkeletonColumn } from '@/components/ui/skeleton-table';

// The frame the loaded list and its skeleton share, without the rows' and the pickers' code.

export const OFFER_FILTERS = {
  status: { label: 'Status', icon: CircleDashed },
  client: { label: 'Kunde', icon: UserRound },
} as const;

/** A filter that narrows nothing. */
export const UNFILTERED = 'Alle';

export const OFFER_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'offer',
    header: 'Angebot',
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-24" />
      </div>
    ),
  },
  { id: 'client', header: 'Kunde', skeleton: <Skeleton className="h-4 w-32" /> },
  { id: 'status', header: 'Status', className: 'w-[130px]', skeleton: <Skeleton className="h-5 w-16" /> },
  { id: 'valid', header: 'Gültig bis', className: 'w-[120px]', skeleton: <Skeleton className="h-4 w-20" /> },
];
