'use client';

import { useSearchParams } from 'next/navigation';
import { useOrganization } from '@/components/organization/organization-context';
import { useLiveView } from '@/hooks/use-live-view';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { readInBackground } from '@/lib/data/background-read-client';
import type { MaintenanceBillingPage, MaintenanceBillingRow } from '@/lib/maintenance/billing-types';
import { parseListPage } from '@/lib/ui/list-pagination';

const emptyRows: MaintenanceBillingRow[] = [];

export function useMaintenanceBilling(search: string) {
  const { activeOrgId } = useOrganization();
  const params = useSearchParams();
  const page = parseListPage(params.get('billingPage') ?? undefined);
  const settled = params.get('billingState') === 'settled';
  const navigation = useListNavigation();
  const live = useLiveView<MaintenanceBillingPage>({
    tables: [
      'profiles',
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
      if (event.table !== 'profiles') return true;
      const id = (event.new ?? event.old)?.id;
      return typeof id !== 'string' || !live.data || live.data.rows.some((row) => row.actor_id === id);
    },
    resetKey: `${search}|${page}|${settled}`,
    read: async ({ signal }) => {
      if (!activeOrgId) return { ok: false as const };
      const result = await readInBackground(
        'maintenance-billing',
        { organizationId: activeOrgId, search, page, settled },
        signal,
      );
      return result.success
        ? { ok: true as const, data: result.page }
        : { ok: false as const, error: result.error };
    },
  });
  const rows = useOptimisticList({ items: live.data?.rows ?? emptyRows, getId: (row) => row.job_id });
  return {
    live,
    rows,
    page,
    settled,
    busy: navigation.busy,
    changeState: (value: string) =>
      navigation.navigate({ billingState: value === 'settled' ? 'settled' : null, billingPage: null }),
    changePage: (value: number) => navigation.navigate({ billingPage: value }),
  };
}
