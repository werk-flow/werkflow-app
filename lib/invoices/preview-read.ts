import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { readInvoice } from './reads';
import type { InvoiceDetail } from './types';

/** The positions the preview shows; the invoice's page has them all. */
const PREVIEW_POSITIONS = 5;

/** What the invoice list shows beside the previewed invoice: its amount as of the same read as its positions. */
export type InvoicePreview = Pick<
  InvoiceDetail,
  'grossCents' | 'issueDate' | 'serviceStart' | 'serviceEnd' | 'work'
> & {
  /** Who receives the invoice when that is not its customer; an issued one keeps the name it was issued to. */
  recipientName: string | null;
  positions: Pick<InvoiceDetail['lines'][number], 'name' | 'quantity' | 'unit' | 'netCents'>[];
  positionTotal: number;
};

/**
 * The dates, the billed work and the first positions of one invoice, for Admin and Büro. A background
 * read calls it, so it authorizes the caller itself. Another organization's invoice is not found.
 */
export async function readInvoicePreview(
  invoiceId: string,
): Promise<ActionResult<{ preview: InvoicePreview }>> {
  const caller = await resolveManagerContext();
  if (!caller.success) return caller;
  let invoice: InvoiceDetail | null;
  try {
    invoice = await readInvoice(caller.context.orgId, invoiceId);
  } catch (error) {
    logReadFailure('invoices.preview.read_failed', error);
    return { success: false, error: 'load_failed' };
  }
  if (!invoice) return { success: false, error: 'invoice_not_found' };
  const { grossCents, issueDate, serviceStart, serviceEnd, work, lines, client, recipient } = invoice;
  return {
    success: true,
    preview: {
      recipientName: recipient.id === client.id ? null : recipient.name,
      grossCents,
      issueDate,
      serviceStart,
      serviceEnd,
      work,
      positions: lines
        .slice(0, PREVIEW_POSITIONS)
        .map(({ name, quantity, unit, netCents }) => ({ name, quantity, unit, netCents })),
      positionTotal: lines.length,
    },
  };
}
