import { useEffect, useState, type ReactElement } from 'react';

import { OPEN_ITEMS_HEAD } from '@/components/rechnungen/invoice-area';
import { OpenItemsContent } from '@/components/rechnungen/open-items-content';
import { OpenItemsPageSkeleton } from '@/components/rechnungen/open-items-page-skeleton';
import { ListPage } from '@/components/shared/list-page';
import { BannerProvider } from '@/components/ui/banner';
import {
  openItemSummary,
  parseOpenItemListQuery,
  type CustomerOpenItem,
  type OpenItemFigures,
  type OpenItemListQuery,
  type OpenItemPage,
  type SupplierOpenItem,
} from '@/lib/invoices/open-items';
import type { RealtimeTable } from '@/lib/realtime/tables';
import { ContractPathname } from './service-boundaries';
import { useSearchParams } from './list-navigation-service-boundaries';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

// „Offene Posten“ for its contract: the real page parts with the address as the route's state. The spec commits
// each address, plays another session's write, and says whether a read answers, still runs or failed. Every name,
// number and amount is made up.

type World = {
  loading: boolean;
  failed: ReadonlyArray<'list' | 'figures'>;
  customers: CustomerOpenItem[];
  suppliers: SupplierOpenItem[];
  hasAny: boolean;
  /** More items than the shown page holds. */
  total: number | null;
  figures: OpenItemFigures;
};

declare global {
  interface Window {
    uiContractOpenItems: World;
  }
}

/** The database's answer to another session's write: the live hook refreshes the route for the tables it names. */
export function useRealtimeRouterRefresh({ tables }: { tables: readonly RealtimeTable[] }): void {
  useEffect(() => {
    const read = (event: Event): void => {
      if (event instanceof CustomEvent && tables.some((table) => table === event.detail))
        window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
    };
    window.addEventListener('ui-contract:realtime', read);
    return () => window.removeEventListener('ui-contract:realtime', read);
  }, [tables]);
}

let ids = 0;
const nextId = (): string => `33500000-0000-4000-8000-${String((ids += 1)).padStart(12, '0')}`;

function customer(
  customerName: string,
  number: string,
  deadline: string,
  openCents: number,
  more: Partial<CustomerOpenItem> = {},
): CustomerOpenItem {
  return {
    id: nextId(),
    customerName,
    number,
    deadline,
    dueDate: deadline,
    openCents,
    owedCents: openCents,
    reducibleCents: openCents,
    recipientName: null,
    kind: 'rechnung',
    status: 'ausgestellt',
    phone: '0555 01 00 00',
    daysOverdue: 0,
    creditCents: 0,
    expectedCreditCents: 0,
    agreedSkonto: null,
    setOffInvoiceCount: 0,
    ...more,
  };
}

function supplier(
  supplierName: string,
  number: string,
  deadline: string,
  openCents: number,
  more: Partial<SupplierOpenItem> = {},
): SupplierOpenItem {
  return {
    id: nextId(),
    supplierName,
    number,
    deadline,
    dueDate: deadline,
    openCents,
    owedCents: openCents,
    reducibleCents: openCents,
    kind: 'invoice',
    status: 'approved',
    phone: '0555 02 00 00',
    daysOverdue: 0,
    creditCents: 0,
    expectedCreditCents: 0,
    agreedSkonto: null,
    setOffInvoiceCount: 0,
    ...more,
  };
}

const credit = { deadline: null, openCents: 0 } as const;

