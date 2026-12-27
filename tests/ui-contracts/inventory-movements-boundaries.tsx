import { useEffect, useState } from 'react';
import {
  EmployeeInventoryContent,
  EmployeeInventoryFrame,
} from '@/components/inventar/employee-inventory-content';
import { InventoryMovementsView } from '@/components/inventar/inventory-movements-view';
import { PurchaseOrderListView } from '@/components/inventar/order-list-view';
import type { InventoryFilters } from '@/components/inventar/use-inventory-filters';
import { InventarPageSkeleton } from '@/components/loading-states/inventar-page-skeleton';
import type { EmployeeInventoryStock } from '@/lib/inventory/employee-stock-read';
import type { InventoryLocation } from '@/lib/inventory/types';

// The movement history of /inventar without a row: an organization that has
// booked nothing yet, or a search whose filters match nothing. Only the second
// offers to reset the filters, and the reset clears them.

declare global {
  interface Window {
    uiContractInventoryHistoryResets: number;
    uiContractStockPageChanges: Record<string, string | number | null>[];
    uiContractAnswerStockRead: (answer: 'loaded' | 'failed' | 'other-page-failed') => void;
  }
}

const location: InventoryLocation = {
  id: 'hauptlager',
  parentLocationId: null,
  name: 'Hauptlager',
  description: null,
  locationType: 'storage',
  sortOrder: 0,
  isActive: true,
};

function contractFilters(search: string): InventoryFilters {
  const noop = () => undefined;
  return {
    tab: 'movements',
    changeTab: noop,
    openFigure: noop,
    search,
    typeFilter: 'all',
    stockFilter: 'all',
    locationFilter: 'all',
    kindFilter: 'all',
    personFilter: 'all',
    fromDate: search ? '2026-01-01' : '',
    toDate: search ? '2026-12-31' : '',
    changeSearch: noop,
    changeType: noop,
    changeStock: noop,
    changeLocation: noop,
    changeKind: noop,
    changePerson: noop,
    changeFromDate: noop,
    changeToDate: noop,
    resetHistoryFilters: () => {
      window.uiContractInventoryHistoryResets += 1;
    },
    itemsFiltered: false,
    resetItemFilters: noop,
  };
}

export function initializeInventoryMovementsBoundary(): void {
  window.uiContractInventoryHistoryResets = 0;
  window.uiContractStockPageChanges = [];
}

/** Stand-ins of the field worker's „Lager“: a page change is recorded and loads nothing. */
export function useListNavigation() {
  return {
    busy: false,
    navigate: (changes: Record<string, string | number | null>) => {
      window.uiContractStockPageChanges.push(changes);
    },
  };
}

export function useRealtimeRouterRefresh(): void {}

const BUS = { id: 'b0000000-0000-4000-8000-000000000001', name: 'Bus 1' };
const STORE = { id: 'b0000000-0000-4000-8000-000000000002', name: 'Lager Werkstraße' };
const TRAILER = { id: 'b0000000-0000-4000-8000-000000000003', name: 'Anhänger' };

const FAILED_STOCK = 'Die Bestände konnten nicht geladen werden.';

/** One place with articles, one past its last page and one that holds nothing. */
function employeeStock(): EmployeeInventoryStock {
  const rows = [
    {
      id: 'siphon',
      quantity: 14,
      name: 'Röhrengeruchsverschluss DN 40 mit Reinigungsöffnung',
      unit: 'piece',
    },
    { id: 'pipe', quantity: 7.125, name: 'Kupferrohr 15 mm', unit: 'meter' },
  ].map(({ id, quantity, name, unit }) => ({ id, quantity, item: { id, name, unit } }));
  return {
    placePage: 1,
    placeTotal: 13,
    places: [
      { ...BUS, page: 1, total: 2, rows },
      { ...STORE, page: 99, total: 120, rows: [] },
      { ...TRAILER, page: 1, total: 0, rows: [] },
    ],
    locations: [BUS, STORE, TRAILER].map((place) => ({ ...place, isActive: true })),
  };
}

