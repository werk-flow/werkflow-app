'use client';

import { FileUp, PackageSearch, RefreshCw } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPage, ListPageContent, ListPagePager } from '@/components/shared/list-page';
import { ListRange } from '@/components/shared/list-pagination';
import { RecordToolsMenu, type RecordTools } from '@/components/shared/record-actions';
import type { RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { RealtimeTable } from '@/lib/realtime/tables';
import type { IdsWaitingBaskets } from '@/lib/ids/basket-schemas';
import type { PurchaseOrderPage } from '@/lib/inventory/order-schemas';
import type { InventoryMovementPage, InventoryOverview, InventoryOverviewItem } from '@/lib/inventory/types';
import { LIST_PAGE_SIZE, lastListPage } from '@/lib/ui/list-pagination';
import { InventoryDialogs } from './inventory-dialogs';
import { IdsShopAction } from './ids-shop-action';
import {
  inventoryItemFilters,
  inventoryMovementFilters,
  inventoryOrderFilters,
} from './inventory-filter-bar';
import { InventoryItemPreview } from './inventory-item-preview';
import { InventoryItemsTab } from './inventory-item-table';
import { LocationsView } from './inventory-locations-view';
import { inventoryPrimary, InventoryResults, OFFICE_INVENTORY, TAB_CONTENT_CLASS } from './inventory-parts';
import { InventoryMovementsSkeleton } from './inventory-movement-columns';
import { InventoryTabSkeleton } from './inventory-tab-skeleton';
import { PurchaseOrderListSkeleton } from './order-list-skeleton';
import { OrderPreview } from './order-preview';
import { useRowPreview, type RowPreview } from './row-preview';
import { useInventoryEditing } from './use-inventory-editing';
import { filtersItems, useInventoryFilters } from './use-inventory-filters';
import { useLastRead } from './use-last-read';

// The history's code (rows, calendar, links) loads only when its tab
// opens, so the office's other tabs and every other page carry none of it.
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
  const read = useMemo(
    () => overview && { overview, history, orders, waitingBaskets },
    [overview, history, orders, waitingBaskets],
  );
  const shown = useLastRead(readKey, read);
  if (!shown)
    return (
      <ListPage {...OFFICE_INVENTORY}>
        <ListPageContent results={{ kind: 'failed', message: 'Das Inventar konnte nicht geladen werden.' }} />
      </ListPage>
    );
  return <LoadedInventory {...shown} stale={!read} />;
}

