import { use, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { StockAdjustmentDialog } from '@/components/inventar/inventory-stock-adjustment-dialog';
import type { StockDialogState } from '@/components/inventar/inventory-form-state';
import { ItemDialog } from '@/components/inventar/inventory-item-dialog';
import type { ArticleTermWrites } from '@/components/inventar/use-article-terms';
import { itemToForm } from '@/components/inventar/inventory-form-state';
import { InventarPageSkeleton } from '@/components/loading-states/inventar-page-skeleton';
import { InventoryContent } from '@/components/inventar/inventory-content';
import { InventoryItemCells, InventoryItemPhoneRow } from '@/components/inventar/inventory-item-row-parts';
import { LocationsView } from '@/components/inventar/inventory-locations-view';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableRow } from '@/components/ui/table';
import { inventoryPageQuerySchema } from '@/lib/inventory/list-page';
import type { ArticleTermsPage } from '@/lib/inventory/article-price-terms';
import type { IdsWaitingBaskets } from '@/lib/ids/basket-schemas';
import type { InventoryLocation, InventoryOverview, InventoryOverviewItem } from '@/lib/inventory/types';
import { answerReads } from './background-read-boundaries';
import { ENTRIES, basket, order } from './inventory-movements-boundaries';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

// An article saved before the unit list with a unit outside it, beside one
// with a listed unit: the catalog card and row mark only the first, and its
// form refuses a save until a unit from the list is chosen.

declare global {
  interface Window {
    /** The supplier number the read by id finds: null when the article has no terms or is gone, 'failed' for a failed read, 'held' for one that never answers. */
    uiContractArticleNumber: string | null;
    uiContractHeldArticleReads?: number;
    uiContractInventorySaves: string[];
    uiContractInventoryLoading: (loading: boolean) => void;
    uiContractAdjustment: StockDialogState;
    uiContractAnswerInventoryRead: (
      answer:
        | 'loaded'
        | 'created'
        | 'orders'
        | 'orders-without-baskets'
        | 'orders-failed'
        | 'basket-failed'
        | 'orders-and-baskets-failed'
        | 'booked'
        | 'long-place'
        | 'material'
        | 'planned'
        | 'movements'
        | 'movements-failed'
        | 'locations'
        | 'planned-empty'
        | 'failed'
        | 'other-query-failed'
        | 'supplier'
        | 'supplier-dropped',
    ) => void;
  }
}

function overviewItem(id: string, name: string, unit: string): InventoryOverviewItem {
  return {
    id,
    itemType: 'material',
    name,
    description: null,
    categoryId: null,
    unit,
    internalSku: null,
    manufacturer: null,
    supplierId: null,
    supplierArticleNumber: null,
    purchasePriceCents: 812,
    salePriceCents: 1234,
    currencyCode: 'EUR',
    taxRateBasisPoints: 1900,
    isBillable: true,
    globalMinimumStock: 0,
    globalTargetStock: null,
    trackQuantity: true,
    trackIndividualAssets: false,
    notes: null,
    isActive: true,
    createdAt: '2026-11-01T08:00:00.000Z',
    updatedAt: '2026-11-01T08:00:00.000Z',
    categoryName: 'Rohre & Formteile',
    supplierName: null,
    primaryBarcode: null,
    barcodes: [],
    totalOnHand: 4,
    plannedQuantity: 0,
    availableQuantity: 4,
    reservedQuantity: 0,
    shortfallQuantity: 0,
    stockStatus: 'in_stock',
    stockByLocation: [
      { locationId: 'lager', locationName: 'Hauptlager', quantityOnHand: 4, reservedQuantity: 0 },
    ],
    assetInstanceCount: 0,
  };
}

function supplierTerms(supplierArticleNumber: string | null): ArticleTermsPage {
  const reference = {
    id: 'reference',
    supplierId: 'nordrohr',
    supplierArticleNumber,
    purchaseUnit: null,
    packQuantity: 1,
    baseQuantity: 1,
    isPreferred: true,
  };
  // As on the server, an article without terms, or one that is gone, has no entry.
  const byItem = supplierArticleNumber ? { listed: { suppliers: [reference], prices: [] } } : {};
  return { status: 'loaded', priceDate: '2026-11-13', byItem };
}

