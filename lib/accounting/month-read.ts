import 'server-only';

import { addLocalDays, getBusinessTodayIso } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { endedAccountingMonth, parseMonthPreview, type MonthPreview } from './month-preview';
import { accountingMonthsPage } from './months-read';

export type MonthRead = (MonthPreview & { organizationId: string }) | 'empty' | 'no-accounts' | 'unsupported';

export async function readAccountingMonth(
  organizationId: string,
  month: string,
): Promise<MonthRead | 'not_authorized' | 'invalid' | null> {
  const resolved = await resolveActionContextFor(organizationId);
  if (!resolved.success || !canDoOfficeWork(resolved.context.role)) return 'not_authorized';
  const period = endedAccountingMonth(month, getBusinessTodayIso());
  if (!period) return 'invalid';
  const actor = { p_actor_id: resolved.context.userId, p_organization_id: resolved.context.orgId };
  try {
    const db = createSupabaseAdminClient();
    const list = await db.rpc('list_accounting_months', {
      ...actor,
      p_before: addLocalDays(period.period_to, 1),
      p_limit: 1,
    });
    if (list.error?.message === 'not_authorized') return 'not_authorized';
    if (list.error) throw list.error;
    const { rows } = accountingMonthsPage.parse(list.data);
    if (!rows.some((row) => row.month === period.period_from && row.state === 'open')) return 'empty';
    const { data, error } = await previewForPeriod(actor, period);
    if (error?.message === 'not_authorized') return 'not_authorized';
    if (error?.message === 'accounting_mapping_missing') return 'no-accounts';
    if (error?.message === 'accounting_export_empty') return 'empty';
    if (error) throw error;
    const preview = data;
    if (!preview) throw new Error('accounting_preview_invalid');
    if (preview.closeBlocker === 'accounting_export_kind_not_supported') return 'unsupported';
    return preview.closeBlocker === 'accounting_export_empty' ? 'empty' : { ...preview, organizationId };
  } catch (error) {
    logError('readAccountingMonth: preview failed', error);
    return null;
  }
}

export async function previewForPeriod(
  actor: { p_actor_id: string; p_organization_id: string },
  period: { period_from: string; period_to: string },
  replaces?: string,
): Promise<{ data: MonthPreview | null; error: { message: string } | null }> {
  const { data, error } = await createSupabaseAdminClient().rpc('preview_accounting_export', {
    p_actor_id: actor.p_actor_id,
    p_organization_id: actor.p_organization_id,
    p_period_from: period.period_from,
    p_period_to: period.period_to,
    ...(replaces && { p_replaces_export_id: replaces }),
    p_tax_splits: [],
  });
  if (error) return { data: null, error };
  const preview = parseMonthPreview(data, replaces);
  if (preview.period_from !== period.period_from || preview.period_to !== period.period_to)
    throw new Error('accounting_period_mismatch');
  return { data: preview, error: null };
}
