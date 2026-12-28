'use client';

import { useSearchParams } from 'next/navigation';
import { useOrganization } from '@/components/organization/organization-context';
import { useLiveView } from '@/hooks/use-live-view';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import type { useListNavigation } from '@/hooks/use-list-navigation';
import { readInBackground } from '@/lib/data/background-read-client';
import {
  isMaintenanceBillingAccessRefusal,
  type MaintenanceBillingPage,
  type MaintenanceBillingRow,
} from '@/lib/maintenance/billing-types';
import { parseListPage } from '@/lib/ui/list-pagination';

const emptyRows: MaintenanceBillingRow[] = [];

export function useMaintenanceBilling(
  search: string,
  active: boolean,
  navigation: ReturnType<typeof useListNavigation>,
) {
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
  return {
    live,
    rows,
    page,
    settled,
    /** A search narrows the list, so an empty one means "no match". */
    searched: search !== '',
    busy: navigation.busy,
    changeState: (value: string) =>
      navigation.navigate({ billingState: value === 'settled' ? 'settled' : null, billingPage: null }),
    changePage: (value: number) => navigation.navigate({ billingPage: value }),
  };
}
