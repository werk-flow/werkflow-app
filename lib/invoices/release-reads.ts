import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { invoiceReleaseSchema, type InvoiceRelease } from './release';

/**
 * The organization's release setting and waiting count, and with
 * `invoiceId` that invoice's submission or last return. The page authorizes
 * Admin or Büro and resolves the organization first. A failed read throws.
 */
export async function readInvoiceRelease(
  organizationId: string,
  invoiceId: string | null,
): Promise<InvoiceRelease> {
  const selected = await createSupabaseAdminClient().rpc('get_invoice_release', {
    p_organization_id: organizationId,
    ...(invoiceId ? { p_invoice_id: invoiceId } : {}),
  });
  const parsed = invoiceReleaseSchema.safeParse(selected.data);
  if (selected.error || !parsed.success) throw new Error('invoice_release_read_failed');
  return parsed.data;
}
