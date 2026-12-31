import 'server-only';
import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';

const datevDetails = z.object({
  holder_kind: z.enum(['company', 'person']),
  name: z.string().nullable(),
  first_name: z.string().nullable(),
  street: z.string().nullable(),
  address_addition: z.string().nullable(),
  postal_code: z.string().nullable(),
  city: z.string().nullable(),
  country_code: z.string().nullable(),
  vat_id: z.string().nullable(),
});
export const customerNumberInputSchema = z.object({
  organizationId: uuidSchema,
  clientId: uuidSchema,
  attemptKey: uuidSchema,
  version: z.number().int().min(0).max(2147483646),
  number: z
    .string()
    .trim()
    .regex(/^[1-9]\d{4,8}$/),
  details: datevDetails.nullable(),
});
const customer = z.object({
  client_id: uuidSchema,
  customer_number: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  ambiguous: z.boolean().optional(),
  name: z.string(),
  documents: z.number().int().nonnegative(),
  account: datevDetails
    .extend({ version: z.number().int().positive(), account_number: z.string() })
    .nullable(),
});
export const proposedCustomer = customer.extend({ proposed_number: z.string().nullable() });
export type AccountingCustomer = z.infer<typeof customer>;
const results = z.object({
  numbered_count: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  rows: z.array(customer),
});
export async function searchAccountingCustomers({
  organizationId,
  search,
}: {
  organizationId: string;
  search: string;
}): Promise<ActionResult<z.infer<typeof results>>> {
  const auth = await resolveActionContextFor(organizationId);
  if (!auth.success) return auth;
  if (!canDoOfficeWork(auth.context.role)) return { success: false, error: 'not_authorized' };
  try {
    const { data, error } = await createSupabaseAdminClient().rpc('search_accounting_customers', {
      p_actor_id: auth.context.userId,
      p_organization_id: auth.context.orgId,
      p_search: search,
    });
    if (error) throw error;
    return { success: true, ...results.parse(data) };
  } catch (error) {
    logError('searchAccountingCustomers: read failed', error);
    return { success: false, error: 'load_failed' };
  }
}
