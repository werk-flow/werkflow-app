import { useListNavigation } from '@/hooks/use-list-navigation';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { ListPage } from '@/components/shared/list-page';
import { ListPagination } from '@/components/shared/list-pagination';
import { parseListPage } from '@/lib/ui/list-pagination';
import { DocumentLibraryFrame } from '@/components/dokumente/document-library-frame';
import { documentLibraryTools } from '@/components/dokumente/document-library-toolbar';
import { DocumentTrashSkeleton } from '@/components/dokumente/document-library-view-switch';
import { DocumentViewerDialog } from '@/components/dokumente/document-viewer-dialog';
import { useDocumentViewer } from '@/components/dokumente/use-document-viewer';
import { useDocumentLibraryNavigation } from '@/components/dokumente/use-document-library-navigation';
import { DOCUMENT_LIBRARY_LINK_FILTERS } from '@/lib/documents/types';
import { contractDocument } from './document-upload-boundaries';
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

const LINKED_DOCUMENT = contractDocument('vertrag', 'Vertrag.pdf');

/** The linked document in the real viewer. `gelesen=nein` in the URL is a failed read, which brings no document. */
function LinkedDocumentViewer(): React.JSX.Element {
  const searchParams = useSearchParams();
  const initialDocumentId = searchParams.get('document');
  const readFailed = searchParams.get('gelesen') === 'nein';
  const { viewerDocument, closeDocumentViewer } = useDocumentViewer({
    initialDocumentId,
    initialDocument: initialDocumentId && !readFailed ? LINKED_DOCUMENT : null,
    readFailed,
  });
  return (
    <DocumentViewerDialog
      document={viewerDocument}
      open={viewerDocument !== null}
      onOpenChange={(open) => !open && closeDocumentViewer()}
    />
  );
}

/** The document library's tools on its real navigation hook; the URL is the route state. */
export function DocumentSearchFixture(): React.JSX.Element {
  const searchParams = useSearchParams();
  const linkFilter =
    DOCUMENT_LIBRARY_LINK_FILTERS.find((filter) => filter === searchParams.get('link')) ?? 'all';
  const navigation = useDocumentLibraryNavigation({
    view: searchParams.get('view') === 'all' ? 'all' : 'folders',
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
  // One view creates something here and the other nothing, as the library's views do.
  const primary = { label: 'Erstellen', docked: true, kind: 'menu', disabled: false } as const;
  const creates = searchParams.get('view') === 'all';
  return (
    <ListPage
      title="Komponentenverträge"
      primary={{ ...primary, menu: (trigger) => (creates ? trigger : null) }}
    >
      <DocumentLibraryFrame
        tools={documentLibraryTools({ navigation, category: 'all', linkFilter })}
        jump={<DocumentTrashSkeleton />}
        results={{ kind: 'ready', content: null }}
      />
      <LinkedDocumentViewer />
      {/* The shown result list: it renders in the URL commit itself. */}
      <output aria-label="Angezeigte Suche">{searchParams.get('q') ?? ''}</output>
      <output aria-label="Bibliotheksstatus">
        {navigation.pendingView === null ? 'Bereit' : 'Wird geladen'}
      </output>
    </ListPage>
  );
}
