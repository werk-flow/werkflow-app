import 'server-only';

import { logError } from '@/lib/logging';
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

/** Only the two parties of the authorized invoice. A missing number never blocks the invoice. */
export async function readInvoicePhone(
  orgId: string,
  { client, recipient }: InvoiceDetail,
): Promise<string | null> {
  try {
    const { data, error } = await createSupabaseAdminClient()
      .from('clients')
      .select('id, phone')
      .eq('organization_id', orgId)
      .in('id', [recipient.id, client.id]);
    if (error) throw error;
    const phone = (id: string) => data.find((row) => row.id === id)?.phone?.trim();
    return phone(recipient.id) || phone(client.id) || null;
  } catch (error) {
    logError('rechnung.phone_read_failed', error);
    return null;
  }
}
