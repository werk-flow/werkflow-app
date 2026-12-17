import type { ReactElement, ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * The block above a searchable list: its filters, its search with the refresh, and the count line.
 * The list and its skeleton fill the same slots, so a new arrangement here moves both. One filter
 * stands beside the search from `sm`, two need the width of `lg`.
 */
export function ListToolbar({
  filters,
  search,
  count,
  children,
}: {
  filters: readonly ReactElement[];
  search: ReactNode;
  count: ReactNode;
  /** A notice below the count line. */
  children?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-col gap-3">
      <div
        className={cn(
          'flex flex-col gap-3',
          filters.length > 1
            ? 'lg:flex-row lg:items-center lg:justify-between'
            : 'sm:flex-row sm:items-center sm:justify-between',
        )}
      >
        <div className="flex flex-col gap-3 sm:flex-row">{filters}</div>
        <div className="flex min-w-0 items-center gap-2 sm:flex-1 sm:justify-end">{search}</div>
      </div>
      <div className="flex min-h-5 flex-wrap items-center gap-2 text-sm text-muted-foreground">{count}</div>
      {children}
    </div>
  );
}
