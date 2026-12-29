'use client';

import { SERVICE_CASE_ACTION } from '@/components/service/service-navigation';
import {
  SERVICE_CASE_LIST,
  ServiceListSkeleton,
  serviceSwitchSkeleton,
} from '@/components/service/service-list-frame';

export function ServiceCasesPageSkeleton() {
  return <ServiceListSkeleton list={SERVICE_CASE_LIST} label="Servicefälle werden geladen." />;
}

export const ServiceCasesSwitchSkeleton = serviceSwitchSkeleton(
  SERVICE_CASE_ACTION,
  ServiceCasesPageSkeleton,
);
