import { useEffect, useState } from 'react';
import {
  EmployeeInventoryContent,
  EmployeeInventoryFrame,
} from '@/components/inventar/employee-inventory-content';
import { inventoryMovementFilters } from '@/components/inventar/inventory-filter-bar';
import { InventoryMovementsView } from '@/components/inventar/inventory-movements-view';
import { PurchaseOrderListView } from '@/components/inventar/order-list-view';
import { PreviewWaiting, useRowPreview } from '@/components/inventar/use-row-preview';
import type { InventoryFilters } from '@/components/inventar/use-inventory-filters';
import { InventarPageSkeleton } from '@/components/loading-states/inventar-page-skeleton';
import { ListFilterChips } from '@/components/shared/list-filters';
import type { EmployeeInventoryStock } from '@/lib/inventory/employee-stock-read';
import type { IdsWaitingBaskets } from '@/lib/ids/basket-schemas';
import type { PurchaseOrderPage } from '@/lib/inventory/order-schemas';
import type { InventoryLocation, InventoryMovementHistoryEntry } from '@/lib/inventory/types';

// The movement history of /inventar. Without a row, an organization has booked
// nothing yet, or its filters match nothing: only the second offers to reset
// them. With rows, every fact stays in sight at each width.

declare global {
  interface Window {
    uiContractInventoryHistoryResets: number;
    uiContractInventoryDateResets: number;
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

function contractFilters(changes: Partial<InventoryFilters>): InventoryFilters {
  const noop = () => undefined;
  return {
    tab: 'movements',
    changeTab: noop,
    openFigure: noop,
    search: '',
    typeFilter: 'all',
    stockFilter: 'all',
    locationFilter: 'all',
    kindFilter: 'all',
    personFilter: 'all',
    fromDate: '',
    toDate: '',
    orderStateFilter: 'all',
    supplierFilter: 'all',
    changeSearch: noop,
    changeType: noop,
    changeStock: noop,
    changeLocation: noop,
    changeKind: noop,
    changePerson: noop,
    changeFromDate: noop,
    changeToDate: noop,
    changeOrderState: noop,
    changeSupplier: noop,
    clearDates: () => {
      window.uiContractInventoryDateResets += 1;
    },
    resetHistoryFilters: noop,
    resetOrderFilters: noop,
    itemsFiltered: false,
    resetItemFilters: noop,
    ...changes,
  };
}

export function initializeInventoryMovementsBoundary(): void {
  window.uiContractInventoryHistoryResets = 0;
  window.uiContractInventoryDateResets = 0;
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

export function useRouter(): { push: (href: string) => void; prefetch: () => void } {
  return {
    push: (href) => {
      document.body.dataset['pushed'] = href;
    },
    prefetch: () => undefined,
  };
}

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
        entries={[]}
        hasAny={filtered}
        onReset={() => {
          window.uiContractInventoryHistoryResets += 1;
        }}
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
const ENTRIES = [
  entry({}),
  entry({
    id: 'use',
    kind: 'job_use',
    itemName: 'Kugelhahn 28 mm',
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
    reason: null,
  }),
];

const ORDERS: PurchaseOrderPage = {
  status: 'loaded',
  total: 1,
  rows: [
    {
      id: 'b0000000-0000-4000-8000-000000000011',
      state: 'teilweise_geliefert',
      supplierName: 'Großhandel Nordrohr',
      supplierOrderNumber: 'NR-2026-4711',
      kommission: 'Haus 3',
      target: { kind: 'job', id: 'job', label: 'AUF-2026-125 · Bad Erdgeschoss', href: '/auftraege' },
      lineCount: 1,
      createdAt: '2026-12-01T08:00:00.000Z',
    },
  ],
};

const BASKETS: IdsWaitingBaskets = {
  status: 'loaded',
  baskets: [
    {
      id: 'b0000000-0000-4000-8000-000000000012',
      supplierName: 'Großhandel Nordrohr',
      target: { kind: 'location', id: location.id, label: 'Hauptlager', href: '/inventar' },
      returnKind: 'bestellt',
      lineCount: 3,
      receivedAt: '2026-12-01T08:00:00.000Z',
    },
  ],
};

/** The orders and the baskets above them, read on their own: either fails alone, and a filter holds the orders only. */
function OrdersFixture({
  name,
  orders = ORDERS,
  baskets = BASKETS,
  busy = false,
  withoutCode = false,
}: {
  name: string;
  orders?: PurchaseOrderPage;
  baskets?: IdsWaitingBaskets;
  busy?: boolean;
  /** The preview's code could not be loaded. */
  withoutCode?: boolean;
}): React.JSX.Element {
  const rows = orders.status === 'loaded' ? orders.rows : [];
  const loaded = useRowPreview('orders', rows);
  const [retries, setRetries] = useState(0);
  const retry = () => setRetries((count) => count + 1);
  const failure = {
    message: `Die Vorschau konnte nicht geladen werden (${retries})`,
    retry,
    retrying: false,
  };
  const preview = withoutCode ? { ...loaded, previews: undefined, failure } : loaded;
  const open = rows.find(({ id }) => id === preview.openId);
  return (
    <section aria-label={name} className="p-4">
      {open &&
        (preview.previews ? (
          <preview.previews.OrderPreview order={open} onClose={preview.close} />
        ) : (
          <PreviewWaiting preview={preview} />
        ))}
      <PurchaseOrderListView
        preview={preview}
        orders={orders}
        waitingBaskets={baskets}
        page={1}
        busy={busy}
        filtered={false}
        onReset={() => undefined}
        onCreate={() => undefined}
        createPending={false}
      />
    </section>
  );
}

export function InventoryMovementsContractFixture(): React.JSX.Element {
  const filters = contractFilters({
    personFilter: 'karla',
    fromDate: '2026-12-01',
    toDate: '2026-12-24',
  });
  return (
    <main className="space-y-4">
      <h1 className="px-4 pt-4">Komponentenverträge</h1>
      <EmptyHistory filtered={false} />
      <EmptyHistory filtered />
      <section aria-label="Bewegungen mit Verlauf" className="p-4">
        <InventoryMovementsView entries={ENTRIES} hasAny onReset={() => undefined} />
      </section>
      <OrdersFixture name="Bestellungen während des Filterns" busy />
      <OrdersFixture name="Bestellungen ohne Warenkörbe" baskets={{ status: 'failed' }} />
      <OrdersFixture name="Bestellungen ohne Vorschau" withoutCode />
      <OrdersFixture name="Warenkörbe ohne Bestellungen" orders={{ status: 'failed' }} />
      <section aria-label="Filter ohne Verlauf" className="p-4">
        <ListFilterChips filters={inventoryMovementFilters(filters, [location], { status: 'failed' })} />
      </section>
    </main>
  );
}
