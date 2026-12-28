import 'server-only';

import { addLocalMonthsClamped, getBusinessTodayIso } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isUuid } from '@/lib/validation/uuid';
import { parseHandoverDetail, type HandoverDetail } from './handover-detail';
import { endedAccountingMonth } from './month-preview';
import { accountingMonthsPage } from './months-read';

type Related = Pick<HandoverDetail, 'id' | 'number'>;
export type HandoverRead = Related &
  Pick<
    HandoverDetail,
    'state' | 'controls' | 'canDownload' | 'events' | 'allowedAnswers' | 'period_from' | 'period_to'
  > & {
    documents: Omit<HandoverDetail['documents'][number], 'bookings' | 'source_id'>[];
    predecessor: Related | null;
    successor: Related | null;
  };

function relatives(batch: HandoverDetail, month: string, answer: unknown) {
  const { rows } = accountingMonthsPage.parse(answer);
  const closed = rows
    .filter((row) => row.state !== 'open')
    .filter(
      (row) =>
        row.month === month && row.period_from === batch.period_from && row.period_to === batch.period_to,
    );
  const current = closed.find((row) => row.export_id === batch.id);
  const prior = closed.find((row) => row.export_id === batch.replaces_export_id);
  const next = closed.find((row) => row.replaces_export_id === batch.id);
  if (
    !current ||
    current.state !== batch.state ||
    current.number !== batch.number ||
    current.replaces_export_id !== batch.replaces_export_id ||
    (batch.replaces_export_id &&
      (!prior || prior.state !== 'replaced' || prior.number !== current.replaces_number)) ||
    (batch.state === 'replaced' && (!next || next.replaces_number !== batch.number))
  )
    throw new Error('accounting_link_missing');
  return {
    predecessor: prior ? { id: prior.export_id, number: prior.number } : null,
    successor: next ? { id: next.export_id, number: next.number } : null,
  };
}

export async function readAccountingHandover(
  organizationId: string,
  month: string,
  exportId: string,
): Promise<HandoverRead | 'not_authorized' | 'invalid' | null> {
  const auth = await resolveActionContextFor(organizationId);
  if (!auth.success || !canDoOfficeWork(auth.context.role)) return 'not_authorized';
  const period = endedAccountingMonth(month, getBusinessTodayIso());
  if (!period || !isUuid(exportId)) return 'invalid';
  const actor = { p_actor_id: auth.context.userId, p_organization_id: auth.context.orgId };
  try {
    const db = createSupabaseAdminClient();
    const { data, error } = await db.rpc('get_accounting_export', { ...actor, p_export_id: exportId });
    if (error?.message === 'not_authorized') return 'not_authorized';
    if (error?.message === 'accounting_export_not_found') return 'invalid';
    if (error) throw error;
    if (
      data &&
      typeof data === 'object' &&
      'period_from' in data &&
      typeof data.period_from === 'string' &&
      data.period_from.slice(0, 7) !== month
    )
      return 'invalid';
    const batch = parseHandoverDetail(data, { organizationId: auth.context.orgId, exportId, month });
    let links: Pick<HandoverRead, 'predecessor' | 'successor'> = { predecessor: null, successor: null };
    if (batch.replaces_export_id || batch.state === 'replaced') {
      const list = await db.rpc('list_accounting_months', {
        ...actor,
        p_before: addLocalMonthsClamped(period.period_from, 1),
        p_limit: 1,
      });
      if (list.error?.message === 'not_authorized') return 'not_authorized';
      if (list.error) throw list.error;
      links = relatives(batch, period.period_from, list.data);
    }
    const { id, number, state, period_from, period_to, events, controls, allowedAnswers } = batch;
    return {
      id,
      number,
      state,
      period_from,
      period_to,
      events,
      controls,
      canDownload: batch.canDownload,
      allowedAnswers,
      ...links,
      documents: batch.documents.map(
        ({ key, kind, is_reversal, document_date, document_number, directions, partner, sum_cents }) => ({
          key,
          kind,
          is_reversal,
          document_date,
          document_number,
          directions,
          partner,
          sum_cents,
        }),
      ),
    };
  } catch (error) {
    logError('readAccountingHandover: batch failed', error);
    return null;
  }
}
