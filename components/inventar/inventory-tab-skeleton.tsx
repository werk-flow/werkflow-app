import { Warehouse } from 'lucide-react';
import type { ReactElement } from 'react';

import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList } from '@/components/ui/skeleton-table';
import { TAB_CONTENT_CLASS, type InventoryTab } from './inventory-parts';
import { InventoryItemsSkeleton } from './inventory-table-columns';
import { PurchaseOrderListSkeleton } from './order-list-skeleton';

/** The movements while they load: the filter row, then the entries. */
export function InventoryMovementsSkeleton(): ReactElement {
  return (
    <div className="space-y-4">
      <Skeleton className="h-9 w-full" />
      <SkeletonList count={6} />
    </div>
  );
}

/** What the open tab lists, while the page loads. */
export function InventoryTabSkeleton({ tab }: { tab: InventoryTab }): ReactElement {
  if (tab === 'all' || tab === 'planned') return <InventoryItemsSkeleton />;
  return (
    <div className={TAB_CONTENT_CLASS}>
      {tab === 'locations' && <LocationsSkeleton />}
      {tab === 'movements' && <InventoryMovementsSkeleton />}
      {tab === 'orders' && <PurchaseOrderListSkeleton />}
    </div>
  );
}

function LocationsSkeleton(): ReactElement {
  return (
    <div className="space-y-4">
      <div className="flex md:justify-end">
        <ButtonSkeleton variant="outline">
          <Warehouse />
          Lager anlegen
        </ButtonSkeleton>
      </div>
      <SkeletonList count={4} className="grid gap-4 space-y-0 xl:grid-cols-2">
        <div className="min-w-0 flex-1 space-y-4">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </SkeletonList>
    </div>
  );
}