/** The field worker's stock, whose next read fails, succeeds again or answers for another page. */
export function EmployeeStockContractFixture(): React.JSX.Element {
  const [stock, setStock] = useState<EmployeeInventoryStock | null>(employeeStock);
  const [readKey, setReadKey] = useState('first-page');
  // The dialog covers the page, so the spec answers the reads from outside it.
  useEffect(() => {
    window.uiContractAnswerStockRead = (answer) => {
      setStock(answer === 'loaded' ? employeeStock() : null);
      if (answer === 'other-page-failed') setReadKey('second-page');
    };
  }, []);
  return (
    <main className="px-4">
      <h1>Komponentenverträge</h1>
      <EmployeeInventoryContent readKey={readKey} stock={stock} failure={FAILED_STOCK} />
    </main>
  );
}

/** Stand-in of the loading view's organization: the caller is a field worker. */
export function useOrganization(): { activeOrg: { role: 'employee' } } {
  return { activeOrg: { role: 'employee' } };
}

/** The field worker's „Lager“ while it loads, then with one place and one article. */
export function EmployeeStockLoadingContractFixture(): React.JSX.Element {
  const [loaded, setLoaded] = useState(false);
  const item = { id: 'pipe', name: 'Kupferrohr 15 mm', unit: 'meter' };
  return (
    <>
      <main style={{ height: '100vh' }}>
        {loaded ? (
          <EmployeeInventoryFrame>
            <EmployeeInventoryContent
              readKey="first-page"
              failure={FAILED_STOCK}
              stock={{
                placePage: 1,
                placeTotal: 1,
                places: [{ ...BUS, page: 1, total: 1, rows: [{ id: item.id, quantity: 20, item }] }],
                locations: [{ ...BUS, isActive: true }],
              }}
            />
          </EmployeeInventoryFrame>
        ) : (
          <InventarPageSkeleton />
        )}
      </main>
      <button type="button" className="fixed right-0 bottom-0" onClick={() => setLoaded(true)}>
        Bestände zeigen
      </button>
    </>
  );
}

function EmptyHistory({ filtered }: { filtered: boolean }): React.JSX.Element {
  return (
    <section aria-label={filtered ? 'Bewegungen ohne Treffer' : 'Bewegungen ohne Verlauf'} className="p-4">
      <InventoryMovementsView
        history={{ status: 'loaded', entries: [], total: 0, hasAny: filtered, people: [] }}
        filters={contractFilters(filtered ? 'Gasbrennwert' : '')}
        locations={[location]}
        page={1}
        busy={false}
        onPageChange={() => undefined}
      />
    </section>
  );
}

/** Page 2 of a history and of orders that hold one record each. */
function PastTheLastPage(): React.JSX.Element {
  return (
    <section aria-label="Hinter der letzten Seite" className="p-4">
      <InventoryMovementsView
        history={{ status: 'loaded', entries: [], total: 1, hasAny: true, people: [] }}
        filters={contractFilters('')}
        locations={[location]}
        page={2}
        busy={false}
        onPageChange={() => undefined}
      />
      <PurchaseOrderListView
        orders={{ status: 'loaded', rows: [], total: 1 }}
        waitingBaskets={{ status: 'loaded', baskets: [] }}
        filter={{ orderState: 'all', supplier: 'all' }}
        suppliers={[]}
        page={2}
        navigation={{ busy: false, navigate: () => undefined }}
        onCreate={() => undefined}
        createPending={false}
        shopAction={null}
      />
    </section>
  );
}

export function InventoryMovementsContractFixture(): React.JSX.Element {
  return (
    <main className="space-y-4">
      <h1 className="px-4 pt-4">Komponentenverträge</h1>
      <EmptyHistory filtered={false} />
      <EmptyHistory filtered />
      <PastTheLastPage />
    </main>
  );
}
