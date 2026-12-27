'use client';

import type { ReactElement } from 'react';
import { usePathname } from 'next/navigation';

import { useOrganization } from '@/components/organization/organization-context';
import { SettingsPlaceholder } from '@/components/settings/settings-placeholder';
import { SettingsShell } from '@/components/settings/settings-shell';
import { getSettingsHref, getSettingsRoute, type SettingsSectionSlug } from '@/lib/settings/sections';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useUserProfile } from '@/components/user/user-profile-context';
import { canAdminister } from '@/lib/org/can-administer';
import { InvoiceSettingsSkeleton } from './invoice-settings-skeleton';
import { AccountingSettingsSkeleton } from './accounting-settings-skeleton';
import { JobPreferencesSkeleton } from './job-preferences-skeleton';
import { ProfileSettingsSkeleton } from '@/components/loading-states/profile-settings-skeleton';
import { OrganizationSettingsSkeleton } from './organization-settings-skeleton';
import { SettingsCardSkeleton } from './settings-card-skeleton';
import {
  AccountSecuritySkeleton,
  EmptyRegionSkeleton,
  OrganizationExportSkeleton,
  WholesalerSettingsSkeleton,
} from './settings-section-skeletons';
import { KiOrganizationMemorySkeleton } from './ki-memory-skeleton';

function TextLinesSkeleton({ lines }: { lines: number }): ReactElement {
  return (
    <div className="space-y-2 sm:col-span-2">
      {Array.from({ length: lines }).map((_, index) => (
        <Skeleton key={index} className="h-4 w-full max-w-2xl" />
      ))}
    </div>
  );
}

/** The file row while the Musterangebot renders; the route's loading state shows the same. */
export function DocumentSampleRowSkeleton(): ReactElement {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3">
        <Skeleton className="size-8" />
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-4 w-20" />
        </div>
      </div>
      <div className="flex gap-2">
        <Skeleton className="h-9 w-24" />
        <Skeleton className="h-9 w-36" />
      </div>
    </div>
  );
}

/** An area without options yet. */
const PLACEHOLDER = (
  <EmptyRegionSkeleton className="rounded-lg border bg-card">
    <SettingsPlaceholder />
  </EmptyRegionSkeleton>
);

