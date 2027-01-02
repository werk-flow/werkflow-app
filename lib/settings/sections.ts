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
type SettingsSectionScope = 'user' | 'organization';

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
  description: string;
  icon: LucideIcon;
  group: SettingsSectionGroup;
  scope: SettingsSectionScope;
  adminOnlyWrites?: boolean;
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
  description: 'Persönliche Angaben, die appweit als Anzeigename verwendet werden.',
  icon: User,
  group: 'account',
  scope: 'user',
  implemented: true,
};

const SETTINGS_SECTIONS: SettingsSection[] = [
  PROFILE,
  {
    slug: 'konto-sicherheit',
    label: 'Konto & Sicherheit',
    shortDescription: 'E-Mail und Passwort',
    description: 'Kontobezogene Informationen sowie sicherheitsrelevante Einstellungen.',
    icon: Shield,
    group: 'account',
    scope: 'user',
    implemented: true,
  },
  {
    slug: 'auftraege-projekte',
    label: 'Aufträge & Projekte',
    shortDescription: 'Persönliche Tabellenansicht',
    description:
      'Steuert, welche Spalten du in der Aufträge-Ansicht innerhalb der aktiven Organisation sehen möchtest.',
    icon: Briefcase,
    group: 'account',
    scope: 'user',
    implemented: true,
  },
  {
    slug: 'abonnement-abrechnung',
    label: 'Abonnement & Abrechnung',
    shortDescription: 'Plan und Abrechnung',
    description:
      'Dein WerkFlow-Abo, die nächste Zahlung und alle Rechnungen von WerkFlow an deine Organisation.',
    icon: CreditCard,
    group: 'account',
    scope: 'organization',
    // WerkFlow's invoices and the subscription are the Admin's contract (werk-flow/werkflow-planning#252).
    adminOnly: true,
    implemented: true,
  },
  {
    slug: 'dashboard',
    label: ROLE_NAMES['/dashboard'].office,
    shortDescription: 'Startansicht und Widgets',
    description: 'Steuert, welche Informationen auf der Startseite priorisiert angezeigt werden.',
    icon: House,
    group: 'organization',
    scope: 'organization',
    adminOnlyWrites: true,
    managersOnly: true,
    implemented: false,
  },
  {
    slug: 'organisation',
    label: 'Organisation',
    shortDescription: 'Allgemeine Organisationsdaten',
    description: 'Organisationweite Grundeinstellungen und Standardwerte.',
    icon: Building2,
    group: 'organization',
    scope: 'organization',
    adminOnlyWrites: true,
    managersOnly: true,
    implemented: true,
  },
  {
    slug: 'dokumente',
    label: 'Dokumente & Briefpapier',
    shortDescription: 'Angebote als PDF',
    description: 'Firmenangaben, Logo und Briefpapier für deine Angebote, dazu ein Musterangebot als PDF.',
    icon: FileText,
    group: 'organization',
    scope: 'organization',
    managersOnly: true,
    implemented: true,
  },
  {
    slug: 'rechnungen',
    label: 'Rechnungen',
    shortDescription: 'Nummernkreis und Zahlungsziel',
    description:
      'Rechnungsnummern und die Zahlungsbedingungen, mit denen ein neuer Rechnungsentwurf beginnt.',
    icon: Receipt,
    group: 'organization',
    scope: 'organization',
    adminOnlyWrites: true,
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
    scope: 'organization',
    managersOnly: true,
    implemented: true,
  },
  {
    slug: 'grosshaendler',
    label: 'Großhändler',
    shortDescription: 'Zugänge für Shop und Preise',
    description:
      'Hier speicherst du die Zugangsdaten deiner Großhändler, die WerkFlow für ihren Shop und ihre Preise nutzen wird. Passwörter werden verschlüsselt gespeichert und nie wieder angezeigt.',
    icon: Truck,
    group: 'organization',
    scope: 'organization',
    adminOnlyWrites: true,
    managersOnly: true,
    implemented: true,
  },
  {
    slug: 'kalender',
    label: 'Kalender',
    shortDescription: 'Kalenderansichten und Regeln',
    description: 'Legt fest, wie Termine, Einsätze und Planungsansichten funktionieren.',
    icon: Calendar,
    group: 'organization',
    scope: 'organization',
    adminOnlyWrites: true,
    managersOnly: true,
    implemented: false,
  },
  {
    slug: 'zeiterfassung',
    label: 'Zeiterfassung',
    shortDescription: 'Arbeitszeiten und Freigaben',
    description: 'Definiert Regeln für Zeitbuchungen, Pausen und Freigabeprozesse.',
    icon: Clock,
    group: 'organization',
    scope: 'organization',
    // Büro can enter closure days. The admin-only rules carry their own notice.
    managersOnly: true,
    implemented: true,
  },
  {
    slug: 'mitarbeiter',
    label: 'Mitarbeiter',
    shortDescription: 'Freigaben und Vertretungen',
    description: 'Zeigt, wer Freigaben verantwortet und wer diese Verantwortung zeitlich begrenzt vertritt.',
    icon: Users,
    group: 'organization',
    scope: 'organization',
    adminOnlyWrites: true,
    implemented: true,
  },
  {
    slug: 'kunden',
    label: 'Kunden',
    shortDescription: 'Kundenverwaltung und Defaults',
    description: 'Umschließt Einstellungen für Kundenstammdaten und Kundenprozesse.',
    icon: Building2,
    group: 'organization',
    scope: 'organization',
    adminOnlyWrites: true,
    managersOnly: true,
    implemented: false,
  },
  {
    slug: 'datenexport',
    label: 'Datenexport',
    shortDescription: 'Alle Daten herunterladen',
    description:
      'Lädt jeden Datensatz und jede Originaldatei der Organisation herunter, für einen Wechsel, eine Prüfung oder dein eigenes Archiv.',
    icon: Archive,
    group: 'organization',
    scope: 'organization',
    adminOnly: true,
    implemented: true,
  },
];

export const DEFAULT_SETTINGS_SECTION_SLUG: SettingsSectionSlug = PROFILE.slug;

// Add a path when its page and loading state both supply their own title and body.
const PAGE_FRAMES = new Set<string>([
  '/einstellungen', // The redirect already renders the profile loading view.
  '/einstellungen/profil',
  '/einstellungen/konto-sicherheit',
  '/einstellungen/auftraege-projekte',
  '/einstellungen/organisation',
  '/einstellungen/organisation/ki-wissen',
  '/einstellungen/dokumente',
  '/einstellungen/buchhaltung',
  '/einstellungen/datenexport',
  '/einstellungen/mitarbeiter',
  '/einstellungen/rechnungen',
  '/einstellungen/zeiterfassung',
  '/einstellungen/dashboard',
  '/einstellungen/kalender',
  '/einstellungen/kunden',
  '/einstellungen/grosshaendler',
]);

export function getSettingsRoute(pathname: string): {
  section: SettingsSection;
  knowledge: boolean;
  ownsFrame: boolean;
} {
  const [, slug, child] = pathname.split('/').filter(Boolean);
  const section = getSettingsSectionBySlug(slug ?? '') ?? PROFILE;
  return {
    section,
    knowledge: section.slug === 'organisation' && child === 'ki-wissen',
    ownsFrame: PAGE_FRAMES.has(pathname),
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
