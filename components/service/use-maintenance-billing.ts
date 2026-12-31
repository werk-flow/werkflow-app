'use client';

import { useSearchParams } from 'next/navigation';
import { useLastGoodData } from '@/components/automationen/use-last-good-data';
import { useOrganization } from '@/components/organization/organization-context';
import { useLiveView } from '@/hooks/use-live-view';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { readInBackground } from '@/lib/data/background-read-client';
import {
  isMaintenanceBillingAccessRefusal,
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
    resetKey: `${activeOrgId}|${search}|${page}|${settled}|${active}`,
    read: async ({ signal }) => {
      if (!activeOrgId) return { ok: false as const };
      const result = await readInBackground(
        'maintenance-billing',
        { organizationId: activeOrgId, search, page, settled, includeRows: active },
        signal,
      );
      if (!result.success && isMaintenanceBillingAccessRefusal(result.error))
        return { ok: true as const, data: null };
      return result.success
        ? { ok: true as const, data: result.page }
        : { ok: false as const, error: result.error };
    },
  });
  const rows = useOptimisticList({
    items: live.data?.rows ?? emptyRows,
    getId: (row) => row.job_id,
    placement: { strategy: 'no-inserts' },
  });
  // Opening the tab reads again, with the rows. The open visits stay the same number meanwhile.
  const counted = useLastGoodData(`${activeOrgId}|${search}`, live.data ?? null);
  return {
    live,
    /** The visits to settle: undefined until the first read answers, null after a refusal or a failure. */
    openCount: live.data === null || (!live.data && !live.isLoading) ? null : counted?.openCount,
    rows,
    page,
    settled,
    /** A search narrows the list, so an empty one means "no match". */
    searched: search !== '',
  };
}
