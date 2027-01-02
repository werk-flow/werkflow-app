'use client';

import type { ReactElement } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import { SettingsWithoutOptions } from '@/components/settings/settings-without-options';
import type { SettingsSectionSlug } from '@/lib/settings/sections';
import { canAdminister } from '@/lib/org/can-administer';
import { BillingSettingsSkeleton } from './billing-settings-skeleton';
import { AccountSecuritySkeleton } from './account-security-skeleton';
import { DocumentSettingsSkeleton } from './document-settings-skeleton';
import { InvoiceSettingsSkeleton } from './invoice-settings-skeleton';
import { AccountingSettingsSkeleton } from './accounting-settings-skeleton';
import { OrganizationExportSkeleton } from './organization-export-skeleton';
import { PersonnelSettingsSkeleton } from './personnel-settings-skeleton';
import { JobPreferencesSkeleton } from './job-preferences-skeleton';
import { ProfileSettingsSkeleton } from '@/components/loading-states/profile-settings-skeleton';
import { OrganizationSettingsSkeleton } from './organization-settings-skeleton';
import { TimeSettingsSkeleton } from './time-settings-skeleton';
import { WholesalerSettingsSkeleton } from './wholesaler-settings-skeleton';

/** What the app shell already knows while a section loads. */
type KnownBeforeLoad = {
  canEdit: boolean;
};

/** One entry per settings route; `lib/conventions/route-loading.test.ts` requires a loading file per page. */
const SECTION_SKELETONS = {
  profil: () => <ProfileSettingsSkeleton />,
  'konto-sicherheit': () => <AccountSecuritySkeleton />,
  'abonnement-abrechnung': () => <BillingSettingsSkeleton />,
  organisation: () => <OrganizationSettingsSkeleton />,
  dokumente: () => <DocumentSettingsSkeleton />,
  rechnungen: () => <InvoiceSettingsSkeleton />,
  grosshaendler: ({ canEdit }) => <WholesalerSettingsSkeleton canEdit={canEdit} />,
  mitarbeiter: () => <PersonnelSettingsSkeleton />,
  'auftraege-projekte': () => <JobPreferencesSkeleton />,
  buchhaltung: () => <AccountingSettingsSkeleton />,
  kunden: () => <SettingsWithoutOptions slug="kunden" loading />,
  datenexport: () => <OrganizationExportSkeleton />,
  kalender: () => <SettingsWithoutOptions slug="kalender" loading />,
  dashboard: () => <SettingsWithoutOptions slug="dashboard" loading />,
  zeiterfassung: () => <TimeSettingsSkeleton />,
} as const satisfies Record<SettingsSectionSlug, (known: KnownBeforeLoad) => ReactElement>;

/** One settings page while it loads, with its title and navigation; rendered inside the settings shell. */
export function SettingsSectionSkeleton({ slug }: { slug: SettingsSectionSlug }): ReactElement {
  const { activeOrg } = useOrganization();
  return SECTION_SKELETONS[slug]({ canEdit: activeOrg !== null && canAdminister(activeOrg.role) });
}
