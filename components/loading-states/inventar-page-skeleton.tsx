'use client';

import type { ReactElement } from 'react';

import {
  EMPLOYEE_INVENTORY_SUBTITLE,
  EmployeePlaceFrame,
  INVENTORY_BUTTONS,
  INVENTORY_TAB_LABELS,
  inventoryCounts,
  InventoryFilterFrame,
  InventoryTabRow,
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
        actions={Object.entries(INVENTORY_BUTTONS)
          // The build knows whether this deployment offers the button (next.config.ts).
          .filter(([name]) => name !== 'prices' || process.env.WERKFLOW_WHOLESALER_PRICES === 'offered')
          .map(([name, content]) => (
            <ButtonSkeleton key={name} variant={name === 'item' ? 'default' : 'outline'}>
              {content}
            </ButtonSkeleton>
          ))}
      />
      <PageBody>
        <InventorySummaryTiles />
        <div>
          {/* The boxes of `Tabs` and its open `TabsContent`; the real ones would add their code to this screen. */}
          <div className="mt-4 flex flex-col gap-2">
            <InventoryTabRow
              tabs={
                <Skeleton className="flex h-9 w-fit max-w-full gap-0.5 overflow-hidden p-0.5 text-sm font-medium whitespace-nowrap">
                  {Object.values(INVENTORY_TAB_LABELS).map((label) => (
                    <span key={label} className="invisible px-3">
                      {label}
                    </span>
                  ))}
                </Skeleton>
              }
              filters={
                <InventoryFilterFrame search={FILTER} type={FILTER} stock={FILTER} location={FILTER} />
              }
            />
            <div className="mt-4">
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
            </div>
          </div>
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
