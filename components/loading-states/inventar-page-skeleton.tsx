'use client';

import { ShoppingCart } from 'lucide-react';
import type { ReactElement } from 'react';
import { useSearchParams } from 'next/navigation';

import {
  EMPLOYEE_INVENTORY,
  inventoryPrimary,
  InventoryResults,
  inventoryTabOf,
  ITEM_FILTERS,
  MOVEMENT_FILTERS,
  OFFICE_INVENTORY,
  ORDER_FILTERS,
  type InventoryTab,
} from '@/components/inventar/inventory-parts';
import { InventoryTabSkeleton, StockRowsSkeleton } from '@/components/inventar/inventory-tab-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListContentFrame, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { Section } from '@/components/shared/section';
import { BUTTON_VARIANTS } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { cn } from '@/lib/utils';

/** `/inventar` while it loads, in the shape the caller's role then gets. */
export function InventarPageSkeleton(): ReactElement {
  const { activeOrg } = useOrganization();
  return activeOrg && canDoOfficeWork(activeOrg.role) ? <OfficeSkeleton /> : <EmployeeSkeleton />;
}

/** The open tab's filters with its search or, for the orders, the way into a shop. */
function loadingTools(tab: InventoryTab) {
  const orders = tab === 'orders';
  const filters = Object.values(
    orders ? ORDER_FILTERS : tab === 'movements' ? MOVEMENT_FILTERS : ITEM_FILTERS,
  );
  return {
    ...(orders ? { shop: SHOP } : ({ search: { loading: true } } as const)),
    phoneFilter: <ListFilterSheet loading filters={filters} />,
    filters: <ListFilters loading filters={filters} />,
  } as const;
}

const SHOP = (
  <ButtonSkeleton variant="outline" buttonClassName="gap-2">
    <ShoppingCart />
    Im Shop bestellen
  </ButtonSkeleton>
);

const SUMMARY = <Skeleton className="my-0.5 h-4 w-56" />;

/** The rare actions: a button without a frame, so only its icon shows. */
const MENU = (
  <span className={cn(BUTTON_VARIANTS.size.icon, 'flex items-center justify-center')}>
    <Skeleton className="size-4" />
  </span>
);

/** The tab the address names, so nothing moves when its page arrives. */
function OfficeSkeleton(): ReactElement {
  const tab = inventoryTabOf(useSearchParams().get('tab'));
  return (
    <ListPageSkeleton {...OFFICE_INVENTORY} summary={SUMMARY} menu={MENU} primary={inventoryPrimary(tab)}>
      <InventoryResults
        tabs={{ loading: true }}
        {...loadingTools(tab)}
        results={{ kind: 'loading', skeleton: <InventoryTabSkeleton tab={tab} /> }}
      />
    </ListPageSkeleton>
  );
}

/** The first Lager; how many follow is unknown. */
function EmployeeSkeleton(): ReactElement {
  return (
    <ListPageSkeleton {...EMPLOYEE_INVENTORY}>
      <ListContentFrame
        results={{
          kind: 'ready',
          content: (
            <Section title="Lager" state={{ kind: 'loading', skeleton: <StockRowsSkeleton rows={7} /> }} />
          ),
        }}
      />
    </ListPageSkeleton>
  );
}