/** The billing page's next payment: due date, amount and payment method (components/settings/billing/). */
export function BillingOutlookSkeleton(): ReactElement {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-4 w-32" />
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="grid gap-1">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-36" />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

const BILLING_SECTION = (
  <>
    <SettingsCardSkeleton columns={1}>
      <Skeleton className="h-9 w-32" />
    </SettingsCardSkeleton>
    <BillingOutlookSkeleton />
    <Card>
      <CardHeader>
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-4 w-full max-w-md" />
      </CardHeader>
      <CardContent className="divide-y border-t px-0">
        {Array.from({ length: 3 }).map((_, index) => (
          <div
            key={index}
            className="flex flex-col gap-3 px-6 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-64 max-w-full" />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-8 w-20" />
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  </>
);

/** What the app shell already knows while a section loads. */
type KnownBeforeLoad = {
  canEdit: boolean;
  email: string | undefined;
};

/** One entry per settings route; `lib/conventions/route-loading.test.ts` requires a loading file per page. */
const SECTION_SKELETONS = {
  profil: () => <ProfileSettingsSkeleton />,
  'konto-sicherheit': ({ email, canEdit }) => <AccountSecuritySkeleton email={email} canEdit={canEdit} />,
  'abonnement-abrechnung': () => BILLING_SECTION,
  organisation: () => <OrganizationSettingsSkeleton />,
  dokumente: () => (
    <>
      <SettingsCardSkeleton fieldCount={6} footer />
      <SettingsCardSkeleton columns={1}>
        <TextLinesSkeleton lines={3} />
      </SettingsCardSkeleton>
      <SettingsCardSkeleton columns={1}>
        <DocumentSampleRowSkeleton />
        {/* The Musterangebot's inline PDF (components/shared/pdf-frame.tsx). */}
        <Skeleton className="h-[70dvh] w-full" />
      </SettingsCardSkeleton>
    </>
  ),
  rechnungen: ({ canEdit }) => <InvoiceSettingsSkeleton canEdit={canEdit} />,
  grosshaendler: ({ canEdit }) => <WholesalerSettingsSkeleton canEdit={canEdit} />,
  mitarbeiter: () => (
    <>
      <div className="space-y-4 border-b pb-5">
        <Skeleton className="h-5 w-44" />
        <Skeleton className="h-4 w-full max-w-md" />
        <Skeleton className="h-20 w-full rounded-lg" />
      </div>
      <SettingsCardSkeleton>
        <TextLinesSkeleton lines={2} />
      </SettingsCardSkeleton>
      <SettingsCardSkeleton footer>
        <TextLinesSkeleton lines={3} />
      </SettingsCardSkeleton>
      <SettingsCardSkeleton footer>
        <TextLinesSkeleton lines={3} />
      </SettingsCardSkeleton>
    </>
  ),
  'auftraege-projekte': () => <JobPreferencesSkeleton />,
  buchhaltung: () => <AccountingSettingsSkeleton />,
  kunden: () => PLACEHOLDER,
  datenexport: () => <OrganizationExportSkeleton />,
  kalender: () => PLACEHOLDER,
  dashboard: () => PLACEHOLDER,
  zeiterfassung: () => (
    <>
      <SettingsCardSkeleton footer>
        <div className="grid gap-1.5 sm:col-span-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-9 w-full" />
        </div>
        {Array.from({ length: 2 }).map((_, index) => (
          <div key={index} className="grid gap-1.5">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-9 w-full" />
          </div>
        ))}
      </SettingsCardSkeleton>
      <SettingsCardSkeleton fieldCount={2} footer>
        <TextLinesSkeleton lines={2} />
      </SettingsCardSkeleton>
      <SettingsCardSkeleton fieldCount={3} columns={3} footer>
        <TextLinesSkeleton lines={2} />
      </SettingsCardSkeleton>
      <SettingsCardSkeleton fieldCount={1} footer />
      <SettingsCardSkeleton>
        <TextLinesSkeleton lines={3} />
      </SettingsCardSkeleton>
      <SettingsCardSkeleton columns={1}>
        <Skeleton className="h-9 w-52" />
      </SettingsCardSkeleton>
    </>
  ),
} as const satisfies Record<SettingsSectionSlug, (known: KnownBeforeLoad) => ReactElement>;

/** Content skeleton of one settings subpage; rendered inside the settings shell. */
export function SettingsSectionSkeleton({ slug }: { slug: SettingsSectionSlug }): ReactElement {
  const { activeOrg } = useOrganization();
  const { profile } = useUserProfile();
  const content = SECTION_SKELETONS[slug]({
    canEdit: activeOrg !== null && canAdminister(activeOrg.role),
    email: profile?.email,
  });
  // A section with its own frame brings its own distances.
  if (getSettingsRoute(getSettingsHref(slug)).ownsFrame) return content;
  return <div className="space-y-6">{content}</div>;
}

/** The section skeleton of the current route, for boundaries that sit above the subpage (layout guard, org switch). */
export function EinstellungenContentSkeleton(): ReactElement {
  const { section, knowledge } = getSettingsRoute(usePathname());
  return knowledge ? <KiOrganizationMemorySkeleton /> : <SettingsSectionSkeleton slug={section.slug} />;
}

/**
 * Org-switch overlay: SwitchTargetScope supplies the destination membership, including its navigation.
 * Inert, because a loading screen takes no input and its focus would leave with it.
 */
export function EinstellungenPageSkeleton(): ReactElement {
  return (
    <div inert className="h-full">
      <SettingsShell>
        <EinstellungenContentSkeleton />
      </SettingsShell>
    </div>
  );
}
