import 'server-only';

import type { Tables } from '@werkflow/database-types';
import { readDeliverySender } from '@/lib/delivery/document-delivery';
import { recipientSchema, type DeliveryList, type DeliveryMailDefaults } from '@/lib/delivery/delivery-types';
import { readDocumentDeliveries } from '@/lib/delivery/reads';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { loggedRead } from '@/lib/data/read-request-cache';
import { readRecipientEmail } from '@/lib/delivery/recipient-email';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { formatGermanDate } from '@/lib/utils';
import type { InvoiceDetail } from './types';

/** The invoice recipient's current channel, alongside the editable mail proposal. */
export type InvoiceMailDefaults = DeliveryMailDefaults & { preferPost: boolean };

/** Delivery settings of the frozen recipient of an invoice the caller already authorized. */
async function readInvoiceRecipientDelivery(
  organizationId: string,
  recipientId: string,
): Promise<Pick<Tables<'clients'>, 'invoice_email' | 'invoice_delivery'> | null> {
  const client = await loggedRead(
    'readInvoiceRecipientDelivery: customer delivery read failed',
    createSupabaseAdminClient()
      .from('clients')
      .select('invoice_email, invoice_delivery')
      .eq('organization_id', organizationId)
      .eq('id', recipientId)
      .maybeSingle(),
  );
  if (client.error) throw new Error('recipient_email_read_failed');
  return client.data;
}

export type SendMode = 'email' | 'post' | 'unknown';

export type InvoiceDeliveryState = {
  /** Null when the read failed. */
  list: (DeliveryList & { earlierSent?: boolean }) | null;
  /** The recipient's preferred channel, unknown when its read failed; null for a cancelled invoice: no further send. */
  sendMode: SendMode | null;
};

/** An older successful send still counts when the newest fifty attempts all failed. */
async function invoiceSends(orgId: string, invoiceId: string) {
  const list = await readDocumentDeliveries(orgId, { kind: 'invoice', id: invoiceId });
  if (list.total <= list.entries.length || list.entries.some((entry) => entry.state === 'sent')) return list;
  const { data, error } = await createSupabaseAdminClient()
    .from('document_deliveries')
    .select('id')
    .eq('organization_id', orgId)
    .eq('invoice_id', invoiceId)
    .eq('state', 'sent')
    .limit(1);
  if (error) throw error;
  return { ...list, earlierSent: data.length > 0 };
}

/** An issued invoice's deliveries and how it goes out next. It never rejects: „Versand“ shows its own failure. */
export async function readInvoiceDeliveryState(
  caller: Pick<ActionContext, 'orgId' | 'isManagerOrAbove'>,
  invoice: Pick<InvoiceDetail, 'id' | 'status' | 'recipient'>,
): Promise<InvoiceDeliveryState> {
  const canSend = caller.isManagerOrAbove && invoice.status === 'ausgestellt';
  const [list, sendMode] = await Promise.all([
    invoiceSends(caller.orgId, invoice.id).catch((error: unknown) => {
      logError('rechnung.versand_read_failed', error);
      return null;
    }),
    canSend
      ? readInvoiceRecipientDelivery(caller.orgId, invoice.recipient.id).then(
          (delivery): SendMode => (delivery?.invoice_delivery === 'post' ? 'post' : 'email'),
          (error: unknown): SendMode => {
            logError('rechnung.versand_vorschlag_read_failed', error);
            return 'unknown';
          },
        )
      : null,
  ]);
  return { list, sendMode };
}

/** An editable email proposal for the invoice's frozen recipient. */
export async function readInvoiceMailDefaults(
  caller: Pick<ActionContext, 'userId' | 'orgId' | 'isManagerOrAbove'>,
  invoice: Pick<InvoiceDetail, 'invoiceNumber' | 'issueDate' | 'grossCents' | 'recipient'>,
): Promise<InvoiceMailDefaults> {
  if (!caller.isManagerOrAbove) throw new Error('not_authorized');
  const [sender, client] = await Promise.all([
    readDeliverySender(caller),
    readInvoiceRecipientDelivery(caller.orgId, invoice.recipient.id),
  ]);
  if (!sender) throw new Error('delivery_sender_read_failed');
  const mailbox = recipientSchema.safeParse(client?.invoice_email?.trim());
  const recipient = mailbox.success
    ? mailbox.data
    : await readRecipientEmail(caller.orgId, { clientId: invoice.recipient.id });
  const number = invoice.invoiceNumber ?? '';
  const dated = invoice.issueDate ? ` vom ${formatGermanDate(invoice.issueDate)}` : '';
  return {
    recipient,
    preferPost: client?.invoice_delivery === 'post',
    subject: `Rechnung ${number} – ${sender.name}`,
    text: [
      'Guten Tag,',
      `anbei die Rechnung ${number}${dated} über ${formatEuroCents(invoice.grossCents)}. Vielen Dank für den Auftrag.`,
      `Mit freundlichen Grüßen\n${sender.name}`,
    ].join('\n\n'),
  };
}
