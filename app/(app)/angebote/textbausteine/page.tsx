import { Suspense } from '@/components/shared/mount-boundary';
import { Plus } from 'lucide-react';
import { redirect } from 'next/navigation';

import { TextBlocksContent } from '@/components/angebote/textbausteine/textbausteine-content';
import { TextBlockListSkeleton } from '@/components/angebote/textbausteine/textbausteine-skeleton';
import { PageActionButton, PageActionProvider, PageActionUnavailable } from '@/components/shared/page-action';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SubpageHeader } from '@/components/shared/subpage-header';
import { logError } from '@/lib/logging';
import { resolvePageMembership } from '@/lib/org/page-context';
import { parseTextBlockListQuery } from '@/lib/price-catalog/list-page';
import { readTextBlockPage } from '@/lib/price-catalog/text-block-reads';
import { isManagerRole } from '@/lib/roles';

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
  if (!membership || !isManagerRole(membership.role)) redirect('/dashboard');

  return (
    <PageActionProvider>
      <div className="space-y-6">
        <SubpageHeader
          title="Textbausteine"
          description="Wiederkehrende Einleitungen, Schlusstexte und Positionsbeschreibungen, die du in ein Angebot übernimmst."
          actions={
            <PageActionButton>
              <Plus className="size-4" />
              Textbaustein anlegen
            </PageActionButton>
          }
        />
        <Suspense fallback={<TextBlockListSkeleton />}>
          <TextBlocksData organizationId={membership.orgId} searchParams={searchParams} />
        </Suspense>
      </div>
    </PageActionProvider>
  );
}
