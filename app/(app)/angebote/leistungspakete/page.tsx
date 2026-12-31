import { redirect } from 'next/navigation';

import { PackagesContent } from '@/components/angebote/leistungspakete/leistungspakete-content';
import { logError } from '@/lib/logging';
import { parseLeistungListQuery } from '@/lib/price-catalog/list-page';
import { readPackagePage } from '@/lib/price-catalog/package-reads';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

export default async function LeistungspaketePage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { membership } = await resolvePageMembership();
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  const organizationId = membership.orgId;
  const query = parseLeistungListQuery(await searchParams);
  const page = await readPackagePage(organizationId, query).catch((error: unknown) => {
    logError('angebote.leistungspakete.read_failed', error);
    return null;
  });
  return <PackagesContent key={organizationId} page={page} query={query} />;
}
