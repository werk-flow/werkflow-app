'use client';

import { FileUp, PackageSearch, RefreshCw } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPage, ListPageContent, ListPagePager } from '@/components/shared/list-page';
import { ListRange } from '@/components/shared/list-pagination';
import type { RecordTools } from '@/components/shared/record-actions';
import { RecordToolsMenu } from '@/components/shared/record-tools-menu';
import type { RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { useRouterRefresh } from '@/components/ui/refresh-button';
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
import {
  hasOwnFilters,
  inventoryPrimary,
  InventoryResults,
  OFFICE_INVENTORY,
  TAB_CONTENT_CLASS,
} from './inventory-parts';
import { InventoryMovementsSkeleton } from './inventory-movement-columns';
import { InventoryTabSkeleton } from './inventory-tab-skeleton';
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
  ...tabReads
}: Omit<InventoryContentProps, 'overview'> & {
  /** Null when the read failed. */
  overview: InventoryOverview | null;
  /** The caller and the query of the read: another one never shows this one's lists. */
  readKey: string;
}) {
  const read = overview && { ...tabReads, overview };
  const [last, setLast] = useState({ readKey, read });
  if (last.readKey !== readKey || (read && last.read?.overview !== read.overview)) setLast({ readKey, read });
  const shown = read ?? (last.readKey === readKey ? last.read : null);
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
  useRealtimeRouterRefresh({ tables: OFFICE_INVENTORY_TABLES });

  return (
    <ListPage
      {...OFFICE_INVENTORY}
      {...inventorySummary(overview, filters.itemsFiltered)}
      menu={<RecordToolsMenu menu={rareActions(layers, overview.omdOffered)} />}
      primary={{
        ...inventoryPrimary(filters.tab),
        kind: 'action',
        onClick: filters.tab === 'orders' ? () => layers.setOrderOpen(true) : editing.item.openCreate,
        pending: filters.tab === 'orders' && layers.orderPending,
      }}
    >
      <InventoryTabFrame overview={overview} stale={stale} navigation={navigation} filters={filters}>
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

/** How many articles the filters leave, where neither a pager nor an empty state says it. */
function filteredCount({ page }: InventoryOverview, filtered: boolean): ReactElement | null {
  const listsItems = page.query.tab === 'all' || page.query.tab === 'planned';
  const oneFilledPage = page.query.page === 1 && page.total > 0 && lastListPage(page.total) === 1;
  return listsItems && filtered && oneFilledPage ? <ListRange total={page.total} /> : null;
}

/** The organization's totals. On a phone one line: the figure below names the planned articles. */
function inventorySummary(
  overview: InventoryOverview,
  filtered: boolean,
): { summary: ReactElement; phoneSummary: ReactElement } {
  const { summary, locations } = overview;
  const count = filteredCount(overview, filtered);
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

/** The figures, the five tabs and the open tab's results; the address holds the open tab. */
function InventoryTabFrame({
  overview,
  stale,
  navigation,
  filters,
  children,
}: {
  overview: InventoryOverview;
  /** The last refresh failed, so the lists may be out of date. */
  stale: boolean;
  navigation: Navigation;
  filters: Filters;
  children: ReactNode;
}): ReactElement {
  const { query } = overview.page;
  const { tab } = filters;
  const { refresh, isPending } = useRouterRefresh();
  // A clicked tab takes its own frame at once, and only its results wait for the read.
  const waiting = tab !== query.tab;
  const results = (content: ReactElement): RegionState =>
    waiting
      ? { kind: 'loading', skeleton: <InventoryTabSkeleton tab={tab} /> }
      : {
          kind: 'ready',
          content: (
            <StaleRegion stale={stale} onRetry={async () => refresh()} retryPending={isPending}>
              {content}
            </StaleRegion>
          ),
        };
  const frame = {
    totals: { summary: overview.summary, places: overview.locations.length, onOpen: filters.openFigure },
    tabs: { value: tab, onChange: filters.changeTab },
    resetKey: tab,
  };
  if (hasOwnFilters(tab))
    return (
      <InventoryResults {...frame} results={results(<div className={TAB_CONTENT_CLASS}>{children}</div>)} />
    );

  const itemFilters = inventoryItemFilters(filters, overview.locations);
  const pages =
    tab === 'locations'
      ? { label: 'Lagerseiten', total: overview.locations.length, pageSize: 12 }
      : { label: 'Artikelseiten', total: overview.page.total, pageSize: 50 };
  // One page keeps no empty slot below the list for a page turn.
  const lastPage = lastListPage(pages.total, pages.pageSize);
  const paged = !waiting && (query.page > 1 || lastPage > 1);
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
      results={results(
        <div aria-busy={navigation.busy} inert={navigation.busy} className={TAB_CONTENT_CLASS}>
          {/* Past the last page only the pager speaks: the list is not empty. */}
          {query.page <= lastPage && children}
        </div>,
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
