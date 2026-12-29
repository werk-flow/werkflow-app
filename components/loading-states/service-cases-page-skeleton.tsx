'use client';

import { SERVICE_CASE_LIST, ServiceListSkeleton } from '@/components/service/service-list-frame';
import { SERVICE_SUBPAGES } from '@/components/service/service-subpages';
import { ListSubpageSkeleton } from '@/components/shared/list-subpage';

export function ServiceCaseListSkeleton() {
  return <ServiceListSkeleton list={SERVICE_CASE_LIST} label="Servicefälle werden geladen." />;
}

export function ServiceCasesPageSkeleton() {
  return (
    <ListSubpageSkeleton copy={SERVICE_SUBPAGES.cases}>
      <ServiceCaseListSkeleton />
    </ListSubpageSkeleton>
  );
}
