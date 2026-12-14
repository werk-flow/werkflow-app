import {
  LayoutDashboard,
  Users,
  Calendar,
  Clock,
  Building2,
  Briefcase,
  FileText,
  Boxes,
  Inbox,
  ListTodo,
  Award,
  ClipboardList,
  Wrench,
  ReceiptText,
  Receipt,
  BarChart3,
} from 'lucide-react';

import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { type OrgRole } from '@/lib/roles';
import { canAdminister } from '@/lib/org/can-administer';

export type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  /** If true, only admins and managers can see this item */
  managerOrAbove?: boolean;
  /** If true, only admins see this item; the page refuses everyone else on the server. */
  adminOnly?: boolean;
  /** The route section this item stays active in when it is wider than `href`. */
  activePrefix?: string;
};

const navItems: NavItem[] = [
  {
    href: '/dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
  },
  {
    href: '/aufgaben',
    label: 'Aufgaben',
    icon: ListTodo,
  },
  {
    href: '/kalender',
    label: 'Kalender',
    icon: Calendar,
  },
  {
    href: '/zeiterfassung',
    label: 'Zeiterfassung',
    icon: Clock,
  },
  {
    href: '/qualifikationen',
    label: 'Qualifikationen',
    icon: Award,
  },
  {
    href: '/anfragen',
    label: 'Anfragen',
    icon: Inbox,
    managerOrAbove: true,
  },
  {
    href: '/auftraege',
    label: 'Aufträge',
    icon: Briefcase,
  },
  {
    href: '/dokumente',
    label: 'Dokumente',
    icon: FileText,
    managerOrAbove: true,
  },
  {
    href: '/inventar',
    label: 'Inventar',
    icon: Boxes,
  },
  {
    href: '/angebote',
    activePrefix: '/angebote',
    label: 'Angebote',
    icon: ReceiptText,
    managerOrAbove: true,
  },
  {
    href: '/rechnungen',
    label: 'Rechnungen',
    icon: Receipt,
    managerOrAbove: true,
  },
  {
    href: '/service/faelle',
    activePrefix: '/service',
    label: 'Service',
    icon: Wrench,
    managerOrAbove: true,
  },
  {
    href: '/arbeitsvorlagen',
    label: 'Arbeitsvorlagen',
    icon: ClipboardList,
    managerOrAbove: true,
  },
  {
    href: '/mitarbeiter',
    label: 'Mitarbeiter',
    icon: Users,
    managerOrAbove: true,
  },
  {
    href: '/kunden',
    label: 'Kunden',
    icon: Building2,
    managerOrAbove: true,
  },
  {
    href: '/kennzahlen',
    label: 'Wochenzahlen',
    icon: BarChart3,
    adminOnly: true,
  },
];

/** The items a member with `role` sees; the office pages refuse the others on the server. */
export function navItemsFor(role: OrgRole | undefined): NavItem[] {
  const isManager = role !== undefined && canDoOfficeWork(role);
  return navItems.filter(
    (item) =>
      (!item.managerOrAbove || isManager) && (!item.adminOnly || (role !== undefined && canAdminister(role))),
  );
}

/** Whether the item is the highlighted sidebar entry for `pathname`. */
export function isNavItemActive(item: Pick<NavItem, 'href' | 'activePrefix'>, pathname: string): boolean {
  const section = item.activePrefix ?? item.href;
  return pathname === section || pathname.startsWith(section + '/');
}
