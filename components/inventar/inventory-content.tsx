'use client';

import dynamic from 'next/dynamic';
import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList } from '@/components/ui/skeleton-table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { ListPagination } from '@/components/shared/list-pagination';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RoleName } from '@/components/sidebar/role-name';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { RealtimeTable } from '@/lib/realtime/tables';
import type { IdsWaitingBaskets } from '@/lib/ids/basket-schemas';
import type { PurchaseOrderPage } from '@/lib/inventory/order-schemas';
import type {
  InventoryLocation,
  InventoryMovementPage,
  InventoryOverview,
  InventoryOverviewItem,
} from '@/lib/inventory/types';
import { InventoryDialogs } from './inventory-dialogs';
import { IdsShopAction } from './ids-shop-action';
import { InventoryFilterBar } from './inventory-filter-bar';
import { InventoryItemsTab } from './inventory-item-table';
import { LocationsView } from './inventory-locations-view';
import { INVENTORY_BUTTONS, inventoryCounts, InventoryTabRow, INVENTORY_TAB_LABELS } from './inventory-parts';
import { OmdRefreshAction } from './omd-refresh-action';
import { PurchaseOrderListSkeleton } from './order-list-skeleton';
import { InventorySummaryTiles } from './inventory-summary-tiles';
import { useInventoryEditing } from './use-inventory-editing';
import { useInventoryFilters } from './use-inventory-filters';

// The history's code (date range, people, links, retry) loads only when its tab
// opens, so the office's other tabs and every other page carry none of it.
const PurchaseOrderListView = dynamic(
  () => import('./order-list-view').then((mod) => mod.PurchaseOrderListView),
  { loading: () => <PurchaseOrderListSkeleton /> },
);
// Only the office opens it, and only from the orders tab.
const PurchaseOrderCreateDialog = lazyDialog(() =>
  import('./order-create-dialog').then((mod) => mod.PurchaseOrderCreateDialog),
);

const InventoryMovementsView = dynamic(
  () => import('./inventory-movements-view').then((mod) => mod.InventoryMovementsView),
  {
    loading: () => (
      <div className="space-y-4">
        <Skeleton className="h-9 w-full" />
        <SkeletonList count={6} />
      </div>
    ),
  },
);

/** The orders tab's page (null on every other tab) and its „Bestellung anlegen“. */
type OrdersTabState = {
  orders: PurchaseOrderPage | null;
  /** The received IDS baskets waiting above the orders; null on every other tab. */
  waitingBaskets: IdsWaitingBaskets | null;
  onCreate: () => void;
  /** The create dialog's module is still downloading. */
  createPending: boolean;
};

/** The tables whose changes refresh the office's `/inventar`. */
const OFFICE_INVENTORY_TABLES: readonly RealtimeTable[] = [
  'inventory_categories',
  'inventory_locations',
  'inventory_suppliers',
  'inventory_items',
  'inventory_item_barcodes',
  'inventory_stock_levels',
  'inventory_import_batches',
  'job_material_lines',
  'inventory_movements',
  'inventory_asset_instances',
  // Orders are server-only; their writes and work cancellations (#849) touch the organization's signal row.
  'inventory_page_signals',
];

type InventoryContentProps = {
  overview: InventoryOverview;
  /** The movement history's page; null on every other tab. */
  history: InventoryMovementPage | null;
  /** The orders' page; null on every other tab. */
  orders: PurchaseOrderPage | null;
  /** The received IDS baskets waiting for the office; null on every other tab. */
  waitingBaskets: IdsWaitingBaskets | null;
};

/** The articles of the open page, in the page's order. */
function usePageItems({ items, page }: InventoryOverview): InventoryOverviewItem[] {
  return useMemo(() => {
    const byId = new Map(items.map((item) => [item.id, item]));
    return page.ids.flatMap((id) => {
      const item = byId.get(id);
      return item ? [item] : [];
    });
  }, [items, page.ids]);
}

