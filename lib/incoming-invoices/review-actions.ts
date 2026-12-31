'use server';

import { revalidatePath } from 'next/cache';
import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { readCompleteRows, LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { incomingRecordHref } from './list';
import { duplicateRefusal, type DuplicateRefusal } from './receive';
import { readInvoiceForReview } from './record-read';
import { invoiceRecordSchema, type InvoiceRecord } from './record-schema';
import { invoiceReviewSchema } from './review-input';
import { buildInvoiceRevision } from './typed-values';

const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'supplier_invoice_not_found',
    'supplier_invoice_decided',
    'supplier_not_found',
    'invalid_input',
    'reason_required',
  ]),
);
type Result =
  | ActionResult<{ version: number }>
  | DuplicateRefusal
  | (ActionFailure<'stale_version'> & { current: InvoiceRecord });

// Only a committed attempt can replay on an older version. Rebuild its original arguments so
// claim_write_attempt can distinguish a lost answer from new edits under the same key.
async function replayBase(
  orgId: string,
  userId: string,
  current: InvoiceRecord,
  version: number,
  key: string,
) {
  const admin = createSupabaseAdminClient();
  const event = await admin
    .from('supplier_invoice_events')
    .select('version')
    .eq('organization_id', orgId)
    .eq('supplier_invoice_id', current.id)
    .eq('actor_id', userId)
    .eq('attempt_key', key)
    .eq('event_type', 'reviewed')
    .maybeSingle();
  if (event.error) throw event.error;
  if (!event.data || event.data.version !== version + 1) return undefined;
  const { data, error } = await admin
    .from('supplier_invoice_revisions')
    .select('*')
    .eq('organization_id', orgId)
    .eq('supplier_invoice_id', current.id)
    .lte('version', version)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const taxes = await readCompleteRows(
    (from, to) =>
      admin
        .from('supplier_invoice_taxes')
        .select('tax_category,tax_rate_basis_points,net_cents,tax_cents')
        .eq('organization_id', orgId)
        .eq('revision_id', data.id)
        .order('tax_rate_basis_points', { ascending: false, nullsFirst: false })
        .order('tax_category')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (taxes.error) throw taxes.error;
  // Lines never change in the editor. The original decimal strings come from the authorized reader.
  return invoiceRecordSchema.shape.values
    .unwrap()
    .strip()
    .parse({ ...data, taxes: taxes.data, lines: current.values?.lines, supplier_name: null });
}

function staleReview(current: InvoiceRecord): Result {
  revalidatePath(incomingRecordHref(current.id));
  return { success: false, error: 'stale_version', current };
}

export async function reviewIncomingInvoice(raw: unknown): Promise<Result> {
  const parsed = invoiceReviewSchema.safeParse(raw);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContext();
  if (!auth.success) return auth;
  const { orgId, userId, isManagerOrAbove } = auth.context;
  const { organizationId, invoiceId, version, attemptKey, edits, duplicateOf } = parsed.data;
  if (!isManagerOrAbove || orgId !== organizationId) return { success: false, error: 'not_authorized' };
  try {
    const current = await readInvoiceForReview(userId, orgId, invoiceId);
    if (current === 'missing') return { success: false, error: 'supplier_invoice_not_found' };
    const saved =
      version === current.version
        ? current.values
        : await replayBase(orgId, userId, current, version, attemptKey);
    if (saved === undefined) return staleReview(current);
    if (version === current.version && (current.state === 'approved' || current.state === 'rejected'))
      return { success: false, error: 'supplier_invoice_decided' };
    const next = buildInvoiceRevision(saved, edits);
    if (!next.ok) return { success: false, error: 'invalid_input' };
    const admin = createSupabaseAdminClient();
    if (edits.supplier && 'id' in edits.supplier && edits.supplier.id) {
      const supplier = await admin
        .from('inventory_suppliers')
        .select('id')
        .eq('organization_id', orgId)
        .eq('id', edits.supplier.id)
        .maybeSingle();
      if (supplier.error) throw supplier.error;
      if (!supplier.data) return { success: false, error: 'supplier_not_found' };
    }
    const source =
      saved && Object.keys(edits).every((key) => key === 'supplier') ? saved.value_source : 'typed';
    const { data, error } = await admin.rpc(
      'review_supplier_invoice',
      rpcArgs('review_supplier_invoice', {
        p_actor_id: userId,
        p_organization_id: orgId,
        p_supplier_invoice_id: invoiceId,
        p_expected_version: version,
        p_attempt_key: attemptKey,
        p_value_source: source,
        p_values: next.values,
        p_duplicate_of_ids: duplicateOf?.invoiceIds ?? [],
        p_duplicate_reason: duplicateOf?.reason ?? null,
      }),
    );
    if (error?.message === 'supplier_invoice_duplicate')
      return await duplicateRefusal({ admin, orgId, userId }, error.details);
    if (error?.message === 'stale_version' || error?.message === 'attempt_changed') {
      const latest = await readInvoiceForReview(userId, orgId, invoiceId);
      if (latest === 'missing') return { success: false, error: 'supplier_invoice_not_found' };
      return staleReview(latest);
    }
    if (error || data !== version + 1)
      return refusal(error, 'save_failed', 'reviewIncomingInvoice: write failed');
    revalidatePath(incomingRecordHref(invoiceId));
    revalidatePath('/rechnungen/eingang');
    revalidatePath('/rechnungen/offene-posten');
    return { success: true, version: data };
  } catch (error) {
    logError('reviewIncomingInvoice: review failed', error);
    return { success: false, error: 'save_failed' };
  }
}
