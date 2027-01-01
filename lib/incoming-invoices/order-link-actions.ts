'use server';

import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/lib/action-result';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { incomingRecordHref } from './list';
import { invoiceOrderRefusals } from './order-link-refusals';

const request = z.strictObject({ invoiceId: uuidSchema, orderId: uuidSchema, attemptKey: uuidSchema });
const refused = writeRefusalFor(new Set([...Object.keys(invoiceOrderRefusals), 'not_authorized']));

export async function linkSupplierInvoiceOrder(input: z.input<typeof request>): Promise<ActionResult> {
  const auth = await resolveActionContext();
  if (!auth.success) return auth;
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  const parsed = request.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { invoiceId, orderId, attemptKey } = parsed.data;
  const { data, error } = await createSupabaseAdminClient().rpc(
    'link_supplier_invoice_order',
    rpcArgs('link_supplier_invoice_order', {
      p_actor_id: auth.context.userId,
      p_organization_id: auth.context.orgId,
      p_supplier_invoice_id: invoiceId,
      p_order_id: orderId,
      p_attempt_key: attemptKey,
    }),
  );
  if (error || !uuidSchema.safeParse(data).success)
    return refused(error, 'save_failed', 'linkSupplierInvoiceOrder failed');
  revalidatePath(incomingRecordHref(invoiceId));
  revalidatePath('/rechnungen/eingang');
  revalidatePath('/rechnungen/offene-posten');
  return { success: true };
}
