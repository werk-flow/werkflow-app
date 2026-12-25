import { notFound, redirect } from 'next/navigation';

import { AutomationsContent } from '@/components/automationen/automations-content';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { logError } from '@/lib/logging';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';
import { parsePhotoCaseListQuery } from '@/lib/photo-cases/list-page';
import { readPhotoCasePage } from '@/lib/photo-cases/list-page-server';
import { isAutomationReleasedFor } from '@/lib/photo-cases/release-gate';

export default async function AutomationenPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ membership }, params] = await Promise.all([resolvePageMembership(), searchParams]);
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');

  const organizationId = membership.orgId;
  const query = parsePhotoCaseListQuery(params);
  // The release alone decides whether this address exists here, so nothing below runs without it.
  const released = await isAutomationReleasedFor(organizationId).catch((error: unknown) => {
    logError('automationen.release_read_failed', error);
    return null;
  });
  if (released === false) notFound();
  const data =
    released &&
    (await readPhotoCasePage(organizationId, query).catch((error: unknown) => {
      logError('automationen.read_failed', error);
      return null;
    }));
  if (!data) {
    return (
      <ListPage title="Automationen">
        <ListPageContent
          results={{ kind: 'failed', message: 'Die Automationen konnten nicht geladen werden' }}
        />
      </ListPage>
    );
  }
  return <AutomationsContent organizationId={organizationId} query={query} data={data} />;
}
