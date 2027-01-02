'use server';

import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { incomingRecordHref } from './list';
import { isReopeningRefusal } from './write-refusals';

const version = z.strictObject({
  organizationId: uuidSchema,
  invoiceId: uuidSchema,
  version: z.number().int().positive(),
  attemptKey: uuidSchema,
});
const decisionInput = version.extend({
  decision: z.enum(['approve', 'dispute', 'reject', 'reopen']),
  reason: z.string().trim().optional(),
});
const dayInput = version.extend({ day: z.iso.date().nullable() });
/** The page showed something else. Its answer brings the current state. */
const isOutdated = (code: string) => code === 'stale_version' || isReopeningRefusal(code);
type Input = z.output<typeof decisionInput> | z.output<typeof dayInput>;
type Result = ActionResult<{ version: number }>;
const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'invalid_input',
    'supplier_invoice_not_found',
    'stale_version',
    'reason_required',
    'decision_not_allowed',
    'supplier_missing',
    'amounts_do_not_add_up',
    'supplier_invoice_decided',
    'credit_still_expected',
    'credit_note_in_use',
    'supplier_invoice_set_off',
  ]),
);

async function writeInvoice(input: Input): Promise<Result> {
  let writeStarted = false;
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    const { userId, orgId } = caller.context;
    if (input.organizationId !== orgId) return { success: false, error: 'not_authorized' };
    // Each function checks the actor and locks this organization's invoice at the displayed version.
    const shared = {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_supplier_invoice_id: input.invoiceId,
      p_expected_version: input.version,
      p_attempt_key: input.attemptKey,
    };
    const db = createSupabaseAdminClient();
    writeStarted = true;
    const { data, error } =
      'decision' in input
        ? await db.rpc(
            'decide_supplier_invoice',
            rpcArgs('decide_supplier_invoice', {
              ...shared,
              p_decision: input.decision,
              p_reason: input.reason ?? null,
            }),
          )
        : await db.rpc(
            'set_supplier_invoice_skonto_day',
            rpcArgs('set_supplier_invoice_skonto_day', { ...shared, p_skonto_until: input.day }),
          );
    if (error || data !== input.version + 1) {
      if (error && isOutdated(error.message)) revalidatePath(incomingRecordHref(input.invoiceId));
      return refusal(error, 'unconfirmed', 'incoming invoice write failed');
    }
    revalidatePath(incomingRecordHref(input.invoiceId));
    revalidatePath('/rechnungen/eingang');
    revalidatePath('/rechnungen/offene-posten');
    return { success: true, version: data };
  } catch (error) {
    logError('incoming invoice write: unexpected error', error);
    return { success: false, error: writeStarted ? 'unconfirmed' : 'unexpected_error' };
  }
}

export async function decideIncomingInvoice(input: unknown): Promise<Result> {
  const parsed = decisionInput.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  if (parsed.data.decision !== 'approve' && !parsed.data.reason)
    return { success: false, error: 'reason_required' };
  return writeInvoice(parsed.data);
}

export async function saveSkontoDay(input: unknown): Promise<Result> {
  const parsed = dayInput.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  return writeInvoice(parsed.data);
}
