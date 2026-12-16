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

/** The sidebar's areas. `Start` is the top one, which shows no words of its own. */
export type NavGroupName = 'Start' | 'Ausführung' | 'Verkauf' | 'Team' | 'Betrieb' | 'Meine Arbeit';

export type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  group: NavGroupName;
  /** If true, only admins and managers can see this item */
  managerOrAbove?: boolean;
  /** If true, only admins see this item; the page refuses everyone else on the server. */
  adminOnly?: boolean;
  /** The route section this item stays active in when it is wider than `href`. */
  activePrefix?: string;
};

/** In the order the office reads them: what is due, the jobs, the sale, the people, the company's records. */
const navItems: NavItem[] = [
  {
    href: '/dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    group: 'Start',
  },
  {
    href: '/aufgaben',
    label: 'Aufgaben',
    icon: ListTodo,
    group: 'Start',
  },
  {
    href: '/auftraege',
    label: 'Aufträge',
    icon: Briefcase,
    group: 'Ausführung',
  },
  {
    href: '/kalender',
    label: 'Kalender',
    icon: Calendar,
    group: 'Ausführung',
  },
  {
    href: '/service/faelle',
    activePrefix: '/service',
    label: 'Service',
    icon: Wrench,
    group: 'Ausführung',
    managerOrAbove: true,
  },
  {
    href: '/anfragen',
    label: 'Anfragen',
    icon: Inbox,
    group: 'Verkauf',
    managerOrAbove: true,
  },
  {
    href: '/angebote',
    activePrefix: '/angebote',
    label: 'Angebote',
    icon: ReceiptText,
    group: 'Verkauf',
    managerOrAbove: true,
  },
  {
    href: '/rechnungen',
    label: 'Rechnungen',
    icon: Receipt,
    group: 'Verkauf',
    managerOrAbove: true,
  },
  {
    href: '/zeiterfassung',
    label: 'Zeiterfassung',
    icon: Clock,
    group: 'Team',
  },
  {
    href: '/mitarbeiter',
    label: 'Mitarbeiter',
    icon: Users,
    group: 'Team',
    managerOrAbove: true,
  },
  {
    href: '/qualifikationen',
    label: 'Qualifikationen',
    icon: Award,
    group: 'Team',
  },
  {
    href: '/kunden',
    label: 'Kunden',
    icon: Building2,
    group: 'Betrieb',
    managerOrAbove: true,
  },
  {
    href: '/inventar',
    label: 'Inventar',
    icon: Boxes,
    group: 'Betrieb',
  },
  {
    href: '/dokumente',
    label: 'Dokumente',
    icon: FileText,
    group: 'Betrieb',
    managerOrAbove: true,
  },
  {
    href: '/arbeitsvorlagen',
    label: 'Arbeitsvorlagen',
    icon: ClipboardList,
    group: 'Betrieb',
    managerOrAbove: true,
  },
  {
    href: '/kennzahlen',
    label: 'Wochenzahlen',
    icon: BarChart3,
    group: 'Betrieb',
    adminOnly: true,
  },
];

/** The order of the field worker's own area: where to go comes before the list of every job. */
const FIELD_WORK: readonly string[] = [
  '/kalender',
  '/auftraege',
  '/zeiterfassung',
  '/inventar',
  '/qualifikationen',
];

/**
 * The items a member with `role` sees, in the sidebar's order; the office pages refuse the others on
 * the server. Too few links are left for the office's areas, so everyone else reads one: their own work.
 */
export function navItemsFor(role: OrgRole | undefined): NavItem[] {
  const isManager = role !== undefined && canDoOfficeWork(role);
  const items = navItems.filter(
    (item) =>
      (!item.managerOrAbove || isManager) && (!item.adminOnly || (role !== undefined && canAdminister(role))),
  );
  if (isManager) return items;
  return items
    .map((item): NavItem => (item.group === 'Start' ? item : { ...item, group: 'Meine Arbeit' }))
    .toSorted((one, other) => FIELD_WORK.indexOf(one.href) - FIELD_WORK.indexOf(other.href));
}

/** Whether the item is the highlighted sidebar entry for `pathname`. */
export function isNavItemActive(item: Pick<NavItem, 'href' | 'activePrefix'>, pathname: string): boolean {
  const section = item.activePrefix ?? item.href;
  return pathname === section || pathname.startsWith(section + '/');
}
