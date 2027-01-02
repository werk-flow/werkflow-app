import type { LucideIcon } from 'lucide-react';

import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { type OrgRole } from '@/lib/roles';
import {
  Archive,
  BookCheck,
  Briefcase,
  Building2,
  Calendar,
  Clock,
  CreditCard,
  FileText,
  House,
  Receipt,
  Shield,
  Truck,
  User,
  Users,
} from 'lucide-react';
import { canAdminister } from '@/lib/org/can-administer';
import { ROLE_NAMES } from '@/lib/ui/nav-names';

type SettingsSectionGroup = 'account' | 'organization';

export type SettingsSectionSlug =
  | 'profil'
  | 'konto-sicherheit'
  | 'auftraege-projekte'
  | 'abonnement-abrechnung'
  | 'dashboard'
  | 'organisation'
  | 'dokumente'
  | 'rechnungen'
  | 'buchhaltung'
  | 'grosshaendler'
  | 'kalender'
  | 'zeiterfassung'
  | 'mitarbeiter'
  | 'kunden'
  | 'datenexport';

export type SettingsSection = {
  slug: SettingsSectionSlug;
  label: string;
  shortDescription: string;
  /** One line below the title, where the title alone does not say what the area is for. */
  description?: string;
  icon: LucideIcon;
  group: SettingsSectionGroup;
  /**
   * Organization settings only Admin and Büro see. An employee's settings hold
   * their own profile, account, Aufträge columns and responsibilities; the
   * nav hides the rest and its pages send an employee to the default section.
   */
  managersOnly?: boolean;
  /** Sections only Admin sees: Büro and employees neither see them nor open their pages. */
  adminOnly?: boolean;
  implemented: boolean;
};

const PROFILE: SettingsSection = {
  slug: 'profil',
  label: 'Profil',
  shortDescription: 'Name und Profilbild',
  icon: User,
  group: 'account',
  implemented: true,
};

const SETTINGS_SECTIONS: SettingsSection[] = [
  PROFILE,
  {
    slug: 'konto-sicherheit',
    label: 'Konto & Sicherheit',
    shortDescription: 'E-Mail und Passwort',
    icon: Shield,
    group: 'account',
    implemented: true,
  },
  {
    slug: 'auftraege-projekte',
    label: 'Aufträge & Projekte',
    shortDescription: 'Persönliche Tabellenansicht',
    icon: Briefcase,
    group: 'account',
    implemented: true,
  },
  {
    slug: 'abonnement-abrechnung',
    label: 'Abonnement & Abrechnung',
    shortDescription: 'Plan und Abrechnung',
    icon: CreditCard,
    group: 'account',
    // WerkFlow's invoices and the subscription are the Admin's contract (werk-flow/werkflow-planning#252).
    adminOnly: true,
    implemented: true,
  },
  {
    slug: 'dashboard',
    label: ROLE_NAMES['/dashboard'].office,
    shortDescription: 'Startansicht und Widgets',
    icon: House,
    group: 'organization',
    managersOnly: true,
    implemented: false,
  },
  {
    slug: 'organisation',
    label: 'Organisation',
    shortDescription: 'Allgemeine Organisationsdaten',
    icon: Building2,
    group: 'organization',
    managersOnly: true,
    implemented: true,
  },
  {
    slug: 'dokumente',
    label: 'Dokumente & Briefpapier',
    shortDescription: 'Angebote als PDF',
    icon: FileText,
    group: 'organization',
    managersOnly: true,
    implemented: true,
  },
  {
    slug: 'rechnungen',
    label: 'Rechnungen',
    shortDescription: 'Nummernkreis und Zahlungsziel',
    icon: Receipt,
    group: 'organization',
    managersOnly: true,
    implemented: true,
  },
  {
    slug: 'buchhaltung',
    label: 'Buchhaltung',
    shortDescription: 'Angaben der Steuerberatung',
    description: 'Für die DATEV-Dateien an deine Steuerberatung.',
    icon: BookCheck,
    group: 'organization',
    managersOnly: true,
    implemented: true,
  },
  {
    slug: 'grosshaendler',
    label: 'Großhändler',
    shortDescription: 'Zugänge für Shop und Preise',
    icon: Truck,
    group: 'organization',
    managersOnly: true,
    implemented: true,
  },
  {
    slug: 'kalender',
    label: 'Kalender',
    shortDescription: 'Kalenderansichten und Regeln',
    icon: Calendar,
    group: 'organization',
    managersOnly: true,
    implemented: false,
  },
  {
    slug: 'zeiterfassung',
    label: 'Zeiterfassung',
    shortDescription: 'Arbeitszeiten und Freigaben',
    icon: Clock,
    group: 'organization',
    // Büro can enter closure days. The admin-only rules carry their own notice.
    managersOnly: true,
    implemented: true,
  },
  {
    slug: 'mitarbeiter',
    label: 'Mitarbeiter',
    shortDescription: 'Freigaben und Vertretungen',
    icon: Users,
    group: 'organization',
    implemented: true,
  },
  {
    slug: 'kunden',
    label: 'Kunden',
    shortDescription: 'Kundenverwaltung und Defaults',
    icon: Building2,
    group: 'organization',
    managersOnly: true,
    implemented: false,
  },
  {
    slug: 'datenexport',
    label: 'Datenexport',
    shortDescription: 'Alle Daten herunterladen',
    icon: Archive,
    group: 'organization',
    adminOnly: true,
    implemented: true,
  },
];

export const DEFAULT_SETTINGS_SECTION_SLUG: SettingsSectionSlug = PROFILE.slug;

export function getSettingsRoute(pathname: string): {
  section: SettingsSection;
  knowledge: boolean;
} {
  const [, slug, child] = pathname.split('/').filter(Boolean);
  const section = getSettingsSectionBySlug(slug ?? '') ?? PROFILE;
  return {
    section,
    knowledge: section.slug === 'organisation' && child === 'ki-wissen',
  };
}

export function getSettingsHref(slug: SettingsSectionSlug): string {
  return `/einstellungen/${slug}`;
}

export function getSettingsSectionBySlug(slug: string): SettingsSection | null {
  return SETTINGS_SECTIONS.find((section) => section.slug === slug) ?? null;
}

/** Whether a member with this role sees the section in the nav and may open its page. */
export function isSettingsSectionOpenTo(section: SettingsSection, role: OrgRole): boolean {
  if (section.adminOnly) return canAdminister(role);
  return !section.managersOnly || canDoOfficeWork(role);
}

/** The sections of a nav group that a member with this role sees, in nav order. */
function getSettingsSectionsByGroup(group: SettingsSectionGroup, role: OrgRole): SettingsSection[] {
  return SETTINGS_SECTIONS.filter(
    (section) => section.group === group && isSettingsSectionOpenTo(section, role),
  );
}

export function getSettingsNavigation(role: OrgRole): {
  ariaLabel: string;
  groups: {
    label: string;
    items: (Pick<SettingsSection, 'label' | 'shortDescription' | 'icon'> & { href: string })[];
  }[];
} {
  function group(key: SettingsSectionGroup, label: string) {
    return {
      label,
      items: getSettingsSectionsByGroup(key, role).map(({ slug, label, icon, shortDescription }) => ({
        href: getSettingsHref(slug),
        label,
        icon,
        shortDescription,
      })),
    };
  }
  return {
    ariaLabel: 'Einstellungsbereiche',
    groups: [group('account', 'Persönlich'), group('organization', 'Organisation')],
  };
}
