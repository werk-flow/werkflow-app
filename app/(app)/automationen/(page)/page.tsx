import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';

import { AutomationsContent } from '@/components/automationen/automations-content';
import { UrlFlashBanner } from '@/components/ui/banner';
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
  return (
    <>
      <Suspense fallback={null}>
        <UrlFlashBanner paramKey="geloescht" messageTemplate="Der Eintrag wurde gelöscht." />
      </Suspense>
      <AutomationsContent organizationId={organizationId} query={query} data={data} />
    </>
  );
}
