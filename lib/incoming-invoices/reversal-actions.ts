'use server';

import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isConfirmedWriteRefusal, writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { incomingRecordHref } from './list';

const request = z.strictObject({
  kind: z.enum(['order', 'assignment', 'setOff']),
  organizationId: uuidSchema,
  invoiceId: uuidSchema,
  entryId: uuidSchema,
  /** The document on the other side. It only names a page to refresh. */
  otherId: uuidSchema.optional(),
  reason: z.string().trim(),
  attemptKey: uuidSchema,
});
type Input = z.output<typeof request>;
const refused = writeRefusalFor(
  new Set([
    'not_authorized',
    'invalid_input',
    'reason_required',
    'supplier_invoice_not_found',
    'link_not_found',
    'entry_not_found',
    'expected_credit_not_found',
    'set_off_not_found',
  ]),
);

function write(input: Input, userId: string, orgId: string) {
  const db = createSupabaseAdminClient();
  // Each function checks that the entry belongs to this document of this organization.
  const shared = {
    p_actor_id: userId,
    p_organization_id: orgId,
    p_attempt_key: input.attemptKey,
    p_supplier_invoice_id: input.invoiceId,
    p_reason: input.reason,
  };
  if (input.kind === 'order')
    return db.rpc('unlink_supplier_invoice_order', { ...shared, p_link_id: input.entryId });
  if (input.kind === 'assignment')
    return db.rpc('reverse_expected_supplier_credit_entry', { ...shared, p_entry_id: input.entryId });
  return db.rpc('reverse_supplier_credit_set_off', { ...shared, p_set_off_id: input.entryId });
}

/** `save_failed` wrote nothing. `unconfirmed` leaves open whether the reversal was written. */
export async function reverseInvoiceEntry(raw: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = request.safeParse(raw);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  if (!input.reason) return { success: false, error: 'reason_required' };
  const caller = await resolveManagerContext();
  if (!caller.success) return caller;
  const { orgId, userId } = caller.context;
  if (input.organizationId !== orgId) return { success: false, error: 'not_authorized' };
  try {
    const { data, error } = await write(input, userId, orgId);
    const id = uuidSchema.safeParse(data);
    for (const document of [input.invoiceId, input.otherId])
      if (document) revalidatePath(incomingRecordHref(document));
    revalidatePath('/rechnungen/eingang');
    revalidatePath('/rechnungen/offene-posten');
    if (!error && id.success) return { success: true, id: id.data };
    return refused(
      error,
      isConfirmedWriteRefusal(error) ? 'save_failed' : 'unconfirmed',
      'invoice entry reversal failed',
    );
  } catch (error) {
    logError('invoice entry reversal: unexpected error', error);
    return { success: false, error: 'unconfirmed' };
  }
}
