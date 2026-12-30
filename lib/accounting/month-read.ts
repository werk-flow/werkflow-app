import 'server-only';

import { addLocalDays, getBusinessTodayIso } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { endedAccountingMonth, parseMonthPreview, type MonthPreview } from './month-preview';
import { accountingMonthsPage } from './months-read';

export type MonthRead = MonthPreview | 'empty' | 'no-accounts' | 'unsupported';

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
    // Omit the replacement argument to use the database's null default.
    const { data, error } = await db.rpc('preview_accounting_export', {
      ...actor,
      p_period_from: period.period_from,
      p_period_to: period.period_to,
      p_tax_splits: [],
    });
    if (error?.message === 'not_authorized') return 'not_authorized';
    if (error?.message === 'accounting_mapping_missing') return 'no-accounts';
    if (error?.message === 'accounting_export_empty') return 'empty';
    if (error) throw error;
    const preview = parseMonthPreview(data);
    if (preview.period_from !== period.period_from || preview.period_to !== period.period_to)
      throw new Error('accounting_period_mismatch');
    if (preview.closeBlocker === 'accounting_export_kind_not_supported') return 'unsupported';
    return preview.closeBlocker === 'accounting_export_empty' ? 'empty' : preview;
  } catch (error) {
    logError('readAccountingMonth: preview failed', error);
    return null;
  }
}
