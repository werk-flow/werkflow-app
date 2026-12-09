'use client';

import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { SearchableListSkeleton } from '@/components/shared/searchable-list-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { INVOICE_COLUMNS } from './invoices-columns';

/** The list page's subtitle, which its route skeleton shows too. */
export const INVOICES_SUBTITLE = 'Jede Rechnung mit Kunde, Rechnungsempfänger und Betrag.';

/** Toolbar, count and rows of the list. */
export function InvoicesListSkeleton() {
  return <SearchableListSkeleton columns={INVOICE_COLUMNS} />;
}

export function InvoicesPageSkeleton() {
  return (
    <PageShell>
      <PageHeader
        title="Rechnungen"
        subtitle={INVOICES_SUBTITLE}
        actions={<Skeleton className="h-11 w-44 sm:h-9" />}
      />
      <PageBody>
        <div role="status" aria-label="Rechnungen werden geladen">
          <span className="sr-only">Rechnungen werden geladen.</span>
          <InvoicesListSkeleton />
        </div>
      </PageBody>
    </PageShell>
  );
}

/** The draft's facts, two lines and the totals. */
export function InvoiceEditorSkeleton() {
  return (
    <div className="space-y-8" role="status" aria-label="Rechnung wird geladen">
      <span className="sr-only">Rechnung wird geladen.</span>
      <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-3 sm:p-5">
        {['Kunde', 'Rechnungsempfänger', 'Abrechnen für'].map((fact) => (
          <div key={fact} className="space-y-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-4 w-40 max-w-full" />
          </div>
        ))}
      </div>
      <div className="space-y-4">
        <Skeleton className="h-5 w-28" />
        <div className="divide-y rounded-lg border">
          {[0, 1].map((line) => (
            <div key={line} className="space-y-3 p-4">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ))}
        </div>
      </div>
      <div className="ml-auto w-full max-w-sm space-y-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-5 w-full" />
      </div>
    </div>
  );
}

export function InvoicePageSkeleton() {
  return (
    <PageShell>
      <PageHeader title="Rechnungsentwurf" breadcrumbs={[{ label: 'Rechnungen', href: '/rechnungen' }]} />
      <PageBody>
        <InvoiceEditorSkeleton />
      </PageBody>
    </PageShell>
  );
}

/** „Versand“ while its deliveries load: the title, the two actions and one row. */
export function InvoiceDeliverySkeleton() {
  return (
    <div className="space-y-3" role="status" aria-label="Versand wird geladen">
      <span className="sr-only">Versand wird geladen.</span>
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="mr-auto h-4 w-20" />
        <Skeleton className="h-11 w-56 sm:h-9" />
        <Skeleton className="h-11 w-40 sm:h-9" />
      </div>
      <Skeleton className="h-16 w-full" />
    </div>
  );
}

/** The release list's subtitle, which its route skeleton shows too. */
export const INVOICE_RELEASE_SUBTITLE =
  'Vorgelegte Rechnungen: unauffällige gemeinsam, auffällige einzeln freigeben.';

/** The two groups of the release list, each with its heading and two rows. */
export function ReleaseQueueSkeleton() {
  return (
    <div className="space-y-8" role="status" aria-label="Freigabe wird geladen">
      <span className="sr-only">Freigabe wird geladen.</span>
      {[0, 1].map((group) => (
        <div key={group} className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-4 w-64 max-w-full" />
            </div>
            {group === 0 && <Skeleton className="h-11 w-60 sm:h-9" />}
          </div>
          <div className="space-y-2">
            {[0, 1].map((row) => (
              <Skeleton key={row} className="h-16 w-full rounded-lg" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function InvoiceReleasePageSkeleton() {
  return (
    <PageShell>
      <PageHeader
        title="Freigabe"
        subtitle={INVOICE_RELEASE_SUBTITLE}
        breadcrumbs={[{ label: 'Rechnungen', href: '/rechnungen' }]}
      />
      <PageBody>
        <ReleaseQueueSkeleton />
      </PageBody>
    </PageShell>
  );
}