export function InventoryContent({ overview, history, orders, waitingBaskets }: InventoryContentProps) {
  const navigation = useListNavigation();
  const query = overview.page.query;
  const filters = useInventoryFilters(query, navigation);
  const editing = useInventoryEditing(overview);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [wholesalerImportOpen, setWholesalerImportOpen] = useState(false);
  const [orderDialogOpen, setOrderDialogOpen] = useState(false);
  // The dialog's module downloads on the first open; its button shows it is pending meanwhile.
  const orderDialogWaiting = PurchaseOrderCreateDialog.useWaiting(orderDialogOpen);

  useRealtimeRouterRefresh({ tables: OFFICE_INVENTORY_TABLES });

  const pageItems = usePageItems(overview);

  return (
    <PageShell>
      <PageHeader
        title={<RoleName href="/inventar" />}
        subtitle={inventoryCounts(
          overview.summary.totalItems,
          overview.locations.length,
          overview.summary.plannedItems,
        )}
        actions={
          <InventoryHeaderActions
            onImport={() => setImportDialogOpen(true)}
            onWholesalerImport={() => setWholesalerImportOpen(true)}
            suppliers={overview.suppliers}
            omdOffered={overview.omdOffered}
            onCreateLocation={editing.location.openCreate}
            onCreateItem={editing.item.openCreate}
            createItemIsPrimary={query.tab !== 'orders'}
          />
        }
      />

      <PageBody>
        <InventorySummaryTiles summary={overview.summary} />

        {/* The open tab with its count: both move with the number of rows. */}
        <div>
          <InventoryTabs
            overview={overview}
            history={history}
            ordersTab={{
              orders,
              waitingBaskets,
              onCreate: () => setOrderDialogOpen(true),
              createPending: orderDialogWaiting,
            }}
            navigation={navigation}
            filters={filters}
            editing={editing}
            filteredItems={pageItems}
            plannedItems={pageItems}
          />
          {query.tab !== 'movements' && query.tab !== 'orders' && (
            <ListPagination
              page={query.page}
              total={query.tab === 'locations' ? overview.locations.length : overview.page.total}
              pageSize={query.tab === 'locations' ? 12 : 50}
              busy={navigation.busy}
              label={query.tab === 'locations' ? 'Lagerseiten' : 'Artikelseiten'}
              onPageChange={(page) => navigation.navigate({ page })}
            />
          )}
        </div>
      </PageBody>

      <InventoryDialogs
        overview={overview}
        editing={editing}
        importDialogOpen={importDialogOpen}
        setImportDialogOpen={setImportDialogOpen}
        wholesalerImportOpen={wholesalerImportOpen}
        setWholesalerImportOpen={setWholesalerImportOpen}
      />
      <PurchaseOrderCreateDialog.Dialog
        open={orderDialogOpen}
        onOpenChange={setOrderDialogOpen}
        suppliers={overview.suppliers}
        locations={overview.locations}
      />
    </PageShell>
  );
}

function InventoryHeaderActions({
  onImport,
  onWholesalerImport,
  suppliers,
  omdOffered,
  onCreateLocation,
  onCreateItem,
  createItemIsPrimary,
}: {
  onImport: () => void;
  onWholesalerImport: () => void;
  suppliers: InventoryOverview['suppliers'];
  omdOffered: boolean;
  onCreateLocation: () => void;
  onCreateItem: () => void;
  /** „Bestellungen“ has its own primary, „Bestellung anlegen“. */
  createItemIsPrimary: boolean;
}) {
  return (
    <>
      <Button variant="outline" className="gap-2" onClick={onImport}>
        {INVENTORY_BUTTONS.csvImport}
      </Button>
      <Button variant="outline" className="gap-2" onClick={onWholesalerImport}>
        {INVENTORY_BUTTONS.wholesalerImport}
      </Button>
      {omdOffered && <OmdRefreshAction suppliers={suppliers} />}
      <Button variant="outline" className="gap-2" onClick={onCreateLocation}>
        {INVENTORY_BUTTONS.location}
      </Button>
      <Button variant={createItemIsPrimary ? 'default' : 'outline'} className="gap-2" onClick={onCreateItem}>
        {INVENTORY_BUTTONS.item}
      </Button>
    </>
  );
}

