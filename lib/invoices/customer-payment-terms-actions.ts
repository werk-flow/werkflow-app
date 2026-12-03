'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { saveCustomerPaymentTermsSchema, type SaveCustomerPaymentTermsInput } from './customer-payment-terms';

// The refusals save_client_payment_terms raises.
const refusal = writeRefusalFor(new Set(['client_not_found', 'client_archived', 'stale_version']));
const answerSchema = z.object({
  version: z.number().int().positive(),
  clientId: uuidSchema,
  updatedAt: z.string(),
});

/**
 * Saves a customer's own Zahlungsziel and Skonto, or „wie in den
 * Einstellungen“, from the version the form was filled from. Admin and Büro;
 * the database checks the role again under its lock. A new invoice draft to
 * this customer as Rechnungsempfänger starts with them; an existing draft
 * keeps its terms.
 */
export async function saveCustomerPaymentTerms(
  rawInput: SaveCustomerPaymentTermsInput,
): Promise<ActionResult<{ version: number; clientId: string; updatedAt: string }>> {
  const parsed = saveCustomerPaymentTermsSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
    const { orgId, userId } = caller.context;
    const { data, error } = await createSupabaseAdminClient().rpc(
      'save_client_payment_terms',
      rpcArgs('save_client_payment_terms', {
        p_actor_id: userId,
        p_organization_id: orgId,
        p_client_id: input.clientId,
        p_expected_version: input.expectedVersion,
        p_terms: input.terms,
      }),
    );
    const saved = answerSchema.safeParse(data);
    if (error || !saved.success) {
      const failure = refusal(
        error,
        'save_failed',
        'saveCustomerPaymentTerms: save_client_payment_terms failed',
      );
      // The answer carries the page with the other session's terms, so the dialog reopens on them.
      if (failure.error === 'stale_version') revalidatePath(`/kunden/${input.clientId}`);
      return failure;
    }
    // The customer page renders the new terms into this answer; another session hears it through Realtime.
    revalidatePath(`/kunden/${input.clientId}`);
    // The customer row's stamp names the echo of this save, which the saving tab skips.
    const { version, clientId, updatedAt } = saved.data;
    return { success: true, version, clientId, updatedAt };
  } catch (error) {
    logError('saveCustomerPaymentTerms: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