function LoadedInventory(props: InventoryContentProps & { stale: boolean }) {
  const { overview, stale } = props;
  const { query } = overview.page;
  const navigation = useListNavigation();
  const filters = useInventoryFilters(query, navigation);
  const editing = useInventoryEditing(overview);
  const layers = useOfficeLayers();
  const { refresh, isPending } = useRouterRefresh();
  const items = usePageItems(overview);
  const rows = props.orders?.status === 'loaded' ? props.orders.rows : items;
  // A clicked tab closes the preview at once, before its own rows are read.
  const preview = useRowPreview(`${filters.tab}:${query.page}`, filters.tab === query.tab ? rows : []);
  useRealtimeRouterRefresh({ tables: OFFICE_INVENTORY_TABLES });

  return (
    <ListPage
      {...OFFICE_INVENTORY}
      {...inventorySummary(props, filters.tab)}
      menu={<RecordToolsMenu menu={rareActions(layers, overview.omdOffered)} />}
      primary={{
        ...inventoryPrimary(filters.tab),
        kind: 'action',
        onClick: filters.tab === 'orders' ? () => layers.setOrderOpen(true) : editing.item.openCreate,
        pending: filters.tab === 'orders' && layers.orderPending,
      }}
    >
      <InventoryTabFrame
        overview={overview}
        history={props.history}
        orders={props.orders}
        navigation={navigation}
        filters={filters}
        detail={openPreview(props, items, editing, preview)}
      >
        <StaleRegion stale={stale} onRetry={async () => refresh()} retryPending={isPending}>
          <InventoryTabResults
            {...props}
            navigation={navigation}
            filters={filters}
            editing={editing}
            layers={layers}
            items={items}
            preview={preview}
          />
        </StaleRegion>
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

/** The open row beside its list, from what the list was read with. */
function openPreview(
  { overview, orders }: InventoryContentProps,
  items: readonly InventoryOverviewItem[],
  editing: Editing,
  { openId, close }: RowPreview,
): ReactElement | undefined {
  if (orders?.status === 'loaded') {
    const order = orders.rows.find(({ id }) => id === openId);
    return order && <OrderPreview order={order} onClose={close} />;
  }
  const item = items.find(({ id }) => id === openId);
  return (
    item && (
      <InventoryItemPreview
        item={item}
        locations={overview.locations}
        onEdit={editing.item.openEdit}
        onAdjust={editing.stock.open}
        onClose={close}
      />
    )
  );
}

/** What the open tab lists, from the read of its own page. */
function InventoryTabResults({
  overview,
  history,
  orders,
  waitingBaskets,
  navigation,
  filters,
  editing,
  layers,
  items,
  preview,
}: InventoryContentProps & {
  navigation: Navigation;
  filters: Filters;
  editing: Editing;
  layers: Layers;
  items: InventoryOverviewItem[];
  preview: RowPreview;
}): ReactNode {
  const { page, locations } = overview;
  const { query } = page;
  switch (query.tab) {
    case 'all':
    case 'planned':
      return (
        <InventoryItemsTab
          list={query.tab}
          items={items}
          preview={preview}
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
        history?.status === 'loaded' && (
          <InventoryMovementsView
            entries={history.entries}
            hasAny={history.hasAny}
            onReset={filters.resetHistoryFilters}
          />
        )
      );
    case 'orders':
      return (
        orders && (
          <PurchaseOrderListView
            orders={orders}
            preview={preview}
            waitingBaskets={waitingBaskets ?? { status: 'loaded', baskets: [] }}
            page={query.page}
            busy={navigation.busy}
            filtered={query.orderState !== 'all' || query.supplier !== 'all'}
            onReset={filters.resetOrderFilters}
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

/**
 * How many movements or orders match, or how many articles the filters leave where neither a pager nor an empty state says it.
 * The filters are those of the read: a filter just set has not counted anything yet.
 */
function matchCount({ overview: { page }, history, orders }: InventoryContentProps): ReactNode {
  if (history?.status === 'loaded')
    return `${history.total} ${history.total === 1 ? 'Bewegung' : 'Bewegungen'}`;
  if (orders?.status === 'loaded')
    return `${orders.total} ${orders.total === 1 ? 'Bestellung' : 'Bestellungen'}`;
  const listsItems = page.query.tab === 'all' || page.query.tab === 'planned';
  const oneFilledPage = page.query.page === 1 && page.total > 0 && lastListPage(page.total) === 1;
  return listsItems && filtersItems(page.query) && oneFilledPage ? <ListRange total={page.total} /> : null;
}

/**
 * The organization's totals. On a phone one line: the figure below names the planned articles.
 * While a clicked tab loads, or its read failed, the last part is missing and nothing gets replaced.
 */
function inventorySummary(
  props: InventoryContentProps,
  tab: Filters['tab'],
): { summary: ReactElement; phoneSummary: ReactElement } {
  const { summary, locations, page } = props.overview;
  const waiting = tab !== page.query.tab;
  const count = waiting ? null : matchCount(props);
  const ownTotal = tab === 'movements' || tab === 'orders';
  const phoneCount = count ?? (waiting || ownTotal ? null : `${summary.stockedItems} mit Bestand`);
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
        {totals}
        {phoneCount && <> · {phoneCount}</>}
      </>
    ),
  };
}

type Pages = { label: string; total: number; pageSize: number };

type TabReads = Pick<InventoryContentProps, 'overview' | 'history' | 'orders'>;

/** The open tab's filters and the way to clear them all. */
function tabFilters({ overview, history }: TabReads, filters: Filters) {
  if (filters.tab === 'orders')
    return { tools: inventoryOrderFilters(filters, overview.suppliers), reset: filters.resetOrderFilters };
  if (filters.tab === 'movements')
    return {
      tools: inventoryMovementFilters(filters, overview.locations, history),
      reset: filters.resetHistoryFilters,
    };
  return { tools: inventoryItemFilters(filters, overview.locations), reset: filters.resetItemFilters };
}

/** What the open tab counts and how its pages are named. */
function tabPages({ overview: { page, locations }, history, orders }: TabReads): Pages {
  if (page.query.tab === 'locations') return { label: 'Lagerseiten', total: locations.length, pageSize: 12 };
  if (page.query.tab === 'movements')
    return {
      label: 'Bewegungsseiten',
      total: history?.status === 'loaded' ? history.total : 0,
      pageSize: LIST_PAGE_SIZE,
    };
  if (page.query.tab === 'orders')
    return {
      label: 'Bestellseiten',
      total: orders?.status === 'loaded' ? orders.total : 0,
      pageSize: LIST_PAGE_SIZE,
    };
  return { label: 'Artikelseiten', total: page.total, pageSize: LIST_PAGE_SIZE };
}

/** The figures, the five tabs and the open tab's results; the address holds the open tab. */
function InventoryTabFrame({
  navigation,
  filters,
  detail,
  children,
  ...reads
}: TabReads & {
  detail: ReactElement | undefined;
  navigation: Navigation;
  filters: Filters;
  children: ReactNode;
}): ReactElement {
  const { overview, history, orders } = reads;
  const { query } = overview.page;
  const { tab } = filters;
  // A clicked tab takes its own frame at once, and only its results wait for the read.
  const waiting = tab !== query.tab;
  const results = (content: ReactElement): RegionState => {
    if (waiting) return { kind: 'loading', skeleton: <InventoryTabSkeleton tab={tab} /> };
    if (history?.status === 'failed')
      return { kind: 'failed', message: 'Die Bewegungen konnten nicht geladen werden' };
    return { kind: 'ready', content };
  };
  const { tools, reset } = tabFilters(reads, filters);
  const pages = tabPages(reads);
  // One page keeps no empty slot below the list for a page turn.
  const lastPage = lastListPage(pages.total, pages.pageSize);
  const failed = history?.status === 'failed' || orders?.status === 'failed';
  const paged = !waiting && !failed && (query.page > 1 || lastPage > 1);
  return (
    <InventoryResults
      totals={{ summary: overview.summary, places: overview.locations.length, onOpen: filters.openFigure }}
      tabs={{ value: tab, onChange: filters.changeTab }}
      resetKey={tab}
      {...(detail && { detail })}
      {...(tab === 'orders'
        ? { shop: <IdsShopAction locations={overview.locations} /> }
        : { search: { value: filters.search, onChange: filters.changeSearch, pending: navigation.busy } })}
      phoneFilter={<ListFilterSheet filters={tools} />}
      filters={<ListFilters filters={tools} />}
      chips={
        <ListFilterChips
          filters={tools}
          reset={
            <Button variant="link" onClick={reset}>
              Alle zurücksetzen
            </Button>
          }
        />
      }
      results={results(
        // The orders keep the baskets above them in reach while a filter reads.
        tab === 'orders' ? (
          <>{children}</>
        ) : (
          <div
            aria-busy={navigation.busy}
            inert={navigation.busy}
            className={tab === 'locations' ? TAB_CONTENT_CLASS : undefined}
          >
            {/* Past the last page only the pager speaks: the list is not empty. */}
            {query.page <= lastPage && children}
          </div>
        ),
      )}
      pagination={
        paged && (
          <ListPagePager
            {...pages}
            page={query.page}
            busy={navigation.busy}
            onPageChange={(page) => navigation.navigate({ page })}
          />
        )
      }
    />
  );
}
