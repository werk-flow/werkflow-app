'use client';

import { FileUp, PackageSearch, RefreshCw } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPage, ListPageContent, ListPagePager } from '@/components/shared/list-page';
import { ListRange } from '@/components/shared/list-pagination';
import type { RecordTools } from '@/components/shared/record-actions';
import { RecordToolsMenu } from '@/components/shared/record-tools-menu';
import type { RegionState } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { RealtimeTable } from '@/lib/realtime/tables';
import type { IdsWaitingBaskets } from '@/lib/ids/basket-schemas';
import type { PurchaseOrderPage } from '@/lib/inventory/order-schemas';
import type { InventoryMovementPage, InventoryOverview, InventoryOverviewItem } from '@/lib/inventory/types';
import { lastListPage } from '@/lib/ui/list-pagination';
import { InventoryDialogs } from './inventory-dialogs';
import { IdsShopAction } from './ids-shop-action';
import {
  inventoryItemFilters,
  inventoryMovementFilters,
  inventoryOrderFilters,
} from './inventory-filter-bar';
import { InventoryItemsTab } from './inventory-item-table';
import { LocationsView } from './inventory-locations-view';
import {
  hasOwnFilters,
  inventoryPrimary,
  InventoryResults,
  OFFICE_INVENTORY,
  InventoryRows,
} from './inventory-parts';
import { InventoryMovementsSkeleton } from './inventory-movement-columns';
import { InventoryTabSkeleton } from './inventory-tab-skeleton';
import { OrderTools, PurchaseOrderListSkeleton } from './order-list-skeleton';
import { useInventoryEditing } from './use-inventory-editing';
import { useInventoryFilters } from './use-inventory-filters';
import { InventoryReadRegion, useLastRead } from './inventory-read';

// Only the office's open tab loads its rows.
const PurchaseOrderListView = dynamic(
  () => import('./order-list-view').then((mod) => mod.PurchaseOrderListView),
  { loading: () => <PurchaseOrderListSkeleton /> },
);
// Only the office opens it, and only from the orders tab.
const PurchaseOrderCreateDialog = lazyDialog(() =>
  import('./order-create-dialog').then((mod) => mod.PurchaseOrderCreateDialog),
);
// Only the office opens it, and rarely.
const OmdRefreshDialog = lazyDialog(() => import('./omd-refresh-dialog').then((mod) => mod.OmdRefreshDialog));

const InventoryMovementsView = dynamic(
  () => import('./inventory-movements-view').then((mod) => mod.InventoryMovementsView),
  { loading: () => <InventoryMovementsSkeleton /> },
);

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

type Navigation = ReturnType<typeof useListNavigation>;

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

