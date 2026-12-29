'use client';

import { SERVICE_CASE_LIST, ServiceListSkeleton } from '@/components/service/service-list-frame';

export function ServiceCasesPageSkeleton() {
  return <ServiceListSkeleton list={SERVICE_CASE_LIST} label="Servicefälle werden geladen." />;
}
