'use client';

import type { ReactElement } from 'react';
import { useSearchParams } from 'next/navigation';

import {
  EMPLOYEE_INVENTORY,
  inventoryPrimary,
  InventoryResults,
  inventoryTabOf,
  ITEM_FILTERS,
  OFFICE_INVENTORY,
} from '@/components/inventar/inventory-parts';
import { ORDER_FILTERS, OrderTools } from '@/components/inventar/order-list-skeleton';
import { MOVEMENT_FILTERS } from '@/components/inventar/inventory-movement-columns';
import { InventoryTabSkeleton, StockRowsSkeleton } from '@/components/inventar/inventory-tab-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { ListFiltersSkeleton, ListFilterSheetSkeleton } from '@/components/shared/list-filter-buttons';
import { ListContentFrame, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { Section } from '@/components/shared/section';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

/** `/inventar` while it loads, in the shape the caller's role then gets. */
export function InventarPageSkeleton(): ReactElement {
  const { activeOrg } = useOrganization();
  return activeOrg && canDoOfficeWork(activeOrg.role) ? <OfficeSkeleton /> : <EmployeeSkeleton />;
}

const FILTERS = Object.values(ITEM_FILTERS);
const ITEM_TOOLS = {
  search: { loading: true },
  phoneFilter: <ListFilterSheetSkeleton />,
  filters: <ListFiltersSkeleton filters={FILTERS} />,
} as const;

const historyFilters = Object.values(MOVEMENT_FILTERS);
const HISTORY_TOOLS = {
  search: { loading: true },
  phoneFilter: <ListFilterSheetSkeleton />,
  filters: <ListFiltersSkeleton filters={historyFilters} />,
} as const;

const orderFilters = Object.values(ORDER_FILTERS);
const ORDER_TOOLS = {
  filters: (
    <OrderTools
      phone={<ListFilterSheetSkeleton />}
      desktop={<ListFiltersSkeleton filters={orderFilters} />}
    />
  ),
};

/** The tab the address names, so nothing moves when its page arrives. */
function OfficeSkeleton(): ReactElement {
  const tab = inventoryTabOf(useSearchParams().get('tab'));
  const tools = tab === 'orders' ? ORDER_TOOLS : tab === 'movements' ? HISTORY_TOOLS : ITEM_TOOLS;
  return (
    <ListPageSkeleton
      title={OFFICE_INVENTORY.title}
      summary={null}
      menu={<IconButtonSkeleton />}
      primary={inventoryPrimary(tab)}
    >
      <InventoryResults
        loadingTab={tab}
        tabs={{ loading: true }}
        filters={tools.filters}
        search={'search' in tools ? tools.search : undefined}
        phoneFilter={'phoneFilter' in tools && tools.phoneFilter}
        results={{ kind: 'loading', skeleton: <InventoryTabSkeleton tab={tab} /> }}
      />
    </ListPageSkeleton>
  );
}

/** The first Lager; how many follow is unknown. */
function EmployeeSkeleton(): ReactElement {
  return (
    <ListPageSkeleton title={EMPLOYEE_INVENTORY.title} summary={EMPLOYEE_INVENTORY.summary}>
      <ListContentFrame
        results={{
          kind: 'ready',
          content: (
            <Section
              title={EMPLOYEE_INVENTORY.title}
              count={null}
              state={{ kind: 'loading', skeleton: <StockRowsSkeleton rows={7} /> }}
            />
          ),
        }}
      />
    </ListPageSkeleton>
  );
}
