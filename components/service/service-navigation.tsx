import type { AreaNavItem } from '@/components/shared/area-nav';

export const SERVICE_CASE_ACTION = 'Servicefall';
export const EQUIPMENT_ACTION = 'Anlage';
export const MAINTENANCE_PLAN_ACTION = 'Wartungsplan anlegen';
export const ON_CALL_ACTION = 'Bereitschaft planen';

export const SERVICE_NAV_ITEMS: readonly (AreaNavItem & { create?: string })[] = [
  { href: '/service/faelle', label: 'Servicefälle', create: SERVICE_CASE_ACTION },
  { href: '/service/anlagen', label: 'Anlagen & Geräte', create: EQUIPMENT_ACTION },
  { href: '/service/wartung', label: 'Wartung', create: MAINTENANCE_PLAN_ACTION },
  { href: '/service/bereitschaft', label: 'Bereitschaft', create: ON_CALL_ACTION },
];
