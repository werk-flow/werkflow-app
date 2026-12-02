import type { ReactElement } from 'react';

import { DetailPageHeader } from '@/components/shared/detail-page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Skeleton } from '@/components/ui/skeleton';

/** Route loading state of „Abrechnung prüfen“: the shell, header and source cards of `BillingReviewPage`. */
export function BillingReviewSkeleton(): ReactElement {
  return (
    <PageShell className="bg-muted/20">
      <DetailPageHeader
        breadcrumbs={[{ label: 'Aufträge', href: '/auftraege' }, { label: 'Abrechnung prüfen' }]}
        title={<Skeleton className="h-7 w-64 max-w-full" />}
        subtitle="Abrechnung prüfen"
      />
      <PageBody maxWidth="wide">
        <div className="space-y-3" role="status" aria-label="Abrechnung wird geladen">
          <Skeleton className="h-5 w-56 max-w-full" />
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="space-y-3 rounded-lg border bg-card p-4 shadow-xs">
              <div className="flex justify-between gap-2">
                <Skeleton className="h-4 w-64 max-w-full" />
                <Skeleton className="h-5 w-24 rounded-full" />
              </div>
              <Skeleton className="h-4 w-96 max-w-full" />
              <Skeleton className="h-9 w-full sm:w-1/4" />
            </div>
          ))}
        </div>
      </PageBody>
    </PageShell>
  );
}
