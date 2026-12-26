import 'server-only';
import { logError } from '@/lib/logging';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { readCompleteRows } from '@/lib/supabase/query-batches';
import { accountingForm, accountingWrite, type AccountingForm, type AccountingDraft } from './accounting';

export async function readAccounting(userId: string, orgId: string): Promise<AccountingForm | null> {
  try {
    const { data, error } = await createSupabaseAdminClient().rpc('get_accounting_mapping', {
      p_actor_id: userId,
      p_organization_id: orgId,
    });
    if (error) throw error;
    return accountingForm(data);
  } catch (error) {
    logError('readAccounting: mapping read failed', error);
    return null;
  }
}

// Rebuild hidden values from the immutable version the office edited. Even after a lost
// answer or a concurrent save, a retry sends exactly the same payload to claim_write_attempt.
export async function prepareAccountingWrite(
  orgId: string,
  version: number,
  draft: AccountingDraft,
): Promise<ReturnType<typeof accountingWrite> | null> {
  if (version === 0)
    return accountingWrite(
      draft,
      { customer_payments_from: null, supplier_invoices_from: null, supplier_payments_from: null },
      [],
    );
  const admin = createSupabaseAdminClient();
  const previous = await admin
    .from('accounting_mapping_versions')
    .select('id,customer_payments_from,supplier_invoices_from,supplier_payments_from')
    .eq('organization_id', orgId)
    .eq('version', version)
    .maybeSingle();
  if (previous.error) throw previous.error;
  if (!previous.data) return null;
  const { id, customer_payments_from, supplier_payments_from, supplier_invoices_from } = previous.data;
  const { data, error } = await readCompleteRows(
    (from, to) =>
      admin
        .from('accounting_mapping_accounts')
        .select('purpose,tax_category,tax_rate_basis_points,account_number,tax_key')
        .eq('organization_id', orgId)
        .eq('mapping_id', id)
        .order('id')
        .range(from, to),
    10000,
  );
  if (error) throw error;
  return accountingWrite(
    draft,
    { customer_payments_from, supplier_payments_from, supplier_invoices_from },
    data,
  );
}
