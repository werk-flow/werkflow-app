'use client';

import type { ReactElement } from 'react';
import { useSearchParams } from 'next/navigation';

import {
  EMPLOYEE_INVENTORY,
  EmployeeStockRow,
  hasOwnFilters,
  inventoryPrimary,
  InventoryResults,
  inventoryTabOf,
  ITEM_FILTERS,
  OFFICE_INVENTORY,
} from '@/components/inventar/inventory-parts';
import { InventoryTabSkeleton } from '@/components/inventar/inventory-tab-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { ListFiltersSkeleton, ListFilterSheetSkeleton } from '@/components/shared/list-filter-buttons';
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

const FILTERS = Object.values(ITEM_FILTERS);
const ITEM_TOOLS = {
  search: { loading: true },
  phoneFilter: <ListFilterSheetSkeleton />,
  filters: <ListFiltersSkeleton filters={FILTERS} />,
} as const;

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
        {...(!hasOwnFilters(tab) && ITEM_TOOLS)}
        results={{ kind: 'loading', skeleton: <InventoryTabSkeleton tab={tab} /> }}
      />
    </ListPageSkeleton>
  );
}

const STOCK_ROWS = (
  <div className="divide-y">
    {Array.from({ length: 7 }, (_, index) => (
      <EmployeeStockRow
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

/** The first Lager; how many follow is unknown. */
function EmployeeSkeleton(): ReactElement {
  return (
    <ListPageSkeleton {...EMPLOYEE_INVENTORY}>
      <ListContentFrame
        results={{
          kind: 'ready',
          content: <Section title="Lager" state={{ kind: 'loading', skeleton: STOCK_ROWS }} />,
        }}
      />
    </ListPageSkeleton>
  );
}
