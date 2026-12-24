'use client';

import { FileUp, PackageSearch, RefreshCw } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList } from '@/components/ui/skeleton-table';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPage, ListPagePager } from '@/components/shared/list-page';
import { ListRange } from '@/components/shared/list-pagination';
import { RecordToolsMenu, type RecordTools } from '@/components/shared/record-actions';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { RealtimeTable } from '@/lib/realtime/tables';
import type { IdsWaitingBaskets } from '@/lib/ids/basket-schemas';
import type { PurchaseOrderPage } from '@/lib/inventory/order-schemas';
import type { InventoryMovementPage, InventoryOverview, InventoryOverviewItem } from '@/lib/inventory/types';
import { lastListPage } from '@/lib/ui/list-pagination';
import { InventoryDialogs } from './inventory-dialogs';
import { IdsShopAction } from './ids-shop-action';
import { inventoryItemFilters } from './inventory-filter-bar';
import { InventoryItemsTab } from './inventory-item-table';
import { LocationsView } from './inventory-locations-view';
import { CREATE_ITEM, InventoryResults, OFFICE_INVENTORY } from './inventory-parts';
import { PurchaseOrderListSkeleton } from './order-list-skeleton';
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
// Only the office opens it, and rarely.
const OmdRefreshDialog = lazyDialog(() => import('./omd-refresh-dialog').then((mod) => mod.OmdRefreshDialog));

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

export function InventoryContent(props: InventoryContentProps) {
  const { overview } = props;
  const { query } = overview.page;
  const navigation = useListNavigation();
  const filters = useInventoryFilters(query, navigation);
  const editing = useInventoryEditing(overview);
  const layers = useOfficeLayers();
  useRealtimeRouterRefresh({ tables: OFFICE_INVENTORY_TABLES });

  return (
    <ListPage
      {...OFFICE_INVENTORY}
      summary={<InventorySummary overview={overview} filtered={filters.itemsFiltered} />}
      menu={<RecordToolsMenu menu={rareActions(layers, overview.omdOffered)} />}
      primary={
        query.tab === 'orders'
          ? {
              kind: 'action',
              label: 'Bestellung anlegen',
              docked: true,
              onClick: () => layers.setOrderOpen(true),
            }
          : { ...CREATE_ITEM, kind: 'action', onClick: editing.item.openCreate }
      }
    >
      <InventoryTabFrame overview={overview} navigation={navigation} filters={filters}>
        <InventoryTabResults
          {...props}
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
  overview,
  history,
  orders,
  waitingBaskets,
  navigation,
  filters,
  editing,
  layers,
}: InventoryContentProps & {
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
            filters={filters}
            locations={locations}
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
            filter={query}
            suppliers={overview.suppliers}
            page={query.page}
            navigation={navigation}
            onCreate={() => layers.setOrderOpen(true)}
            createPending={layers.orderPending}
            shopAction={<IdsShopAction locations={locations} />}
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

/** The organization's totals, and how many articles the filters leave where no pager says it. */
function InventorySummary({ overview, filtered }: { overview: InventoryOverview; filtered: boolean }) {
  const { page, summary, locations } = overview;
  const listsItems = page.query.tab === 'all' || page.query.tab === 'planned';
  return (
    <>
      {summary.totalItems} Artikel · {locations.length} Lager · {summary.plannedItems} geplante Artikel ·{' '}
      <span className="inline-block">{summary.stockedItems} Artikel mit Bestand</span>
      {listsItems && filtered && page.query.page === 1 && lastListPage(page.total) === 1 && (
        <>
          {' '}
          · <ListRange total={page.total} />
        </>
      )}
    </>
  );
}

/** Contents other than list rows keep their distance from the tabs on a phone; rows bring their own. */
const TAB_CONTENT_CLASS = 'pt-3 md:pt-0';

/** The figures, the five tabs and the open tab's results; the address holds the open tab. */
function InventoryTabFrame({
  overview,
  navigation,
  filters,
  children,
}: {
  overview: InventoryOverview;
  navigation: Navigation;
  filters: Filters;
  children: ReactNode;
}): ReactElement {
  const { query } = overview.page;
  const frame = {
    totals: { summary: overview.summary, places: overview.locations.length, onOpen: filters.openFigure },
    tabs: { value: filters.tab, onChange: filters.changeTab },
    resetKey: query.tab,
  };
  // The history and the orders bring their own filters and pages.
  if (query.tab === 'movements' || query.tab === 'orders')
    return (
      <InventoryResults
        {...frame}
        results={{ kind: 'ready', content: <div className={TAB_CONTENT_CLASS}>{children}</div> }}
      />
    );

  const itemFilters = inventoryItemFilters(filters, overview.locations);
  const pages =
    query.tab === 'locations'
      ? { label: 'Lagerseiten', total: overview.locations.length, pageSize: 12 }
      : { label: 'Artikelseiten', total: overview.page.total, pageSize: 50 };
  // One page keeps no empty slot below the list for a page turn.
  const lastPage = lastListPage(pages.total, pages.pageSize);
  const paged = query.page > 1 || lastPage > 1;
  return (
    <InventoryResults
      {...frame}
      search={{ value: filters.search, onChange: filters.changeSearch, pending: navigation.busy }}
      phoneFilter={<ListFilterSheet filters={itemFilters} />}
      filters={<ListFilters filters={itemFilters} />}
      chips={
        <ListFilterChips
          filters={itemFilters}
          reset={
            <Button variant="link" onClick={filters.resetItemFilters}>
              Alle zurücksetzen
            </Button>
          }
        />
      }
      results={{
        kind: 'ready',
        content: (
          <div
            aria-busy={navigation.busy}
            inert={navigation.busy}
            className={query.tab === 'locations' ? TAB_CONTENT_CLASS : undefined}
          >
            {/* Past the last page only the pager speaks: the list is not empty. */}
            {query.page <= lastPage && children}
          </div>
        ),
      }}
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
