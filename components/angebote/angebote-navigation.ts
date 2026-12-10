import type { AreaNavItem } from '@/components/shared/area-nav';

export const ANGEBOTE_NAV_ITEMS: readonly AreaNavItem[] = [
  { href: '/angebote', label: 'Angebote', exact: true },
  { href: '/angebote/leistungen', label: 'Leistungen' },
  { href: '/angebote/leistungspakete', label: 'Leistungspakete' },
  { href: '/angebote/textbausteine', label: 'Textbausteine' },
];
