import { RegionLoadError } from '@/components/shared/region-load-error';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { ServiceCaseListSkeleton } from '@/components/loading-states/service-cases-page-skeleton';
import {
  ServiceCaseCreateButton,
  ServiceCaseListContent,
} from '@/components/service/service-case-list-content';
import { SERVICE_SUBPAGES } from '@/components/service/service-subpages';
import { ListSubpageFrame } from '@/components/shared/list-subpage';
import { getServiceCasePage } from '@/lib/service-cases/list-page-server';
import { parseServiceCaseListQuery } from '@/lib/service-cases/list-page';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function ServiceCasesPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: SearchParams;
}) {
  return (
    <ListSubpageFrame
      copy={SERVICE_SUBPAGES.cases}
      button={(label) => <ServiceCaseCreateButton>{label}</ServiceCaseCreateButton>}
    >
      <Suspense fallback={<ServiceCaseListSkeleton />}>
        <ServiceCaseList searchParams={searchParams} />
      </Suspense>
    </ListSubpageFrame>
  );
}

async function ServiceCaseList({ searchParams }: { searchParams: SearchParams }) {
  const query = parseServiceCaseListQuery(await searchParams);
  const result = await getServiceCasePage(query);
  if (!result.success) {
    if (result.error === 'not_authorized') redirect('/auftraege');
    if (['not_authenticated', 'no_active_org', 'not_a_member'].includes(result.error)) redirect('/login');
    return (
      <RegionLoadError title="Servicefälle konnten nicht geladen werden">
        Die Liste ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
      </RegionLoadError>
    );
  }
  return <ServiceCaseListContent initialPage={result.page} query={query} />;
}
