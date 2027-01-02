import { parseClientListQuery, type ClientListQuery } from '@/lib/ui/client-list-query';
import { invoiceListFilterSchema, type InvoiceListEntry, type InvoiceListFilter } from './types';

export type InvoiceListQuery = ClientListQuery<InvoiceListFilter>;

export type InvoicePage = {
  entries: InvoiceListEntry[];
  /** Invoices that match the filters and the search, before the page boundary. */
  total: number;
  /** False while the organization (or the filtered customer) has no invoice at all. */
  hasAnyInvoice: boolean;
  /** How many of the organization's drafts wait for the Admin's release, whatever the filters. */
  waitingCount: number;
};

/** URL state of `/rechnungen`. */
export const parseInvoiceListQuery = (
  params: Record<string, string | string[] | undefined>,
): InvoiceListQuery => parseClientListQuery(params, invoiceListFilterSchema);
