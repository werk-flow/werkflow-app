import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { customerPaymentTermsSchema, type CustomerPaymentTerms } from './customer-payment-terms';

/**
 * A customer's Zahlungsbedingungen: its own, the organization's, and the ones
 * a new invoice draft to it starts with. The one reader of a customer's terms;
 * the caller has established Admin or Büro of the organization. A failed read
 * throws: it never becomes the organization's terms silently.
 */
export async function readCustomerPaymentTerms(
  organizationId: string,
  clientId: string,
): Promise<CustomerPaymentTerms> {
  const { data, error } = await createSupabaseAdminClient().rpc('get_client_payment_terms', {
    p_organization_id: organizationId,
    p_client_id: clientId,
  });
  const parsed = customerPaymentTermsSchema.safeParse(data);
  if (error || !parsed.success) throw new Error('client_payment_terms_read_failed');
  return parsed.data;
}