/** The open article's terms by id, once its page no longer lists it. */
async function readArticleTermsContract(input: unknown) {
  if (JSON.stringify(input) !== '{"itemId":"listed"}') throw new Error('Read the terms of another article.');
  if (window.uiContractArticleNumber === 'held') {
    window.uiContractHeldArticleReads = (window.uiContractHeldArticleReads ?? 0) + 1;
    return new Promise<never>(noop);
  }
  return window.uiContractArticleNumber === 'failed'
    ? { success: false, error: 'load_failed' }
    : { success: true, terms: supplierTerms(window.uiContractArticleNumber) };
}

const legacyItem = overviewItem('legacy', 'Bogen 90° 15 mm', 'Bogen');
const listedItem = overviewItem('listed', 'Kupferrohr 15 mm', 'meter');
const noop = () => undefined;
const place = (id: string, name: string, isActive: boolean): InventoryLocation => ({
  id,
  parentLocationId: null,
  locationType: 'room',
  name,
  description: null,
  sortOrder: 0,
  isActive,
});
const places = [place('lager', 'Hauptlager', true), place('altlager', 'Altlager', false)];

function initializeInventoryUnitBoundary(): void {
  window.uiContractInventorySaves = [];
  window.uiContractAdjustment = null;
}

// The unit contract saves only the master data; the supplier and price tabs stay unused.
const noArticleWrites: ArticleTermWrites = {
  saveSupplier: async () => null,
  removeSupplier: async () => null,
  addPrice: async () => null,
};

