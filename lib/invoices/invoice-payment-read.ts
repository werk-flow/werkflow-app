import 'server-only';

import { contactTelHref } from '@/lib/clients/contact-phone';
import { logError } from '@/lib/logging';
import { readInBatches } from '@/lib/supabase/query-batches';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { invoicePaymentsOf, type InvoicePayments } from './invoice-payment-history';
import type { InvoiceDetail } from './types';

export async function readInvoicePayments(
  actorId: string,
  orgId: string,
  invoiceId: string,
): Promise<InvoicePayments | null> {
  try {
    const { data, error } = await createSupabaseAdminClient().rpc('get_invoice_payments', {
      p_actor_id: actorId,
      p_organization_id: orgId,
      p_invoice_id: invoiceId,
    });
    if (error) throw error;
    return invoicePaymentsOf(data, invoiceId);
  } catch (error) {
    logError('rechnung.payments_read_failed', error);
    return null;
  }
}

export type InvoicePhone = { phone: string; href: string } | null | 'failed';

/** Only the two parties of the authorized invoice. A missing number never blocks the invoice. */
export async function readInvoicePhone(
  orgId: string,
  { client, recipient }: InvoiceDetail,
): Promise<InvoicePhone> {
  try {
    const parties = [recipient.id, client.id];
    const { data, error } = await readInBatches(parties, (batch) =>
      createSupabaseAdminClient()
        .from('clients')
        .select('id, phone')
        .eq('organization_id', orgId)
        .in('id', batch),
    );
    if (error) throw error;
    for (const id of parties) {
      const phone = data.find((row) => row.id === id)?.phone?.trim();
      const href = phone && contactTelHref(phone);
      if (phone && href) return { phone, href };
    }
    return null;
  } catch (error) {
    logError('rechnung.phone_read_failed', error);
    return 'failed';
  }
}
