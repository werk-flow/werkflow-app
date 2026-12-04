'use client';

import { ListPagination } from '@/components/shared/list-pagination';
import { useListNavigation } from '@/hooks/use-list-navigation';

export function MaintenanceContractPagination({ page, total }: { page: number; total: number }) {
  const navigation = useListNavigation();
  return (
    <ListPagination
      label="Wartungspläne blättern"
      page={page}
      total={total}
      busy={navigation.busy}
      onPageChange={(next) => navigation.navigate({ page: next })}
    />
  );
}