/** The five tabs with the filter bar; the URL holds the open tab. */
function InventoryTabs({
  overview,
  history,
  ordersTab,
  navigation,
  filters,
  editing,
  filteredItems,
  plannedItems,
}: {
  overview: InventoryOverview;
  history: InventoryMovementPage | null;
  ordersTab: OrdersTabState;
  navigation: ReturnType<typeof useListNavigation>;
  filters: ReturnType<typeof useInventoryFilters>;
  editing: ReturnType<typeof useInventoryEditing>;
  filteredItems: InventoryOverviewItem[];
  plannedItems: InventoryOverviewItem[];
}) {
  return (
    <Tabs
      value={overview.page.query.tab}
      onValueChange={(tab) => navigation.navigate({ tab, page: 1 })}
      className="mt-4"
    >
      <InventoryTabList tab={overview.page.query.tab} filters={filters} locations={overview.locations} />

      <TabsContent value="all" className="mt-4" aria-busy={navigation.busy} inert={navigation.busy}>
        <InventoryItemsTab
          list="all"
          items={filteredItems}
          locations={overview.locations}
          filters={filters}
          editing={editing}
        />
      </TabsContent>

      <TabsContent value="locations" className="mt-4" aria-busy={navigation.busy} inert={navigation.busy}>
        <LocationsView
          locations={overview.locations.filter((location) => overview.page.locationIds.includes(location.id))}
          items={overview.items}
          itemCounts={overview.page.locationCounts}
          pendingDraft={editing.location.pendingDraft}
          transferLocations={overview.locations}
          onCreate={editing.location.openCreate}
        />
      </TabsContent>

      <TabsContent value="planned" className="mt-4" aria-busy={navigation.busy} inert={navigation.busy}>
        <InventoryItemsTab
          list="planned"
          items={plannedItems}
          locations={overview.locations}
          filters={filters}
          editing={editing}
        />
      </TabsContent>

      <TabsContent value="orders" className="mt-4">
        {ordersTab.orders && (
          <OrdersTab tab={ordersTab} orders={ordersTab.orders} overview={overview} navigation={navigation} />
        )}
      </TabsContent>

      <TabsContent value="movements" className="mt-4">
        {history && (
          <InventoryMovementsView
            history={history}
            filters={filters}
            locations={overview.locations}
            page={overview.page.query.page}
            busy={navigation.busy}
            onPageChange={(page) => navigation.navigate({ page })}
          />
        )}
      </TabsContent>
    </Tabs>
  );
}

/** The tab row with the item filters beside it; the history and the orders bring their own filters. */
function InventoryTabList({
  tab,
  filters,
  locations,
}: {
  tab: InventoryOverview['page']['query']['tab'];
  filters: ReturnType<typeof useInventoryFilters>;
  locations: InventoryLocation[];
}) {
  return (
    <InventoryTabRow
      tabs={
        <TabsList>
          <TabsTrigger value="all">{INVENTORY_TAB_LABELS.all}</TabsTrigger>
          <TabsTrigger value="locations">{INVENTORY_TAB_LABELS.locations}</TabsTrigger>
          <TabsTrigger value="planned">{INVENTORY_TAB_LABELS.planned}</TabsTrigger>
          <TabsTrigger value="movements">{INVENTORY_TAB_LABELS.movements}</TabsTrigger>
          <TabsTrigger value="orders">{INVENTORY_TAB_LABELS.orders}</TabsTrigger>
        </TabsList>
      }
      filters={
        tab !== 'movements' &&
        tab !== 'orders' && <InventoryFilterBar filters={filters} locations={locations} />
      }
    />
  );
}

function OrdersTab({
  tab,
  orders,
  overview,
  navigation,
}: {
  tab: OrdersTabState;
  orders: PurchaseOrderPage;
  overview: InventoryOverview;
  navigation: ReturnType<typeof useListNavigation>;
}) {
  return (
    <PurchaseOrderListView
      orders={orders}
      waitingBaskets={tab.waitingBaskets ?? { status: 'loaded', baskets: [] }}
      filter={overview.page.query}
      suppliers={overview.suppliers}
      page={overview.page.query.page}
      navigation={navigation}
      onCreate={tab.onCreate}
      createPending={tab.createPending}
      shopAction={<IdsShopAction locations={overview.locations} />}
    />
  );
}
