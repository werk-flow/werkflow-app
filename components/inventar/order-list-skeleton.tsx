import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList, SkeletonTable } from '@/components/ui/skeleton-table';
import { PURCHASE_ORDER_COLUMNS } from './order-columns';

/** The orders tab while its view loads: the filter row, then cards on a phone and the table from the tablet on. */
export function PurchaseOrderListSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-9 w-full" />
      <SkeletonList count={6} className="md:hidden" />
      <SkeletonTable columns={PURCHASE_ORDER_COLUMNS} rows={6} className="hidden md:block" />
    </div>
  );
}
