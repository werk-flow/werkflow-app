import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Skeleton } from '@/components/ui/skeleton';

// Mirrors `StockCountView`'s entry step: the place and its state, the search
// and „Artikel hinzufügen“, then one row per article with its count field.
export function StockCountContentSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-20" />
        </div>
        <Skeleton className="h-[22px] w-16 rounded-md" />
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-end">
        <Skeleton className="h-9 w-full" />
        <div className="grid gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-9 w-full" />
        </div>
      </div>
      <div className="divide-y rounded-lg border">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3">
            <div className="min-w-0 flex-1 basis-48 space-y-1">
              <Skeleton className="h-5 w-48 max-w-full" />
              <Skeleton className="h-4 w-32" />
            </div>
            <Skeleton className="h-12 w-28" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function StockCountPageSkeleton() {
  return (
    <PageShell>
      <PageHeader title="Zählung" breadcrumbs={[{ label: 'Lager', href: '/inventar?tab=locations' }]} />
      <PageBody>
        <StockCountContentSkeleton />
      </PageBody>
    </PageShell>
  );
}
