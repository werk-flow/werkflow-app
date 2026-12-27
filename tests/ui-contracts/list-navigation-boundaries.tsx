import { useListNavigation } from '@/hooks/use-list-navigation';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { ListPagination } from '@/components/shared/list-pagination';
import { parseListPage } from '@/lib/ui/list-pagination';
import { DocumentLibraryToolbar } from '@/components/dokumente/document-library-toolbar';
import { useDocumentLibraryNavigation } from '@/components/dokumente/use-document-library-navigation';
import { DOCUMENT_LIBRARY_LINK_FILTERS } from '@/lib/documents/types';
import { useSearchParams } from './list-navigation-service-boundaries';
import { InventoryResults } from '@/components/inventar/inventory-parts';
import { useInventoryFilters } from '@/components/inventar/use-inventory-filters';
import { inventoryPageQuerySchema } from '@/lib/inventory/list-page';

function InventoryFilterControls(): React.JSX.Element {
  const navigation = useListNavigation();
  const searchParams = useSearchParams();
  const filters = useInventoryFilters(
    inventoryPageQuerySchema.parse(Object.fromEntries(searchParams)),
    navigation,
  );
  return (
    <section aria-label="Inventarfilter">
      <Input
        aria-label="Artikel durchsuchen"
        value={filters.searchInput}
        onChange={(event) => filters.changeSearch(event.target.value)}
      />
      <Button onClick={() => filters.changeType('tool')}>Werkzeug filtern</Button>
      <Button onClick={filters.resetOrderFilters}>Alle Bestellungen zeigen</Button>
      <output aria-label="Bestellfilter">
        {filters.orderStateFilter} {filters.supplierFilter}
      </output>
      <output aria-label="Suche für die Trefferzahl">{filters.search}</output>
      <output aria-label="Artikeltyp">{filters.typeFilter}</output>
      <output aria-label="Angezeigte Artikelsuche">{searchParams.get('search') ?? ''}</output>
      {filters.itemsFiltered && (
        <EmptyState
          title="Keine Artikel gefunden"
          reason="Zu Suche und Filtern passt kein Artikel."
          onReset={filters.resetItemFilters}
        />
      )}
      <InventoryResults
        totals={{
          summary: {
            totalItems: 10,
            plannedItems: 9,
            stockedItems: 9,
            shortfallItems: 3,
            lowStockItems: 1,
            outOfStockItems: 0,
            plannedQuantity: 145,
            totalOnHand: 253,
          },
          places: 3,
          onOpen: filters.openFigure,
        }}
        tabs={{ value: filters.tab, onChange: filters.changeTab }}
        results={{ kind: 'ready', content: null }}
      />
    </section>
  );
}

function ListControls(): React.JSX.Element {
  const navigation = useListNavigation();
  const searchParams = useSearchParams();
  return (
    <main>
      <Input
        aria-label="Liste durchsuchen"
        onChange={(event) => navigation.navigate({ q: event.target.value, page: 1 }, 250)}
      />
      <Button onClick={() => navigation.navigate({ page: 2 })}>Zweite Seite laden</Button>
      <output aria-label="Listenstatus">{navigation.busy ? 'Wird geladen' : 'Bereit'}</output>
      <ListPagination
        label="Testliste"
        page={parseListPage(searchParams.get('page') ?? undefined)}
        total={61}
        busy={navigation.busy}
        onPageChange={(page) => navigation.navigate({ page })}
      />
    </main>
  );
}
export function ListNavigationFixture(): React.JSX.Element {
  return (
    <BannerProvider>
      <ListControls />
      <InventoryFilterControls />
    </BannerProvider>
  );
}

/** The document library's search toolbar on its real navigation hook; the URL is the route state. */
export function DocumentSearchFixture(): React.JSX.Element {
  const searchParams = useSearchParams();
  const linkFilter =
    DOCUMENT_LIBRARY_LINK_FILTERS.find((filter) => filter === searchParams.get('link')) ?? 'all';
  const navigation = useDocumentLibraryNavigation({
    view: 'all',
    initialSearchQuery: searchParams.get('q') ?? '',
    category: 'all',
    linkFilter,
    currentFolderId: null,
    page: 1,
    folderPage: 1,
    isMutating: false,
    isNavigationPending: false,
    startNavigationTransition: (callback) => {
      void callback();
    },
    clearSelection: () => undefined,
  });
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <DocumentLibraryToolbar
        visibleView="all"
        searchQuery={navigation.searchQuery}
        category="all"
        linkFilter={linkFilter}
        viewSwitch={null}
        onSearchQueryChange={navigation.setSearchQuery}
        onSubmitSearch={(query) =>
          navigation.updateSearch(query === undefined ? {} : { nextSearchQuery: query })
        }
        onCategoryChange={(nextCategory) => navigation.updateSearch({ nextCategory })}
        onLinkFilterChange={(nextLinkFilter) => navigation.updateSearch({ nextLinkFilter })}
      />
      {/* The shown result list: it renders in the URL commit itself. */}
      <output aria-label="Angezeigte Suche">{searchParams.get('q') ?? ''}</output>
      <output aria-label="Bibliotheksstatus">
        {navigation.pendingView === null ? 'Bereit' : 'Wird geladen'}
      </output>
    </main>
  );
}
