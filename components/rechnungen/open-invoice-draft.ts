'use client';

import dynamic from 'next/dynamic';

import { useRecordNavigation } from '@/components/shared/record-title';
import { invoiceDraftTitle, type InvoiceKind } from '@/lib/invoices/types';
import type { InvoiceDraft } from './invoice-draft';

let load: () => Promise<typeof InvoiceDraft>;

/**
 * The draft in scripts of its own: the other views of the invoice route never load them. The import is written
 * out inside `dynamic`: only then does the server name the scripts in the page it sends.
 */
export const LazyInvoiceDraft = dynamic(
  (load = () => import('./invoice-draft').then((mod) => mod.InvoiceDraft)),
);

/**
 * Loads the draft ahead of its page, through the import `LazyInvoiceDraft` waits for. Any other import of the
 * draft gets scripts of its own, and the page then loads the draft a second time.
 */
export const loadInvoiceDraft = () => load();

/**
 * What a control does right before it opens a draft: the draft's scripts load beside the page's data, not
 * after it, and the page waits in the shape of the form instead of an issued invoice's.
 */
export function useInvoiceDraftOpening() {
  const remember = useRecordNavigation();
  return (invoiceId: string, kind: InvoiceKind) => {
    void loadInvoiceDraft();
    remember?.(`/rechnungen/${invoiceId}`, invoiceDraftTitle(kind), 'form');
  };
}
