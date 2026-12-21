import { RefreshCw } from 'lucide-react';
import { ListToolbar } from '@/components/shared/list-toolbar';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList, SkeletonTable, type SkeletonColumn } from '@/components/ui/skeleton-table';

/**
 * A searchable list's toolbar, count and rows. Loaded rows open their record,
 * so skeleton rows hover too.
 */
export function SearchableListSkeleton({
  label,
  columns,
  filters = ['filter'],
}: {
  /** What loads, for a screen reader: „Angebote werden geladen.“ */
  label: string;
  columns: readonly SkeletonColumn[];
  /** One name per filter in the list's toolbar. */
  filters?: readonly string[];
}) {
  return (
    <>
      <ListToolbar
        filters={filters.map((filter) => (
          <Skeleton key={filter} className="h-8 w-full sm:w-48" />
        ))}
        search={
          <>
            <Skeleton className="h-8 min-w-0 flex-1 sm:max-w-xs" />
            <ButtonSkeleton variant="ghost" size="icon">
              <RefreshCw />
            </ButtonSkeleton>
          </>
        }
        count={
          <>
            <span role="status" className="sr-only">
              {label}
            </span>
            <Skeleton className="h-4 w-24" />
          </>
        }
      />
      <SkeletonList interactive className="md:hidden" />
      <SkeletonTable columns={columns} interactive className="hidden md:block" />
    </>
  );
}
