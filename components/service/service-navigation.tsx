import type { AreaNavItem } from '@/components/shared/area-nav';

export const SERVICE_NAV_ITEMS: readonly (AreaNavItem & { create?: string })[] = [
  { href: '/service/faelle', label: 'Servicefälle', create: 'Servicefall' },
  { href: '/service/anlagen', label: 'Anlagen & Geräte', create: 'Anlage' },
  { href: '/service/wartung', label: 'Wartung' },
  { href: '/service/bereitschaft', label: 'Bereitschaft' },
];
