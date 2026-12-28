'use server';
import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { logError } from '@/lib/logging';
import { accountHolderLabel } from './customer-number';
import { datevDetails, searchAccountingCustomers } from './customer-number-read';

const inputSchema = z.object({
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
const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'invalid_input',
    'stale_version',
    'invalid_country_code',
    'account_numbers_used_up',
  ]),
);
type Taken = ActionFailure<'account_number_taken'> & { owner?: string };

// The batch writer identifies conflicts by number. The single-account writer has no
// detail. Only name an exact, current match from this office's own search.
async function takenNumber(input: z.infer<typeof inputSchema>, detail: string): Promise<Taken> {
  const taken: Taken = { success: false, error: 'account_number_taken' };
  if (!input.details) {
    try {
      if (!z.array(z.string()).parse(JSON.parse(detail)).includes(input.number)) return taken;
    } catch (error) {
      logError('saveCustomerNumber: unreadable conflict', error);
      return taken;
    }
  }
  const matches = await searchAccountingCustomers({
    organizationId: input.organizationId,
    search: input.number,
  });
  if (!matches.success) return taken;
  const owner = matches.rows.find(
    (row) => row.client_id !== input.clientId && row.account?.account_number === input.number,
  );
  return owner ? { ...taken, owner: accountHolderLabel(owner) } : taken;
}

export async function saveCustomerNumber(input: z.infer<typeof inputSchema>): Promise<ActionResult | Taken> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { organizationId, clientId, attemptKey, version, number, details } = parsed.data;
  const auth = await resolveActionContextFor(organizationId);
  if (!auth.success) return auth;
  if (!canDoOfficeWork(auth.context.role)) return { success: false, error: 'not_authorized' };
  const actor = {
    p_actor_id: auth.context.userId,
    p_organization_id: auth.context.orgId,
    p_attempt_key: attemptKey,
  };
  try {
    const admin = createSupabaseAdminClient();
    const outcome = details
      ? await admin.rpc(
          'save_accounting_partner_account',
          rpcArgs('save_accounting_partner_account', {
            ...actor,
            p_client_id: clientId,
            p_supplier_id: null,
            p_expected_version: version,
            p_values: { ...details, account_number: number },
          }),
        )
      : await admin.rpc(
          'save_accounting_numbers',
          rpcArgs('save_accounting_numbers', {
            ...actor,
            p_numbers: [{ client_id: clientId, expected_version: version, account_number: number }],
          }),
        );
    const { error, data } = outcome;
    if (error?.message === 'account_number_taken') return await takenNumber(parsed.data, error.details);
    if (error || data === null) return refusal(error, 'update_failed', 'saveCustomerNumber: write failed');
    return { success: true };
  } catch (error) {
    logError('saveCustomerNumber: write failed', error);
    return { success: false, error: 'update_failed' };
  }
}
