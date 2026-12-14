import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { INVOICE_RELEASE_SUBTITLE, ReleaseQueueSkeleton } from '@/components/rechnungen/invoices-skeleton';
import { ReleaseQueue } from '@/components/rechnungen/release-queue';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { TextLink } from '@/components/ui/text-link';
import { RELEASE_QUEUE_CAP, RELEASE_QUEUE_OVERFLOW, readReleaseQueue } from '@/lib/invoices/release-queue';
import type { ReleaseQueueEntry } from '@/lib/invoices/batch-release';
import { logError } from '@/lib/logging';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { canAdminister } from '@/lib/org/can-administer';

// „Alle unauffälligen freigeben“ issues up to BATCH_RELEASE_MAX invoices in one action, each rendered,
// checked and filed (lib/invoices/batch-release.ts); Next reads the limit as a literal.
export const maxDuration = 300;

/** The waiting drafts; 'overflow' when more wait than the list reads, null when the read failed. */
async function readWaitingInvoices(organizationId: string): Promise<ReleaseQueueEntry[] | 'overflow' | null> {
  try {
    return await readReleaseQueue(organizationId);
  } catch (error) {
    if (error instanceof Error && error.message === RELEASE_QUEUE_OVERFLOW) return 'overflow';
    logError('rechnungen.freigabe.read_failed', error);
    return null;
  }
}

async function ReleaseQueueData({ organizationId }: { organizationId: string }) {
  const entries = await readWaitingInvoices(organizationId);
  if (entries === 'overflow') {
    return (
      <RegionLoadError title="Zu viele Rechnungen warten">
        Mehr als {RELEASE_QUEUE_CAP} Rechnungen warten auf Freigabe. Gib sie in der{' '}
        <TextLink href="/rechnungen?status=zur_freigabe">Liste „Zur Freigabe“</TextLink> einzeln frei, bis es
        weniger sind.
      </RegionLoadError>
    );
  }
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
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  if (!canAdminister(membership.role)) redirect('/rechnungen?status=zur_freigabe');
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
