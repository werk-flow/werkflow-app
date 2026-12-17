'use client';

import type { ReactElement } from 'react';

import {
  EMPLOYEE_INVENTORY_SUBTITLE,
  EmployeePlaceFrame,
  INVENTORY_BUTTONS,
  inventoryCounts,
  InventoryFilterFrame,
  InventoryTabRow,
  InventoryTabStrip,
} from '@/components/inventar/inventory-parts';
import { InventorySummaryTiles } from '@/components/inventar/inventory-summary-tiles';
import { INVENTORY_ITEM_COLUMNS } from '@/components/inventar/inventory-table-columns';
import { useOrganization } from '@/components/organization/organization-context';
import { ListPaginationSkeleton } from '@/components/shared/list-pagination';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { SkeletonList, SkeletonTable } from '@/components/ui/skeleton-table';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

/** `/inventar` while it loads, in the shape the caller's role then gets. */
export function InventarPageSkeleton(): ReactElement {
  const { activeOrg } = useOrganization();
  return activeOrg && canDoOfficeWork(activeOrg.role) ? <OfficeSkeleton /> : <EmployeeSkeleton />;
}

const FILTER = <Skeleton className="h-9 w-full" />;

/** Every article, the tab the page opens with. */
function OfficeSkeleton(): ReactElement {
  return (
    <PageShell>
      <PageHeader
        title="Inventar"
        subtitle={
          <span {...skeletonProps()}>
            <span className="invisible">{inventoryCounts(10, 2, 10)}</span>
          </span>
        }
        actions={Object.entries(INVENTORY_BUTTONS).map(([name, content]) => (
          <ButtonSkeleton key={name} variant={name === 'item' ? 'default' : 'outline'}>
            {content}
          </ButtonSkeleton>
        ))}
      />
      <PageBody>
        <InventorySummaryTiles />
        <div>
          <Tabs value="all" className="mt-4">
            <InventoryTabRow
              tabs={
                <Skeleton className="flex w-fit max-w-full">
                  <div className="invisible min-w-0">
                    <InventoryTabStrip />
                  </div>
                </Skeleton>
              }
              filters={
                <InventoryFilterFrame search={FILTER} type={FILTER} stock={FILTER} location={FILTER} />
              }
            />
            <TabsContent value="all" className="mt-4">
              <SkeletonList className="md:hidden">
                <div className="min-w-0 flex-1 space-y-1">
                  <Skeleton className="my-0.5 h-4 w-2/3" />
                  <Skeleton className="my-0.5 h-3 w-1/2" />
                  <Skeleton className="my-0.5 h-3 w-3/4" />
                </div>
                <Skeleton className="size-8" />
              </SkeletonList>
              <SkeletonTable
                columns={INVENTORY_ITEM_COLUMNS}
                className="hidden overflow-hidden bg-card md:block"
              />
            </TabsContent>
          </Tabs>
          <ListPaginationSkeleton />
        </div>
      </PageBody>
    </PageShell>
  );
}

function EmployeeSkeleton(): ReactElement {
  return (
    <PageShell>
      <PageHeader title="Inventar" subtitle={EMPLOYEE_INVENTORY_SUBTITLE} />
      <PageBody className="space-y-4">
        <EmployeePlaceFrame name={<Skeleton className="h-6 w-40 max-w-full" />}>
          <SkeletonList className="divide-y space-y-0">
            <div className="min-w-0 flex-1">
              <Skeleton className="my-1 h-4 w-2/3" />
              <Skeleton className="my-0.5 h-4 w-20" />
            </div>
            <ButtonSkeleton variant="outline" size="sm">
              Umlagern
            </ButtonSkeleton>
          </SkeletonList>
          <ListPaginationSkeleton />
        </EmployeePlaceFrame>
      </PageBody>
    </PageShell>
  );
}
