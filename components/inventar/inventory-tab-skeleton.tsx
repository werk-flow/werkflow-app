import { Warehouse } from 'lucide-react';
import type { ReactElement } from 'react';

import { Section } from '@/components/shared/section';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList } from '@/components/ui/skeleton-table';
import {
  COUNT_STOCK,
  LocationsFrame,
  StockRow,
  TAB_CONTENT_CLASS,
  type InventoryTab,
} from './inventory-parts';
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

/** The articles of a Lager while they load. */
export function StockRowsSkeleton({ rows }: { rows: number }): ReactElement {
  return (
    <div className="divide-y">
      {Array.from({ length: rows }, (_, index) => (
        <StockRow
          key={index}
          skeleton
          name={<Skeleton className="my-0.5 h-4 w-2/3" />}
          quantity={<Skeleton className="my-1 h-3 w-20" />}
          action={
            <ButtonSkeleton variant="outline" size="sm">
              Umlagern
            </ButtonSkeleton>
          }
        />
      ))}
    </div>
  );
}

function LocationsSkeleton(): ReactElement {
  return (
    <LocationsFrame
      create={
        <ButtonSkeleton variant="outline">
          <Warehouse />
          Lager anlegen
        </ButtonSkeleton>
      }
    >
      {Array.from({ length: 4 }, (_, index) => (
        <Section
          key={index}
          title="Lager Werkstraße"
          icon={Warehouse}
          count={null}
          note="Lager"
          action={{ ...COUNT_STOCK, onClick: () => undefined }}
          state={{ kind: 'loading', skeleton: <StockRowsSkeleton rows={6} /> }}
        />
      ))}
    </LocationsFrame>
  );
}
