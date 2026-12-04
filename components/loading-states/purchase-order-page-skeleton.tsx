import { PURCHASE_ORDER_LINE_COLUMNS } from '@/components/inventar/order-columns';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList, SkeletonTable } from '@/components/ui/skeleton-table';

export const PURCHASE_ORDER_BREADCRUMBS = [{ label: 'Bestellungen', href: '/inventar?tab=orders' }];

// Mirrors `PurchaseOrderDetailView`: the title with its state and action, the
// facts, then the lines as cards on a phone and a table from the tablet on.
export function PurchaseOrderContentSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Skeleton className="h-6 w-56 max-w-full" />
            <Skeleton className="h-[22px] w-16 rounded-md" />
          </div>
          <Skeleton className="h-9 w-28" />
        </div>
        <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="contents">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-5 w-48 max-w-full" />
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-3">
        <Skeleton className="h-6 w-28" />
        <SkeletonList count={4} className="md:hidden" />
        <SkeletonTable columns={PURCHASE_ORDER_LINE_COLUMNS} rows={4} className="hidden md:block" />
      </div>
    </div>
  );
}

export function PurchaseOrderPageSkeleton() {
  return (
    <PageShell>
      <PageHeader title="Bestellung" breadcrumbs={PURCHASE_ORDER_BREADCRUMBS} />
      <PageBody>
        <PurchaseOrderContentSkeleton />
      </PageBody>
    </PageShell>
  );
}
