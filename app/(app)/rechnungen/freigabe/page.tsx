import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { INVOICE_RELEASE_SUBTITLE, ReleaseQueueSkeleton } from '@/components/rechnungen/invoices-skeleton';
import { ReleaseQueue } from '@/components/rechnungen/release-queue';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { readReleaseQueue } from '@/lib/invoices/release-queue';
import { logError } from '@/lib/logging';
import { resolvePageMembership } from '@/lib/org/page-context';
import { isManagerRole } from '@/lib/roles';

// „Alle unauffälligen freigeben“ issues up to BATCH_RELEASE_MAX invoices in one action, each rendered,
// checked and filed (lib/invoices/batch-release.ts); Next reads the limit as a literal.
export const maxDuration = 300;

async function ReleaseQueueData({ organizationId }: { organizationId: string }) {
  const entries = await readReleaseQueue(organizationId).catch((error: unknown) => {
    logError('rechnungen.freigabe.read_failed', error);
    return null;
  });
  if (!entries) {
    return (
      <RegionLoadError title="Die Freigabe konnte nicht geladen werden">
        Die vorgelegten Rechnungen sind gerade nicht erreichbar. Versuche es in einem Moment erneut.
      </RegionLoadError>
    );
  }
  return <ReleaseQueue entries={entries} />;
}

/** The Admin's release list; Büro reads its waiting invoices in the list's „Zur Freigabe“ filter. */
export default async function InvoiceReleasePage() {
  const { membership } = await resolvePageMembership();
  if (!membership || !isManagerRole(membership.role)) redirect('/dashboard');
  if (membership.role !== 'admin') redirect('/rechnungen?status=zur_freigabe');
  return (
    <PageShell>
      <PageHeader
        title="Freigabe"
        subtitle={INVOICE_RELEASE_SUBTITLE}
        breadcrumbs={[{ label: 'Rechnungen', href: '/rechnungen' }]}
      />
      <PageBody>
        <Suspense fallback={<ReleaseQueueSkeleton />}>
          <ReleaseQueueData organizationId={membership.orgId} />
        </Suspense>
      </PageBody>
    </PageShell>
  );
}
