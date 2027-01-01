'use server';

import { revalidatePath } from 'next/cache';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { issueSnapshotSchema } from '@/lib/invoices/issue-model';
import type { NumberDraft } from '@/lib/settings/customer-number';
import { logError } from '@/lib/logging';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { customerNumberInputSchema, proposedCustomer } from '@/lib/settings/customer-number-read';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isConfirmedWriteRefusal, writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { readFrozenHandover } from './handover-read';
import { endedAccountingMonth } from './month-preview';
import { previewForPeriod } from './month-read';

const partners = z.object({
  organizationId: uuidSchema,
  clientIds: z.array(uuidSchema).min(1),
  invoiceId: uuidSchema.optional(),
});
const mapping = z.object({ settings: z.object({ account_length: z.number().int().min(4).max(8) }) });
const batch = customerNumberInputSchema.pick({ organizationId: true, attemptKey: true }).extend({
  numbers: z.array(customerNumberInputSchema.pick({ clientId: true, version: true, number: true })).min(1),
});
const closing = batch.omit({ numbers: true }).extend({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  replacesExportId: uuidSchema.optional(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
});
const refusal = writeRefusalFor(
  new Set([
    'invalid_input',
    'not_authorized',
    'account_numbers_used_up',
    'stale_version',
    'account_number_taken',
    'accounting_mapping_missing',
    'accounting_export_not_found',
    'accounting_export_not_rejected',
    'accounting_export_empty',
    'accounting_export_blocked',
    'accounting_export_changed',
    'accounting_export_too_large',
    'outside_fiscal_year',
  ]),
);

export async function readMonthPartners(
  input: z.infer<typeof partners>,
): Promise<
  ActionResult<{ rows: z.infer<typeof proposedCustomer>[]; length: number; address?: Partial<NumberDraft> }>
> {
  const parsed = partners.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { organizationId, clientIds, invoiceId } = parsed.data;
  const auth = await resolveActionContextFor(organizationId);
  if (!auth.success) return auth;
  if (!canDoOfficeWork(auth.context.role)) return { success: false, error: 'not_authorized' };
  try {
    const db = createSupabaseAdminClient();
    const actor = { p_actor_id: auth.context.userId, p_organization_id: auth.context.orgId };
    const [proposal, settings] = await Promise.all([
      db.rpc('propose_accounting_numbers', { ...actor, p_client_ids: clientIds }),
      db.rpc('get_accounting_mapping', actor),
    ]);
    if (proposal.error || settings.error)
      return refusal(proposal.error ?? settings.error, 'load_failed', 'readMonthPartners: read failed');
    const rows = z.array(proposedCustomer).length(clientIds.length).parse(proposal.data);
    if (rows.some((row, i) => row.client_id !== clientIds[i])) throw new Error('unexpected_customer');
    const length = mapping.parse(settings.data).settings.account_length;
    const [row] = rows;
    // Without a DATEV override the file takes the issued address, not today's client record.
    if (invoiceId && row?.account && row.account.street === null) {
      const invoice = await db
        .from('invoices')
        .select('issue_snapshot')
        .eq('organization_id', auth.context.orgId)
        .eq('recipient_client_id', row.client_id)
        .eq('id', invoiceId)
        .maybeSingle();
      if (invoice.error) throw invoice.error;
      if (!invoice.data) return { success: false, error: 'invalid_input' };
      const { buyer } = issueSnapshotSchema.pick({ buyer: true }).parse(invoice.data.issue_snapshot);
      const { lines, postalCode, city, countryCode } = buyer.address;
      return {
        success: true,
        rows,
        length,
        address: {
          street: lines[0] ?? '',
          address_addition: lines.slice(1).join(', '),
          postal_code: postalCode,
          city,
          country_code: countryCode,
        },
      };
    }
    return { success: true, rows, length };
  } catch (error) {
    logError('readMonthPartners: read failed', error);
    return { success: false, error: 'load_failed' };
  }
}

export async function saveMonthNumbers(
  input: z.infer<typeof batch>,
): Promise<ActionResult | (ActionFailure & { taken: string[] })> {
  const parsed = batch.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { organizationId, numbers, attemptKey } = parsed.data;
  const auth = await resolveActionContextFor(organizationId);
  if (!auth.success) return auth;
  if (!canDoOfficeWork(auth.context.role)) return { success: false, error: 'not_authorized' };
  try {
    const { data, error } = await createSupabaseAdminClient().rpc('save_accounting_numbers', {
      p_actor_id: auth.context.userId,
      p_organization_id: auth.context.orgId,
      p_attempt_key: attemptKey,
      p_numbers: numbers.map(({ clientId, version, number }) => ({
        client_id: clientId,
        expected_version: version,
        account_number: number,
      })),
    });
    if (error?.message === 'account_number_taken') {
      return {
        success: false,
        error: error.message,
        taken: z.array(z.string()).parse(JSON.parse(error.details)),
      };
    }
    if (error || !Array.isArray(data) || data.length !== numbers.length)
      return refusal(error, 'update_failed', 'saveMonthNumbers: save failed');
    return { success: true };
  } catch (error) {
    logError('saveMonthNumbers: save failed', error);
    return { success: false, error: 'update_failed' };
  }
}

export async function closeAccountingMonth(
  input: z.infer<typeof closing>,
): Promise<ActionResult<{ month: string; export_id: string }>> {
  const parsed = closing.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { organizationId, month, fingerprint, attemptKey, replacesExportId } = parsed.data;
  const openPeriod = replacesExportId ? null : endedAccountingMonth(month, getBusinessTodayIso());
  if (!replacesExportId && !openPeriod) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContextFor(organizationId);
  if (!auth.success) return auth;
  if (!canDoOfficeWork(auth.context.role)) return { success: false, error: 'not_authorized' };
  try {
    const db = createSupabaseAdminClient();
    const actor = { p_actor_id: auth.context.userId, p_organization_id: auth.context.orgId };
    // A committed attempt can only replay. SQL checks its actor and entire payload even if
    // there is no longer a preview, or new documents have arrived since the first press.
    async function committed() {
      const prior = await db
        .from('accounting_exports')
        .select('id')
        .eq('organization_id', actor.p_organization_id)
        .eq('created_by', actor.p_actor_id)
        .eq('attempt_key', attemptKey)
        .maybeSingle();
      if (prior.error) throw prior.error;
      return !!prior.data;
    }
    const monthPath = '/rechnungen/buchhaltung/' + month;
    const period = replacesExportId ? await readFrozenHandover(actor, month, replacesExportId) : openPeriod;
    if (!period) return { success: false, error: 'invalid_input' };
    if (typeof period === 'string')
      return { success: false, error: period === 'invalid' ? 'accounting_export_not_found' : period };
    if (!(await committed())) {
      if ('state' in period && period.state !== 'rejected') {
        revalidatePath(monthPath);
        return { success: false, error: 'accounting_export_not_rejected' };
      }
      const { data, error } = await previewForPeriod(actor, period, replacesExportId);
      // The first request may have committed between the lookup and this preview.
      if ((!data || data.closeBlocker || data.fingerprint !== fingerprint) && !(await committed())) {
        const failure: ActionFailure = data
          ? { success: false, error: data.closeBlocker ?? 'accounting_export_changed' }
          : refusal(error, 'update_failed', 'closeAccountingMonth: preview failed');
        if (failure.error !== 'update_failed') revalidatePath(monthPath);
        return failure;
      }
    }
    const { data, error } = await db.rpc('close_accounting_export', {
      ...actor,
      p_attempt_key: attemptKey,
      p_period_from: period.period_from,
      p_period_to: period.period_to,
      p_shown_fingerprint: fingerprint,
      ...(replacesExportId && { p_replaces_export_id: replacesExportId }),
      p_tax_splits: [],
    });
    if (data || isConfirmedWriteRefusal(error)) revalidatePath(monthPath);
    if (error || !data)
      return refusal(
        error,
        isConfirmedWriteRefusal(error) ? 'close_failed' : 'update_failed',
        'closeAccountingMonth: close failed',
      );
    revalidatePath('/rechnungen/buchhaltung');
    return { success: true, month, export_id: uuidSchema.parse(data) };
  } catch (error) {
    logError('closeAccountingMonth: close failed', error);
    return { success: false, error: 'update_failed' };
  }
}
