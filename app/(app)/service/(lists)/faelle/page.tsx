import { redirect } from 'next/navigation';

import { ServiceCaseListContent } from '@/components/service/service-case-list-content';
import { getServiceCasePage } from '@/lib/service-cases/list-page-server';
import { parseServiceCaseListQuery } from '@/lib/service-cases/list-page';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function ServiceCasesPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: SearchParams;
}) {
  const query = parseServiceCaseListQuery(await searchParams);
  const result = await getServiceCasePage(query);
  if (!result.success) {
    if (result.error === 'not_authorized') redirect('/auftraege');
    if (['not_authenticated', 'no_active_org', 'not_a_member'].includes(result.error)) redirect('/login');
  }
  return <ServiceCaseListContent initialPage={result.success ? result.page : null} query={query} />;
}
