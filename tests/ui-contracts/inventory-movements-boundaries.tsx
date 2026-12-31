import { useEffect, useState } from 'react';
import {
  EmployeeInventoryContent,
  EmployeeInventoryFrame,
} from '@/components/inventar/employee-inventory-content';
import { InventoryMovementsView } from '@/components/inventar/inventory-movements-view';
import { PurchaseOrderListView } from '@/components/inventar/inventory-content';
import { ListFilterSheet } from '@/components/shared/list-filters';
import { inventoryMovementFilters, inventoryOrderFilters } from '@/components/inventar/inventory-filter-bar';
import { inventoryPageQuerySchema } from '@/lib/inventory/list-page';
import { useInventoryFilters } from '@/components/inventar/use-inventory-filters';
import { InventarPageSkeleton } from '@/components/loading-states/inventar-page-skeleton';
import type { EmployeeInventoryStock } from '@/lib/inventory/employee-stock-read';
import type { InventoryLocation, InventoryMovementHistoryEntry } from '@/lib/inventory/types';

// The movement history of /inventar without a row: an organization that has
// booked nothing yet, or a search whose filters match nothing. Only the second
// offers to reset the filters, and the reset clears them.

declare global {
  interface Window {
    uiContractInventoryTab?: string;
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

function initializeInventoryMovementsBoundary(): void {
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

/** The loading view takes the role of the stock or office fixture. */
export function useOrganization(): { activeOrg: { role: 'employee' | 'buero' } } {
  return { activeOrg: { role: window.uiContractFixture === 'inventory-refresh' ? 'buero' : 'employee' } };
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
  const filters = useInventoryFilters(
    inventoryPageQuerySchema.parse({
      tab: 'movements',
      ...(filtered && { search: 'Gasbrennwert', from: '2026-01-01', to: '2026-12-31' }),
    }),
    useListNavigation(),
  );
  return (
    <section aria-label={filtered ? 'Bewegungen ohne Treffer' : 'Bewegungen ohne Verlauf'} className="p-4">
      <ListFilterSheet filters={inventoryMovementFilters(filters, [location], null)} />
      <InventoryMovementsView
        history={{ status: 'loaded', entries: [], total: 0, hasAny: filtered, people: [] }}
        onReset={filters.resetHistoryFilters}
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
        onReset={() => undefined}
        page={2}
        busy={false}
        onPageChange={() => undefined}
      />
      <PurchaseOrderListView
        orders={{ status: 'loaded', rows: [], total: 1 }}
        waitingBaskets={{ status: 'loaded', baskets: [] }}
        filtered={false}
        onReset={() => undefined}
        page={2}
        navigation={{ busy: false, navigate: () => undefined }}
        onCreate={() => undefined}
        createPending={false}
      />
    </section>
  );
}

function entry(changes: Partial<InventoryMovementHistoryEntry>): InventoryMovementHistoryEntry {
  return {
    id: 'removal',
    kind: 'stock_out',
    itemId: 'pipe',
    itemName: 'Kupferrohr 15 mm',
    unit: 'meter',
    quantity: -2,
    quantityBefore: 5,
    quantityAfter: 3,
    locationId: location.id,
    locationName: 'Hauptlager',
    counterLocationName: null,
    jobId: null,
    jobNumber: null,
    jobTitle: null,
    projectId: null,
    projectNumber: null,
    projectName: null,
    actorName: 'Karla Kirsch',
    reason: 'Bruch beim Abladen',
    createdAt: '2026-12-01T08:00:00.000Z',
    correctsEventId: null,
    ...changes,
  };
}

/** A removal with its reason, and a use, which moves no stock and names nobody. */
export const ENTRIES = [
  entry({}),
  entry({
    id: 'use',
    kind: 'job_use',
    itemName: 'Kugelhahn 28 mm mit Gewinde und Anschlussverschraubung',
    unit: 'piece',
    quantity: 1,
    quantityBefore: null,
    quantityAfter: null,
    locationId: null,
    locationName: null,
    jobId: 'b0000000-0000-4000-8000-000000000009',
    jobNumber: 'AUF-2026-125',
    projectId: 'b0000000-0000-4000-8000-000000000008',
    projectNumber: 'PRJ-2026-0042',
    actorName: null,
    reason: 'Bei der Lieferung war die Verpackung beschädigt und der Inhalt nicht mehr verwendbar.',
  }),
];

export const basket = {
  id: 'basket',
  supplierName: 'Großhandel Nordrohr',
  target: { kind: 'location', id: location.id, href: '/inventar', label: 'Lager Nord' },
  returnKind: 'warenkorb',
  returnFlagMissing: true,
  lineCount: 3,
  receivedAt: '2026-12-01T08:00:00Z',
} as const;
export const order = {
  ...basket,
  id: 'order',
  state: 'warenkorb',
  supplierOrderNumber: 'GM-20413',
  kommission: null,
  createdAt: basket.receivedAt,
} as const;

function FilteredOrders() {
  const navigation = useListNavigation();
  const filters = useInventoryFilters(
    inventoryPageQuerySchema.parse({ tab: 'orders', orderState: 'storniert' }),
    navigation,
  );
  const filtered = filters.orderStateFilter !== 'all';
  const rows = filtered ? [] : [order];
  return (
    <section aria-label="Bestellungen" className="px-4">
      <ListFilterSheet filters={inventoryOrderFilters(filters, [])} />
      <PurchaseOrderListView
        orders={{ status: 'loaded', rows, total: rows.length }}
        waitingBaskets={{ status: 'loaded', baskets: [basket] }}
        filtered={filtered}
        onReset={filters.resetOrderFilters}
        page={1}
        navigation={navigation}
        onCreate={() => undefined}
        createPending={false}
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
      <FilteredOrders />
      <section aria-label="Bewegungen mit Verlauf" className="p-4">
        <InventoryMovementsView
          history={{ status: 'loaded', entries: ENTRIES, total: 2, hasAny: true, people: [] }}
          page={1}
          busy={false}
          onPageChange={() => undefined}
          onReset={() => undefined}
        />
      </section>
    </main>
  );
}

export function useSearchParams() {
  return new URLSearchParams({ tab: window.uiContractInventoryTab ?? 'all' });
}

initializeInventoryMovementsBoundary();
