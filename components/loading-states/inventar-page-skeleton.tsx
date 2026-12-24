'use client';

import type { ReactElement } from 'react';

import {
  CREATE_ITEM,
  EMPLOYEE_INVENTORY,
  EmployeeStockRow,
  InventoryResults,
  ITEM_FILTERS,
  OFFICE_INVENTORY,
} from '@/components/inventar/inventory-parts';
import { InventoryItemsSkeleton } from '@/components/inventar/inventory-table-columns';
import { useOrganization } from '@/components/organization/organization-context';
import { ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListContentFrame, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { Section } from '@/components/shared/section';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

/** `/inventar` while it loads, in the shape the caller's role then gets. */
export function InventarPageSkeleton(): ReactElement {
  const { activeOrg } = useOrganization();
  return activeOrg && canDoOfficeWork(activeOrg.role) ? <OfficeSkeleton /> : <EmployeeSkeleton />;
}

const FILTERS = Object.values(ITEM_FILTERS);

/** Every article, the tab the page opens with. */
function OfficeSkeleton(): ReactElement {
  return (
    <ListPageSkeleton
      {...OFFICE_INVENTORY}
      summary={null}
      menu={<IconButtonSkeleton />}
      primary={CREATE_ITEM}
    >
      <InventoryResults
        tabs={{ loading: true }}
        search={{ loading: true }}
        phoneFilter={<ListFilterSheet loading filters={FILTERS} />}
        filters={<ListFilters loading filters={FILTERS} />}
        results={{ kind: 'loading', skeleton: <InventoryItemsSkeleton /> }}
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