export function InventoryUnitContractFixture(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [stock, setStock] = useState<StockDialogState>(null);
  const [form, setForm] = useState(() => itemToForm(legacyItem));
  return (
    <main className="space-y-4 p-4">
      <h1>Komponentenverträge</h1>
      <section aria-label="Katalogkarten" className="space-y-2">
        {[legacyItem, listedItem].map((item) => (
          <article key={item.id} aria-label={`Karte ${item.name}`} className="rounded-md border p-3">
            <InventoryItemPhoneRow locations={[]} item={item} busy={false} onEdit={noop} onAdjust={noop} />
          </article>
        ))}
      </section>
      <Table aria-label="Katalogtabelle">
        <TableBody>
          {[legacyItem, listedItem].map((item) => (
            <TableRow key={item.id} aria-label={`Zeile ${item.name}`}>
              <InventoryItemCells locations={[]} item={item} busy={false} onEdit={noop} onAdjust={noop} />
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <LocationsView
        locations={places}
        transferLocations={places}
        items={[listedItem]}
        itemCounts={{ lager: 1 }}
        pendingDraft={null}
        onCreate={noop}
      />
      <Button onClick={() => setOpen(true)}>Artikel bearbeiten</Button>
      <Button
        onClick={() =>
          setStock({ item: listedItem, locationId: 'lager', quantity: '1', direction: 'add', reason: '' })
        }
      >
        Bestand ändern
      </Button>
      <StockAdjustmentDialog
        state={stock}
        setState={setStock}
        locations={places.slice(0, 1)}
        isSaving={false}
        error={null}
        onSave={() => {
          window.uiContractAdjustment = stock;
          setStock(null);
        }}
      />
      <ItemDialog
        open={open}
        onOpenChange={setOpen}
        form={form}
        setForm={setForm}
        categories={[]}
        suppliers={[]}
        locations={[]}
        savedArticle={legacyItem}
        articleTerms={{ status: 'loaded', priceDate: '2026-11-13', byItem: {} }}
        omdOffered={false}
        articleWrites={noArticleWrites}
        isSaving={false}
        error={null}
        onSave={() => window.uiContractInventorySaves.push(form.unit)}
      />
    </main>
  );
}

type OfficeRead = {
  readKey: string;
  historyFailed?: boolean;
  ordersFailed?: boolean;
  waitingBaskets?: IdsWaitingBaskets;
  overview: InventoryOverview | null;
};

/** The office's page, whose next refresh fails, succeeds again or answers for another query. */
export function InventoryRefreshContractFixture(): React.JSX.Element {
  const [loading, setLoading] = useState(false);
  const [read, setRead] = useState<OfficeRead | Promise<OfficeRead>>(() => ({
    readKey: 'all',
    overview: officeOverview(),
  }));
  // The dialog covers the page, so the spec answers the reads from outside it.
  useEffect(() => {
    window.uiContractInventoryLoading = setLoading;
    let settle: ((read: OfficeRead) => void) | null = null;
    window.uiContractAnswerInventoryRead = (answer) => {
      const next = inventoryRead(answer);
      window.uiContractInventoryTab = next.readKey;
      if (settle) settle(next);
      // Let the contract measure the first render before a lazy tab's import resolves.
      else flushSync(() => setRead(next));
      settle = null;
    };
    // As in Next, a refresh the page asked for stays open until its read answers.
    const hold = () => setRead(new Promise((resolve) => (settle = resolve)));
    window.addEventListener(ROUTE_REFRESH_EVENT, hold);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, hold);
  }, []);
  const { readKey, overview, historyFailed, ordersFailed, waitingBaskets } =
    read instanceof Promise ? use(read) : read;
  return (
    <main style={{ height: '100vh' }}>
      {loading ? (
        <InventarPageSkeleton />
      ) : (
        <InventoryContent
          readKey={readKey}
          overview={overview}
          history={
            readKey !== 'movements'
              ? null
              : historyFailed
                ? { status: 'failed' }
                : { status: 'loaded', entries: ENTRIES, total: ENTRIES.length, hasAny: true, people: [] }
          }
          orders={
            readKey !== 'orders'
              ? null
              : ordersFailed
                ? { status: 'failed' }
                : {
                    status: 'loaded',
                    rows: [order, { ...order, id: 'second', supplierOrderNumber: 'GM-20500' }],
                    total: 2,
                  }
          }
          waitingBaskets={waitingBaskets ?? null}
        />
      )}
    </main>
  );
}

function officeOverview(type = 'all'): InventoryOverview {
  const valve = overviewItem(
    'valve',
    'Rückflussverhinderer mit Anschlussverschraubung für Trinkwasserleitungen',
    'piece',
  );
  valve.itemType = 'consumable';
  valve.stockByLocation = [
    { locationId: 'bus', locationName: 'Bus 1', quantityOnHand: 4, reservedQuantity: 1 },
  ];
  valve.reservedQuantity = 1;
  valve.availableQuantity = 3;
  return {
    page: {
      query: inventoryPageQuerySchema.parse({ type }),
      ids: type === 'all' ? [listedItem.id, valve.id] : [listedItem.id],
      total: type === 'all' ? 2 : 1,
      locationIds: [],
      locationCounts: {},
    },
    categories: [],
    locations: [place('lager', 'Hauptlager', true), place('bus', 'Bus 1', true)],
    suppliers: [],
    items: [listedItem, valve],
    articleTerms: { status: 'loaded', priceDate: '2026-11-13', byItem: {} },
    omdOffered: false,
    summary: {
      totalItems: 2,
      stockedItems: 2,
      plannedItems: 0,
      shortfallItems: 0,
      lowStockItems: 0,
      outOfStockItems: 0,
      plannedQuantity: 0,
      totalOnHand: 8,
    },
  };
}

function createdOverview(): InventoryOverview {
  const overview = officeOverview();
  const item = overviewItem('pipe', 'Montagerohr', 'meter');
  item.totalOnHand = item.availableQuantity = 7.125;
  item.stockByLocation = [
    { locationId: 'bus', locationName: 'Bus 1', quantityOnHand: 7.125, reservedQuantity: 0 },
  ];
  overview.items.unshift(item);
  overview.page.ids.unshift(item.id);
  overview.page.total++;
  overview.summary.totalItems++;
  overview.summary.stockedItems++;
  overview.summary.totalOnHand += item.totalOnHand;
  return overview;
}

function plannedOverview(empty: boolean): InventoryOverview {
  const overview = officeOverview();
  const item: InventoryOverviewItem = {
    ...listedItem,
    plannedQuantity: 4.001,
    shortfallQuantity: 0.001,
    stockStatus: 'shortfall',
  };
  const ids = empty ? [] : [item.id];
  return {
    ...overview,
    page: {
      ...overview.page,
      query: inventoryPageQuerySchema.parse({ tab: 'planned' }),
      ids,
      total: ids.length,
    },
    items: [legacyItem, item],
    summary: { ...overview.summary, totalItems: 2, plannedItems: ids.length, shortfallItems: ids.length },
  };
}

function locationOverview(): InventoryOverview {
  const overview = officeOverview();
  return {
    ...overview,
    page: {
      ...overview.page,
      query: inventoryPageQuerySchema.parse({ tab: 'locations' }),
      locationIds: ['lager', 'bus'],
      locationCounts: { lager: 7, bus: 0 },
    },
    items: [
      {
        ...listedItem,
        reservedQuantity: 1,
        availableQuantity: 3,
        stockByLocation: listedItem.stockByLocation.map((stock) => ({ ...stock, reservedQuantity: 1 })),
      },
    ],
  };
}

function inventoryRead(answer: Parameters<Window['uiContractAnswerInventoryRead']>[0]): OfficeRead {
  switch (answer) {
    case 'movements':
    case 'movements-failed': {
      const overview = officeOverview();
      overview.page.query = inventoryPageQuerySchema.parse({ tab: 'movements' });
      return { readKey: 'movements', overview, historyFailed: answer === 'movements-failed' };
    }
    case 'orders':
    case 'orders-without-baskets':
    case 'orders-failed':
    case 'orders-and-baskets-failed':
    case 'basket-failed': {
      const overview = officeOverview();
      overview.page.query = inventoryPageQuerySchema.parse({ tab: 'orders' });
      return {
        readKey: 'orders',
        overview,
        ordersFailed: answer === 'orders-failed' || answer === 'orders-and-baskets-failed',
        waitingBaskets:
          answer === 'basket-failed' || answer === 'orders-and-baskets-failed'
            ? { status: 'failed' }
            : { status: 'loaded', baskets: answer === 'orders-without-baskets' ? [] : [basket] },
      };
    }
    case 'long-place': {
      const overview = locationOverview();
      const item = overview.items[0];
      if (!item) throw new Error('Expected stock in the location fixture.');
      item.stockByLocation = item.stockByLocation.map((stock) => ({
        ...stock,
        locationName: 'Servicefahrzeug für Heizungsmodernisierung und Trinkwasserhygiene',
      }));
      overview.page.query = inventoryPageQuerySchema.parse({});
      overview.page.ids = [item.id];
      return { readKey: 'all', overview };
    }
    case 'booked': {
      const overview = officeOverview();
      const item = overviewItem(listedItem.id, listedItem.name, listedItem.unit);
      item.totalOnHand = item.availableQuantity = 5.125;
      item.stockByLocation = item.stockByLocation.map((stock) => ({ ...stock, quantityOnHand: 5.125 }));
      overview.items[0] = item;
      overview.summary.totalOnHand += 1.125;
      return { readKey: 'all', overview };
    }
    case 'supplier':
    case 'supplier-dropped': {
      const overview = officeOverview();
      overview.suppliers = [
        {
          id: 'nordrohr',
          name: 'Großhandel Nordrohr',
          customerNumber: null,
          email: null,
          phone: null,
          website: null,
          notes: null,
        },
      ];
      overview.articleTerms = supplierTerms('NR-1');
      if (answer === 'supplier-dropped') {
        overview.items = overview.items.filter((item) => item.id !== listedItem.id);
        overview.page.ids = overview.page.ids.filter((id) => id !== listedItem.id);
        overview.articleTerms = { status: 'loaded', priceDate: '2026-11-13', byItem: {} };
      }
      return { readKey: 'all', overview };
    }
    case 'created':
      return { readKey: 'all', overview: createdOverview() };
    case 'locations':
      return { readKey: 'locations', overview: locationOverview() };
    case 'planned':
    case 'planned-empty':
      return { readKey: 'planned', overview: plannedOverview(answer === 'planned-empty') };
    case 'other-query-failed':
      return { readKey: 'planned', overview: null };
    case 'failed':
      return { readKey: 'all', overview: null };
    case 'material':
      return { readKey: 'all', overview: officeOverview('material') };
    case 'loaded':
      return { readKey: 'all', overview: officeOverview() };
  }
}

initializeInventoryUnitBoundary();

answerReads({
  'article-terms': (input) => readArticleTermsContract(input),
});
