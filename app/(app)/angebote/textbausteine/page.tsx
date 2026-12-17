import { redirect } from 'next/navigation';

import { ANGEBOTE_SUBPAGES } from '@/components/angebote/angebote-subpages';
import { TextBlocksContent } from '@/components/angebote/textbausteine/textbausteine-content';
import { TextBlockListSkeleton } from '@/components/angebote/textbausteine/textbausteine-skeleton';
import { ListSubpage } from '@/components/shared/list-subpage';
import { PageActionUnavailable } from '@/components/shared/page-action';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { logError } from '@/lib/logging';
import { parseTextBlockListQuery } from '@/lib/price-catalog/list-page';
import { readTextBlockPage } from '@/lib/price-catalog/text-block-reads';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function TextBlocksData({
  organizationId,
  searchParams,
}: {
  organizationId: string;
  searchParams: SearchParams;
}) {
  const query = parseTextBlockListQuery(await searchParams);
  const page = await readTextBlockPage(organizationId, query).catch((error: unknown) => {
    logError('angebote.textbausteine.read_failed', error);
    return null;
  });
  if (!page) {
    // The create dialog lives in TextBlocksContent, so „Textbaustein anlegen“ hides with it.
    return (
      <>
        <PageActionUnavailable />
        <RegionLoadError title="Textbausteine konnten nicht geladen werden">
          Die Liste ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
        </RegionLoadError>
      </>
    );
  }
  return <TextBlocksContent {...page} query={query} organizationId={organizationId} />;
}

export default async function TextbausteinePage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: SearchParams;
}) {
  const { membership } = await resolvePageMembership();
  // Offer texts are the office's: a field worker never opens this page.
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');

  return (
    <ListSubpage copy={ANGEBOTE_SUBPAGES.textBlocks} skeleton={<TextBlockListSkeleton />}>
      <TextBlocksData organizationId={membership.orgId} searchParams={searchParams} />
    </ListSubpage>
  );
}
