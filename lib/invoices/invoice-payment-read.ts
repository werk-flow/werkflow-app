import 'server-only';

import { contactTelHref } from '@/lib/clients/contact-phone';
import { logError } from '@/lib/logging';
import { readInBatches } from '@/lib/supabase/query-batches';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { z } from '@/lib/zod';
import { invoicePaymentsOf, type InvoicePayments } from './invoice-payment-history';
import type { OpenItem, OpenItemSide } from './open-items';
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

const cents = z.number().int();
const balanceRow = z.object({
  owed_cents: cents,
  skonto_cents: cents,
  reduction_cents: cents,
  open_cents: cents,
  credit_cents: cents,
  held_cents: cents.default(0),
  held_credit_cents: cents.default(0),
});
/** What the payment dialog shows of an item. */
export type ItemBalance = Pick<OpenItem, 'openCents' | 'creditCents' | 'reducibleCents' | 'skontoCents'>;

/**
 * The amounts after a refused entry, in every state of the document: what is held while a supplier's
 * invoice is checked or disputed counts, as in the comparison that refused.
 */
export async function readItemBalance(
  actorId: string,
  orgId: string,
  side: OpenItemSide,
  invoiceId: string,
): Promise<ItemBalance | null> {
  try {
    const admin = createSupabaseAdminClient();
    const caller = { p_actor_id: actorId, p_organization_id: orgId };
    const { data, error } =
      side === 'customer'
        ? await admin.rpc('get_invoice_payments', { ...caller, p_invoice_id: invoiceId })
        : await admin.rpc('get_supplier_invoice_payments', { ...caller, p_supplier_invoice_id: invoiceId });
    if (error) throw error;
    const row = balanceRow.parse(data);
    return {
      openCents: row.open_cents + row.held_cents,
      creditCents: row.credit_cents + row.held_credit_cents,
      reducibleCents: Math.max(0, row.owed_cents - row.skonto_cents - row.reduction_cents),
      skontoCents: row.skonto_cents,
    };
  } catch (error) {
    logError('rechnung.balance_read_failed', error);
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
