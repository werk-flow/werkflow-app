import { formatBerlin } from '@/lib/utils';
import type { AccountingMonth, AccountingMonths } from './months-read';

export function accountingMonthHref(month: string, exportId?: string): string {
  return `/rechnungen/buchhaltung/${month.slice(0, 7)}${exportId ? '?stapel=' + exportId : ''}`;
}

export const ACCOUNTING_HANDOVER_LABELS: Record<AccountingMonth['state'], string> = {
  open: 'Offen',
  draft: 'Bereit zur Übergabe',
  handed_over: 'Wartet auf Antwort',
  accepted: 'Angenommen',
  rejected: 'Abgelehnt',
  replaced: 'Ersetzt',
};

/** Two outstanding months fit the heading. The rows keep every handover, including replacements. */
export function accountingSummary(result: AccountingMonths | null): string {
  if (result?.kind !== 'months') return '';
  const pending = new Map<string, string>();
  for (const { month, state } of result.rows) {
    if (pending.has(month)) continue;
    const label = formatBerlin(month, 'monthYear');
    if (state === 'open') pending.set(month, `${label} ist noch offen`);
    if (state === 'handed_over') pending.set(month, `${label} wartet auf Antwort`);
    if (state === 'draft') pending.set(month, `${label} ist bereit zur Übergabe`);
    if (state === 'rejected') pending.set(month, `Übergabe für ${label} wurde abgelehnt`);
    if (pending.size === 2) break;
  }
  return [...pending.values()].join(', ');
}
