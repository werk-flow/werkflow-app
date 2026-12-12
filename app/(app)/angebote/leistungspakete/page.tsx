import { Suspense } from '@/components/shared/mount-boundary';
import { Plus } from 'lucide-react';
import { redirect } from 'next/navigation';

import { PackagesContent } from '@/components/angebote/leistungspakete/leistungspakete-content';
import { PackageListSkeleton } from '@/components/angebote/leistungspakete/leistungspakete-skeleton';
import { PageActionButton, PageActionProvider, PageActionUnavailable } from '@/components/shared/page-action';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SubpageHeader } from '@/components/shared/subpage-header';
import { logError } from '@/lib/logging';
import { resolvePageMembership } from '@/lib/org/page-context';
import { parseLeistungListQuery } from '@/lib/price-catalog/list-page';
import { readPackagePage } from '@/lib/price-catalog/package-reads';
import { isManagerRole } from '@/lib/roles';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function PackagesData({
  organizationId,
  searchParams,
}: {
  organizationId: string;
  searchParams: SearchParams;
}) {
  // A Paket list takes the URL state of the Leistungen: view, search and page.
  const query = parseLeistungListQuery(await searchParams);
  const page = await readPackagePage(organizationId, query).catch((error: unknown) => {
    logError('angebote.leistungspakete.read_failed', error);
    return null;
  });
  if (!page) {
    // The create dialog lives in PackagesContent, so „Leistungspaket anlegen“ hides with it.
    return (
      <>
        <PageActionUnavailable />
        <RegionLoadError title="Leistungspakete konnten nicht geladen werden">
          Die Liste ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
        </RegionLoadError>
      </>
    );
  }
  return <PackagesContent {...page} query={query} />;
}

export default async function LeistungspaketePage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: SearchParams;
}) {
  const { membership } = await resolvePageMembership();
  // Free lines carry sale prices, an office fact: a field worker never opens this page.
  if (!membership || !isManagerRole(membership.role)) redirect('/dashboard');

  return (
    <PageActionProvider>
      <div className="space-y-6">
        <SubpageHeader
          title="Leistungspakete"
          description="Leistungen, Artikel und freie Positionen mit Mengen, die du mit einem Klick in einen Titel eines Angebots übernimmst."
          actions={
            <PageActionButton>
              <Plus className="size-4" />
              Leistungspaket anlegen
            </PageActionButton>
          }
        />
        <Suspense fallback={<PackageListSkeleton />}>
          <PackagesData organizationId={membership.orgId} searchParams={searchParams} />
        </Suspense>
      </div>
    </PageActionProvider>
  );
}
