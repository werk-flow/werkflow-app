import { parseListPage } from '@/lib/ui/list-pagination';
import type { InvoiceKind, ISSUED_STATUSES } from './types';

// The open items of „Offene Posten“: what a customer or a supplier still owes or is owed. The database answers
// every amount in cents (supabase/migrations/20271222120039_answer_open_items_and_set_off_credits.sql).

export type OpenItemSide = 'customer' | 'supplier';

export type OpenItemListQuery = {
  side: OpenItemSide;
  overdueOnly: boolean;
  search: string;
  page: number;
};

export type OpenItem = CustomerOpenItem | SupplierOpenItem;

type OpenItemFacts = {
  agreedSkonto: { until: string; basisPoints: number | null; amountCents: number | null } | null;
  setOffInvoiceCount: number;
  id: string;
  number: string | null;
  phone: string | null;
  dueDate: string | null;
  /** The day the office acts by: a supplier's last day for Skonto until it has passed, then the due day. */
  deadline: string | null;
  daysOverdue: number;
  /** The whole amount of the document. */
  owedCents: number;
  /** What can still be settled by Skonto or Nachlass after previous reductions. */
  reducibleCents: number;
  skontoCents: number;
  openCents: number;
  /** What is owed back. An item has either an open amount or a credit. */
  creditCents: number;
  /** The credit note the office still expects from the supplier for this invoice. */
  expectedCreditCents: number;
};

export type CustomerOpenItem = OpenItemFacts & {
  kind: InvoiceKind;
  status: (typeof ISSUED_STATUSES)[number];
  customerName: string;
  /** The Rechnungsempfänger's name when it is not the customer. */
  recipientName: string | null;
};

export type SupplierOpenItem = OpenItemFacts & {
  kind: 'invoice' | 'credit_note';
  /** `rejected`: money recorded on a rejected invoice is to come back. */
  status: 'approved' | 'rejected';
  supplierName: string | null;
};

export type OpenItemPage = {
  /** The page the rows are of: the last one when the address names a page past the end. */
  page: number;
  /** Items that match the filters and the search, before the page boundary. */
  total: number;
  /** False while the side never had an issued or approved invoice. */
  hasAny: boolean;
} & ({ side: 'customer'; items: CustomerOpenItem[] } | { side: 'supplier'; items: SupplierOpenItem[] });

export type OpenItemFigure = {
  openCents: number;
  overdueCents: number;
  itemCount: number;
  overdueCount: number;
};
export type OpenItemFigures = Record<OpenItemSide, OpenItemFigure>;

/** URL state of `/rechnungen/offene-posten`; an unknown value falls back to every open item of the customers. */
export function parseOpenItemListQuery(
  params: Record<string, string | string[] | undefined>,
): OpenItemListQuery {
  const search = params.q;
  const page = params.page;
  return {
    side: params.bei === 'lieferanten' ? 'supplier' : 'customer',
    overdueOnly: params.frist === 'ueberfaellig',
    search: typeof search === 'string' ? search.slice(0, 250) : '',
    page: parseListPage(typeof page === 'string' ? page : undefined),
  };
}

/** The address of a query; what the page opens with stays out of it. */
export function openItemListParams(query: OpenItemListQuery): Record<string, string | number | null> {
  return {
    bei: query.side === 'supplier' ? 'lieferanten' : null,
    frist: query.overdueOnly ? 'ueberfaellig' : null,
    q: query.search || null,
    page: query.page > 1 ? query.page : null,
  };
}

/** „7 offene Posten bei Kunden, 3 überfällig“ */
export function openItemSummary(side: OpenItemSide, { itemCount, overdueCount }: OpenItemFigure): string {
  const items = `${itemCount} ${itemCount === 1 ? 'offener' : 'offene'} Posten`;
  const overdue = overdueCount > 0 ? `, ${overdueCount} überfällig` : '';
  return `${items} bei ${side === 'customer' ? 'Kunden' : 'Lieferanten'}${overdue}`;
}
