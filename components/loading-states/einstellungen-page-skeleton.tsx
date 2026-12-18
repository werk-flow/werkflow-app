'use client';

import type { ReactElement } from 'react';
import { usePathname } from 'next/navigation';

import { useOrganization } from '@/components/organization/organization-context';
import { SettingsPlaceholder } from '@/components/settings/settings-placeholder';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useUserProfile } from '@/components/user/user-profile-context';
import { canAdminister } from '@/lib/org/can-administer';
import { InvoiceSettingsSkeleton } from './invoice-settings-skeleton';
import { SettingsCardSkeleton } from './settings-card-skeleton';
import {
  AccountSecuritySkeleton,
  EmptyRegionSkeleton,
  JobsProjectsSettingsSkeleton,
  OrganizationExportSkeleton,
  OrganizationSettingsSkeleton,
  ProfileSettingsSkeleton,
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
  organizationName: string;
  canEdit: boolean;
  email: string | undefined;
};

/** One entry per settings route; `lib/conventions/route-loading.test.ts` requires a loading file per page. */
const SECTION_SKELETONS = {
  profil: () => <ProfileSettingsSkeleton />,
  'konto-sicherheit': ({ email }) => <AccountSecuritySkeleton email={email} />,
  'abonnement-abrechnung': () => BILLING_SECTION,
  organisation: ({ canEdit }) => <OrganizationSettingsSkeleton canEdit={canEdit} />,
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
  // One card per offered wholesaler (components/settings/wholesaler-connection-list.tsx).
  grosshaendler: () => (
    <>
      <SettingsCardSkeleton fieldCount={4} footer />
      <SettingsCardSkeleton fieldCount={4} footer />
    </>
  ),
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
  'auftraege-projekte': ({ organizationName, canEdit }) => (
    <JobsProjectsSettingsSkeleton organizationName={organizationName} canEdit={canEdit} />
  ),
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
} as const satisfies Record<string, (known: KnownBeforeLoad) => ReactElement>;

type SettingsSkeletonSlug = keyof typeof SECTION_SKELETONS;

function isSettingsSkeletonSlug(slug: string): slug is SettingsSkeletonSlug {
  return Object.hasOwn(SECTION_SKELETONS, slug);
}

/** Content skeleton of one settings subpage; rendered inside the settings shell. */
export function SettingsSectionSkeleton({ slug }: { slug: SettingsSkeletonSlug }): ReactElement {
  const { activeOrg } = useOrganization();
  const { profile } = useUserProfile();
  return (
    <div className="space-y-6">
      {SECTION_SKELETONS[slug]({
        organizationName: activeOrg?.name ?? 'der aktiven Organisation',
        canEdit: activeOrg !== null && canAdminister(activeOrg.role),
        email: profile?.email,
      })}
    </div>
  );
}

/** The section skeleton of the current route, for boundaries that sit above the subpage (layout guard, org switch). */
export function EinstellungenContentSkeleton(): ReactElement {
  const segments = usePathname().split('/').filter(Boolean);
  const slug = segments[1] ?? '';
  // Organisation's one subpage has a frame of its own.
  if (slug === 'organisation' && segments[2] === 'ki-wissen') return <KiOrganizationMemorySkeleton />;
  return <SettingsSectionSkeleton slug={isSettingsSkeletonSlug(slug) ? slug : 'profil'} />;
}

/** Org-switch overlay: mirrors `SettingsShell` (area header, `w-72` section nav from `md`, subpage heading). */
export function EinstellungenPageSkeleton(): ReactElement {
  return (
    <PageShell className="bg-background">
      <PageHeader
        title="Einstellungen"
        nav={
          <div className="md:pb-2">
            <div className="flex h-9 items-center gap-1 md:hidden">
              <Skeleton className="mx-3 h-4 w-14" />
              <Skeleton className="mx-3 h-4 w-32" />
              <Skeleton className="mx-3 h-4 w-28" />
            </div>
          </div>
        }
      />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside aria-label="Einstellungsbereiche" className="hidden w-72 shrink-0 border-r p-4 md:block">
          <div className="space-y-1">
            <Skeleton className="mb-2 h-4 w-24" />
            {Array.from({ length: 9 }).map((_, index) => (
              <Skeleton key={index} className="h-13 w-full rounded-lg" />
            ))}
          </div>
        </aside>
        <PageBody>
          <div className="mx-auto w-full max-w-5xl">
            <div className="mb-6 space-y-2">
              <Skeleton className="h-7 w-48" />
              <Skeleton className="h-4 w-full max-w-lg" />
            </div>
            <EinstellungenContentSkeleton />
          </div>
        </PageBody>
      </div>
    </PageShell>
  );
}