window.uiContractOpenItems = {
  loading: false,
  failed: [],
  hasAny: true,
  total: null,
  customers: [
    customer('Gaststätte Alter Hafen', 'RE-2026-0131', '2026-12-04', 238000, {
      owedCents: 476000,
      reducibleCents: 476000,
      daysOverdue: 24,
      phone: '0555 01 20 31',
    }),
    customer('Familie Petersen', 'RE-2026-0136', '2026-12-16', 55335, {
      daysOverdue: 12,
      phone: '0555 01 77 90',
    }),
    customer('Autohaus Reinders', 'RE-2026-0138', '2026-12-27', 190400, {
      daysOverdue: 1,
      phone: '0555 01 40 18',
    }),
    customer('Sportverein Blau-Weiß Neuhausen', 'RE-2026-0145', '2026-12-30', 127449),
    customer('Hausverwaltung Lindenhof', 'RE-2026-0147', '2027-01-01', 595000, {
      recipientName: 'WEG Lindenhof 4 bis 12',
      kind: 'abschlagsrechnung',
      agreedSkonto: { until: '2026-12-29', basisPoints: 200, amountCents: 11900 },
    }),
    customer('Bäckerei Möhring', 'RE-2026-0148', '2027-01-04', 80325),
    customer('Familie Öztürk', 'RE-2026-0139', '2026-12-20', 0, {
      ...credit,
      status: 'storniert',
      owedCents: 0,
      creditCents: 32130,
    }),
  ],
  suppliers: [
    supplier('Kältebedarf Sonnwald GmbH', '2026-4410', '2026-12-29', 41293, {
      dueDate: '2026-12-23',
      daysOverdue: 5,
    }),
    supplier('Rohr & Ventil Kontor KG', '2026/11702', '2026-12-30', 214081, {
      dueDate: '2027-01-15',
      agreedSkonto: { until: '2026-12-30', amountCents: null, basisPoints: null },
    }),
    supplier('Nordlicht Haustechnik-Großhandel GmbH', 'NL-204377', '2026-12-31', 68400),
    supplier('Nordlicht Haustechnik-Großhandel GmbH', 'NL-204518', '2027-01-01', 148750, {
      dueDate: '2027-01-17',
      expectedCreditCents: 14637,
    }),
    supplier('Gerüstbau Ahrendsen', 'GA-5498', '2027-01-09', 119500),
    supplier('Nordlicht Haustechnik-Großhandel GmbH', 'GS-30098', '2027-01-09', 0, {
      ...credit,
      kind: 'credit_note',
      owedCents: -21420,
      setOffInvoiceCount: 2,
      creditCents: 21420,
    }),
  ],
  figures: {
    customer: { openCents: 1286509, overdueCents: 483735, itemCount: 7, overdueCount: 3 },
    supplier: { openCents: 592024, overdueCents: 41293, itemCount: 6, overdueCount: 1 },
  },
};

/** The rows the database would answer for the address. */
function pageOfWorld(query: OpenItemListQuery): OpenItemPage {
  const { customers, suppliers, hasAny, total } = window.uiContractOpenItems;
  const matches = (item: CustomerOpenItem | SupplierOpenItem): boolean =>
    (!query.overdueOnly || item.daysOverdue > 0) &&
    [item.number, 'customerName' in item ? item.customerName : item.supplierName]
      .join(' ')
      .toLowerCase()
      .includes(query.search.trim().toLowerCase());
  const answer = { page: query.page, hasAny };
  if (query.side === 'customer') {
    const items = customers.filter(matches);
    return { ...answer, side: 'customer', items, total: total ?? items.length };
  }
  const items = suppliers.filter(matches);
  return { ...answer, side: 'supplier', items, total: total ?? items.length };
}

/** The page's own composition, below the shell. */
function OpenItemsRoute(): ReactElement {
  const searchParams = useSearchParams();
  const [, readAgain] = useState(0);
  useEffect(() => {
    const read = (): void => readAgain((count) => count + 1);
    window.addEventListener(ROUTE_REFRESH_EVENT, read);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, read);
  }, []);
  const { loading, failed, figures } = window.uiContractOpenItems;
  if (loading) return <OpenItemsPageSkeleton />;
  const query = parseOpenItemListQuery(Object.fromEntries(searchParams));
  const shownFigures = failed.includes('figures') ? null : figures;
  return (
    <ListPage
      {...OPEN_ITEMS_HEAD}
      // Without figures the route's summary resolves to nothing, while null would say that it still loads.
      summary={shownFigures ? openItemSummary(query.side, shownFigures[query.side]) : ''}
    >
      <OpenItemsContent
        page={failed.includes('list') ? null : pageOfWorld(query)}
        figures={shownFigures}
        query={query}
      />
    </ListPage>
  );
}

export function OpenItemsContractFixture(): ReactElement {
  return (
    <BannerProvider>
      <ContractPathname value="/rechnungen/offene-posten">
        <main className="h-dvh overflow-hidden bg-background">
          <OpenItemsRoute />
        </main>
      </ContractPathname>
    </BannerProvider>
  );
}
