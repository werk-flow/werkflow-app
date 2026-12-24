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

export type InvoiceDeliveryState = {
  /** Null when the read failed. */
  list: DeliveryList | null;
  /** The recipient's preferred channel; null for a cancelled invoice, which takes no further send. */
  sendMode: 'email' | 'post' | null;
};

/** An issued invoice's deliveries and how it goes out next. It never rejects: „Versand“ shows its own failure. */
export async function readInvoiceDeliveryState(
  caller: Pick<ActionContext, 'orgId' | 'isManagerOrAbove'>,
  invoice: Pick<InvoiceDetail, 'id' | 'status' | 'recipient'>,
): Promise<InvoiceDeliveryState> {
  const canSend = caller.isManagerOrAbove && invoice.status === 'ausgestellt';
  const [list, delivery] = await Promise.all([
    readDocumentDeliveries(caller.orgId, { kind: 'invoice', id: invoice.id }).catch((error: unknown) => {
      logError('rechnung.versand_read_failed', error);
      return null;
    }),
    canSend
      ? readInvoiceRecipientDelivery(caller.orgId, invoice.recipient.id).catch((error: unknown) => {
          logError('rechnung.versand_vorschlag_read_failed', error);
          return null;
        })
      : null,
  ]);
  return { list, sendMode: canSend ? (delivery?.invoice_delivery === 'post' ? 'post' : 'email') : null };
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
