import { redirect } from 'next/navigation';

import { TextBlocksContent } from '@/components/angebote/textbausteine/textbausteine-content';
import { logError } from '@/lib/logging';
import { parseTextBlockListQuery } from '@/lib/price-catalog/list-page';
import { readTextBlockPage } from '@/lib/price-catalog/text-block-reads';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

export default async function TextbausteinePage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { membership } = await resolvePageMembership();
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  const organizationId = membership.orgId;
  const query = parseTextBlockListQuery(await searchParams);
  const page = await readTextBlockPage(organizationId, query).catch((error: unknown) => {
    logError('angebote.textbausteine.read_failed', error);
    return null;
  });
  return <TextBlocksContent key={organizationId} page={page} query={query} organizationId={organizationId} />;
}
