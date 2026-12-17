import { redirect } from 'next/navigation';

import { ANGEBOTE_SUBPAGES } from '@/components/angebote/angebote-subpages';
import { PackagesContent } from '@/components/angebote/leistungspakete/leistungspakete-content';
import { PackageListSkeleton } from '@/components/angebote/leistungspakete/leistungspakete-skeleton';
import { ListSubpage } from '@/components/shared/list-subpage';
import { PageActionUnavailable } from '@/components/shared/page-action';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { logError } from '@/lib/logging';
import { parseLeistungListQuery } from '@/lib/price-catalog/list-page';
import { readPackagePage } from '@/lib/price-catalog/package-reads';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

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
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');

  return (
    <ListSubpage copy={ANGEBOTE_SUBPAGES.packages} skeleton={<PackageListSkeleton />}>
      <PackagesData organizationId={membership.orgId} searchParams={searchParams} />
    </ListSubpage>
  );
}
