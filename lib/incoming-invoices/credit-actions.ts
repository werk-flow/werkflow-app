'use server';

import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/lib/action-result';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { approvedNotes, type ApprovedNote } from './credit-reads';
import { incomingRecordHref } from './list';

const positive = z.number().int().positive();
const reason = z.string().trim().min(1);
const target = z.strictObject({ organizationId: uuidSchema, expectedId: uuidSchema });
const request = z.strictObject({ organizationId: uuidSchema, invoiceId: uuidSchema, attemptKey: uuidSchema });
const settlement = request.extend({ expectedId: uuidSchema, open: positive });
const inputSchema = z.discriminatedUnion('kind', [
  request.extend({ kind: z.literal('expect'), version: positive, gross: positive, reason }),
  settlement.extend({ kind: z.literal('giveUp'), reason }),
  settlement.extend({
    kind: z.literal('assign'),
    noteId: uuidSchema,
    version: positive,
    covered: positive,
    setOff: z.number().int().nonnegative(),
    approve: z.boolean(),
  }),
]);
type Input = z.output<typeof inputSchema>;
export type CreditIntent = Input extends infer T
  ? T extends Input
    ? Omit<T, 'attemptKey' | 'organizationId'>
    : never
  : never;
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
    'supplier_invoice_not_approved',
    'credit_exceeds_invoice',
    'expected_credit_not_found',
    'expected_credit_changed',
    'expected_credit_not_open',
    'credit_note_not_approved',
    'supplier_mismatch',
    'not_a_credit_note',
    'credit_note_used_up',
    'open_amount_changed',
    'supplier_invoice_is_credit_note',
    'set_off_exceeds_open',
  ]),
);

export async function readApprovedNotes(raw: unknown): Promise<ActionResult<{ notes: ApprovedNote[] }>> {
  const parsed = target.safeParse(raw);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const caller = await resolveManagerContext();
  if (!caller.success) return caller;
  const { orgId, userId } = caller.context;
  if (parsed.data.organizationId !== orgId) return { success: false, error: 'not_authorized' };
  const { data, error } = await createSupabaseAdminClient().rpc('get_credit_notes_for_expected_credit', {
    p_actor_id: userId,
    p_organization_id: orgId,
    p_expected_credit_id: parsed.data.expectedId,
  });
  const result = approvedNotes.safeParse(data);
  if (error || !result.success) return refusal(error, 'load_failed', 'approved credit notes unavailable');
  return { success: true, notes: result.data };
}

export async function writeInvoiceCredit(raw: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const caller = await resolveManagerContext();
  if (!caller.success) return caller;
  const { orgId, userId } = caller.context;
  const input = parsed.data;
  if (input.organizationId !== orgId) return { success: false, error: 'not_authorized' };
  const { data, error } = await save(input, userId, orgId);
  const id = uuidSchema.safeParse(data);
  revalidatePath(incomingRecordHref(input.invoiceId));
  if (input.kind === 'assign') revalidatePath(incomingRecordHref(input.noteId));
  if (error || !id.success) return refusal(error, 'unconfirmed', 'invoice credit write failed');
  revalidatePath('/rechnungen/eingang');
  revalidatePath('/rechnungen/offene-posten');
  return { success: true, id: id.data };
}

function save(value: Input, userId: string, orgId: string) {
  const actor = { p_actor_id: userId, p_attempt_key: value.attemptKey };
  const db = createSupabaseAdminClient();
  // The transaction verifies the supplier and all reviewed amounts under both document locks.
  if (value.kind === 'expect')
    return db.rpc('expect_supplier_credit', {
      ...actor,
      p_organization_id: orgId,
      p_supplier_invoice_id: value.invoiceId,
      p_expected_version: value.version,
      p_approve: true,
      p_gross_cents: value.gross,
      p_reason: value.reason,
    });
  const base = { ...actor, p_expected_credit_id: value.expectedId, p_expected_open_cents: value.open };
  if (value.kind === 'giveUp')
    return db.rpc('settle_expected_supplier_credit', {
      ...base,
      p_organization_id: orgId,
      p_kind: 'given_up',
      p_reason: value.reason,
    });
  return db.rpc('assign_supplier_credit_note', {
    ...base,
    p_organization_id: orgId,
    p_credit_note_id: value.noteId,
    p_credit_note_version: value.version,
    p_expected_covered_cents: value.covered,
    p_expected_set_off_cents: value.setOff,
    p_approve: value.approve,
  });
}
