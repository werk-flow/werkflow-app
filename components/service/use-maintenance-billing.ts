'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useOrganization } from '@/components/organization/organization-context';
import { useLiveView } from '@/hooks/use-live-view';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { readInBackground } from '@/lib/data/background-read-client';
import {
  isMaintenanceAccessRefusal,
  type MaintenanceBillingPage,
  type MaintenanceBillingRow,
} from '@/lib/maintenance/billing-types';
import { parseListPage } from '@/lib/ui/list-pagination';

const emptyRows: MaintenanceBillingRow[] = [];

export function useMaintenanceBilling(search: string, active: boolean) {
  const { activeOrgId } = useOrganization();
  const params = useSearchParams();
  const page = parseListPage(params.get('billingPage') ?? undefined);
  const settled = params.get('billingState') === 'settled';
  // Opening the tab reads again, with the rows. The open visits of one search stay the same number
  // meanwhile, so each read names the search it counted, and a refused or failed one takes the number back.
  const scope = `${activeOrgId}|${search}`;
  const [counted, setCounted] = useState<{ scope: string; openCount: number | null }>();
  const count = (openCount: number | null) => () => setCounted({ scope, openCount });
  const live = useLiveView<MaintenanceBillingPage | null>({
    tables: [
      'profile_signals',
      'organization_members',
      'clients',
      'client_sites',
      'installed_equipment',
      'jobs',
      'maintenance_due_work',
      'maintenance_plans',
      'maintenance_coverages',
      'documents',
      'invoices',
    ],
    eventFilter: (event): boolean => {
      if (!active && ['profile_signals', 'organization_members', 'documents'].includes(event.table))
        return false;
      if (event.table !== 'profile_signals') return true;
      const id = (event.new ?? event.old)?.id;
      return typeof id !== 'string' || !live.data || live.data.rows.some((row) => row.actor_id === id);
    },
    resetKey: `${scope}|${page}|${settled}|${active}`,
    read: async ({ signal }) => {
      if (!activeOrgId) return { ok: false as const, onCommit: count(null) };
      const result = await readInBackground(
        'maintenance-billing',
        { organizationId: activeOrgId, search, page, settled, includeRows: active },
        signal,
      );
      if (!result.success && isMaintenanceAccessRefusal(result.error))
        return { ok: true as const, data: null, onCommit: count(null) };
      return result.success
        ? { ok: true as const, data: result.page, onCommit: count(result.page.openCount) }
        : { ok: false as const, error: result.error, onCommit: count(null) };
    },
  });
  const rows = useOptimisticList({
    items: live.data?.rows ?? emptyRows,
    getId: (row) => row.job_id,
    placement: { strategy: 'no-inserts' },
  });
  return {
    live,
    /** The visits to settle: undefined until the first read answers, null after a refusal or a failure. */
    openCount: counted?.scope === scope ? counted.openCount : undefined,
    /** A refused decision takes the held visits and their number; the next read decides what shows again. */
    discard(): void {
      live.invalidate();
      live.setData(() => null);
      count(null)();
      void live.refresh();
    },
    rows,
    page,
    settled,
    /** A search narrows the list, so an empty one means "no match". */
    searched: search !== '',
  };
}