/** The page's own layers. The article, Lager and stock dialogs belong to `useInventoryEditing`. */
function useOfficeLayers() {
  const [importOpen, setImportOpen] = useState(false);
  const [wholesalerOpen, setWholesalerOpen] = useState(false);
  const [pricesOpen, setPricesOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  return {
    importOpen,
    setImportOpen,
    wholesalerOpen,
    setWholesalerOpen,
    pricesOpen,
    setPricesOpen,
    orderOpen,
    setOrderOpen,
    // The dialog's module downloads on the first open; its button shows it is pending meanwhile.
    orderPending: PurchaseOrderCreateDialog.useWaiting(orderOpen),
  };
}

type Layers = ReturnType<typeof useOfficeLayers>;
type Editing = ReturnType<typeof useInventoryEditing>;
type Filters = ReturnType<typeof useInventoryFilters>;

/**
 * The office's page. A refresh that fails keeps the last lists and every open
 * dialog with its entries; only a page that never loaded shows the failure alone.
 */
export function InventoryContent({
  readKey,
  overview,
  history,
  orders,
  waitingBaskets,
}: Omit<InventoryContentProps, 'overview'> & {
  /** Null when the read failed. */
  overview: InventoryOverview | null;
  readKey: string;
}) {
  // Keep the history and its person choices only for this reader and these filters.
  const movements = useLastRead(readKey, history?.status === 'loaded' ? history : null);
  const read = useMemo(
    () => overview && { overview, history: movements ?? history, orders, waitingBaskets },
    [overview, movements, history, orders, waitingBaskets],
  );
  const shown = useLastRead(readKey, read);
  if (!shown)
    return (
      <ListPage title={OFFICE_INVENTORY.title}>
        <ListPageContent results={{ kind: 'failed', message: 'Das Inventar konnte nicht geladen werden.' }} />
      </ListPage>
    );
  return <LoadedInventory data={shown} stale={!read || (history?.status === 'failed' && !!movements)} />;
}

function LoadedInventory({ data, stale }: { data: InventoryContentProps; stale: boolean }) {
  const { overview } = data;
  const { query } = overview.page;
  const navigation = useListNavigation();
  const filters = useInventoryFilters(query, navigation);
  const editing = useInventoryEditing(overview);
  const layers = useOfficeLayers();
  const { summary, phoneSummary } = inventorySummary(overview, filters);
  useRealtimeRouterRefresh({ tables: OFFICE_INVENTORY_TABLES });

  return (
    <ListPage
      title={OFFICE_INVENTORY.title}
      summary={summary}
      phoneSummary={phoneSummary}
      menu={<RecordToolsMenu menu={rareActions(layers, overview.omdOffered)} />}
      primary={{
        ...inventoryPrimary(filters.tab),
        kind: 'action',
        onClick: filters.tab === 'orders' ? () => layers.setOrderOpen(true) : editing.item.openCreate,
        pending: filters.tab === 'orders' ? layers.orderPending : !!editing.item.pendingDraft,
      }}
    >
      <InventoryTabFrame
        overview={overview}
        history={data.history}
        item={editing.item}
        stale={stale}
        navigation={navigation}
        filters={filters}
      >
        <InventoryTabResults
          data={data}
          navigation={navigation}
          filters={filters}
          editing={editing}
          layers={layers}
        />
      </InventoryTabFrame>
      <OfficeLayers overview={overview} editing={editing} layers={layers} />
    </ListPage>
  );
}

function OfficeLayers({
  overview,
  editing,
  layers,
}: {
  overview: InventoryOverview;
  editing: Editing;
  layers: Layers;
}) {
  return (
    <>
      <InventoryDialogs
        overview={overview}
        editing={editing}
        importDialogOpen={layers.importOpen}
        setImportDialogOpen={layers.setImportOpen}
        wholesalerImportOpen={layers.wholesalerOpen}
        setWholesalerImportOpen={layers.setWholesalerOpen}
      />
      <OmdRefreshDialog.Dialog
        open={layers.pricesOpen}
        onOpenChange={layers.setPricesOpen}
        suppliers={overview.suppliers}
      />
      <PurchaseOrderCreateDialog.Dialog
        open={layers.orderOpen}
        onOpenChange={layers.setOrderOpen}
        suppliers={overview.suppliers}
        locations={overview.locations}
      />
    </>
  );
}

/** What the open tab lists, from the read of its own page. */
function InventoryTabResults({
  data: { overview, history, orders, waitingBaskets },
  navigation,
  filters,
  editing,
  layers,
}: {
  data: InventoryContentProps;
  navigation: Navigation;
  filters: Filters;
  editing: Editing;
  layers: Layers;
}): ReactNode {
  const { page, locations } = overview;
  const { query } = page;
  const pageItems = usePageItems(overview);
  switch (query.tab) {
    case 'all':
    case 'planned':
      return (
        <InventoryItemsTab
          list={query.tab}
          items={pageItems}
          locations={locations}
          filters={filters}
          editing={editing}
        />
      );
    case 'locations':
      return (
        <LocationsView
          locations={locations.filter((location) => page.locationIds.includes(location.id))}
          items={overview.items}
          itemCounts={page.locationCounts}
          pendingDraft={editing.location.pendingDraft}
          transferLocations={locations}
          onCreate={editing.location.openCreate}
        />
      );
    case 'movements':
      return (
        history && (
          <InventoryMovementsView
            history={history}
            onReset={filters.resetHistoryFilters}
            page={query.page}
            busy={navigation.busy}
            onPageChange={(next) => navigation.navigate({ page: next })}
          />
        )
      );
    case 'orders':
      return (
        orders && (
          <PurchaseOrderListView
            orders={orders}
            waitingBaskets={waitingBaskets ?? { status: 'loaded', baskets: [] }}
            filtered={query.orderState !== 'all' || query.supplier !== 'all'}
            onReset={filters.resetOrderFilters}
            page={query.page}
            navigation={navigation}
            onCreate={() => layers.setOrderOpen(true)}
            createPending={layers.orderPending}
          />
        )
      );
  }
}

/** The imports and, where the deployment offers a wholesaler with prices, their refresh. */
function rareActions(layers: Layers, omdOffered: boolean): NonNullable<RecordTools['menu']> {
  const prices = {
    id: 'prices',
    label: 'Preise vom Großhandel holen',
    icon: RefreshCw,
    preload: OmdRefreshDialog.preload,
    onClick: () => layers.setPricesOpen(true),
  };
  return [
    { id: 'csv', label: 'CSV importieren', icon: FileUp, onClick: () => layers.setImportOpen(true) },
    {
      id: 'wholesaler',
      label: 'Großhandel importieren',
      icon: PackageSearch,
      onClick: () => layers.setWholesalerOpen(true),
    },
    ...(omdOffered ? [prices] : []),
  ];
}

/** A single filtered page has no pager. Show its count only beside the inputs that produced it. */
function filteredCount({ page }: InventoryOverview, filters: Filters): ReactElement | null {
  const { query } = page;
  if (!filters.itemsFiltered || (query.tab !== 'all' && query.tab !== 'planned')) return null;
  if (
    filters.tab !== query.tab ||
    filters.search !== query.search ||
    filters.typeFilter !== query.type ||
    filters.stockFilter !== query.stock ||
    filters.locationFilter !== query.location
  )
    return null;
  return query.page === 1 && page.total > 0 && lastListPage(page.total) === 1 ? (
    <ListRange total={page.total} />
  ) : null;
}

/** The organization's totals. On a phone one line: the figure below names the planned articles. */
function inventorySummary(
  overview: InventoryOverview,
  filters: Filters,
): {
  summary: ReactElement;
  phoneSummary: ReactElement;
} {
  const { summary, locations } = overview;
  const count = filteredCount(overview, filters);
  const totals = `${summary.totalItems} Artikel · ${locations.length} Lager`;
  return {
    summary: (
      <>
        {totals} · {summary.plannedItems} geplante Artikel · {summary.stockedItems} Artikel mit Bestand
        {count && <> · {count}</>}
      </>
    ),
    phoneSummary: (
      <>
        {totals} · {count ?? `${summary.stockedItems} mit Bestand`}
      </>
    ),
  };
}

function tabTools(
  overview: InventoryOverview,
  history: InventoryMovementPage | null,
  filters: Filters,
  busy: boolean,
  item: Editing['item'],
) {
  const { tab } = filters;
  const orders = tab === 'orders';
  const tools = orders
    ? inventoryOrderFilters(filters, overview.suppliers)
    : tab === 'movements'
      ? inventoryMovementFilters(filters, overview.locations, history)
      : inventoryItemFilters(filters, overview.locations);
  const reset = orders
    ? filters.resetOrderFilters
    : tab === 'movements'
      ? filters.resetHistoryFilters
      : filters.resetItemFilters;
  const phone = <ListFilterSheet filters={tools} />;
  const desktop = <ListFilters filters={tools} />;

  if (orders)
    return {
      tools,
      reset,
      filters: (
        <OrderTools phone={phone} desktop={desktop}>
          <IdsShopAction locations={overview.locations} />
          <Button variant="outline" onClick={item.openCreate} pending={!!item.pendingDraft}>
            Artikel anlegen
          </Button>
        </OrderTools>
      ),
    };
  return {
    tools,
    reset,
    search: { value: filters.searchInput, onChange: filters.changeSearch, pending: busy },
    phoneFilter: phone,
    filters: desktop,
  };
}

/** The figures, the five tabs and the open tab's results; the address holds the open tab. */
function InventoryTabFrame({
  overview,
  history,
  item,
  stale,
  navigation,
  filters,
  children,
}: {
  overview: InventoryOverview;
  history: InventoryMovementPage | null;
  item: Editing['item'];
  /** The last refresh failed, so the lists may be out of date. */
  stale: boolean;
  navigation: Navigation;
  filters: Filters;
  children: ReactNode;
}): ReactElement {
  const { query } = overview.page;
  const { tab } = filters;
  // A clicked tab takes its own frame at once, and only its results wait for the read.
  const waiting = tab !== query.tab;
  const results = (content: ReactElement): RegionState =>
    waiting
      ? { kind: 'loading', skeleton: <InventoryTabSkeleton tab={tab} /> }
      : {
          kind: 'ready',
          content: <InventoryReadRegion stale={stale}>{content}</InventoryReadRegion>,
        };
  const { tools, reset, ...controls } = tabTools(overview, history, filters, navigation.busy, item);
  const pages =
    tab === 'locations'
      ? { label: 'Lagerseiten', total: overview.locations.length, pageSize: 12 }
      : { label: 'Artikelseiten', total: overview.page.total, pageSize: 50 };
  // One page keeps no empty slot below the list for a page turn.
  const lastPage = lastListPage(pages.total, pages.pageSize);
  const paged = !hasOwnFilters(tab) && !waiting && (query.page > 1 || lastPage > 1);
  return (
    <InventoryResults
      totals={{ summary: overview.summary, places: overview.locations.length, onOpen: filters.openFigure }}
      tabs={{ value: tab, onChange: filters.changeTab }}
      resetKey={tab}
      search={controls.search}
      phoneFilter={controls.phoneFilter}
      filters={controls.filters}
      chips={<ListFilterChips filters={tools} onReset={reset} />}
      results={results(
        hasOwnFilters(tab) ? (
          <>{children}</>
        ) : (
          <InventoryRows busy={navigation.busy} tab={tab}>
            {/* Past the last page only the pager speaks: the list is not empty. */}
            {query.page <= lastPage && children}
          </InventoryRows>
        ),
      )}
      pagination={
        paged && (
          <ListPagePager
            label={pages.label}
            total={pages.total}
            pageSize={pages.pageSize}
            page={query.page}
            busy={navigation.busy}
            onPageChange={(page) => navigation.navigate({ page })}
          />
        )
      }
    />
  );
}
