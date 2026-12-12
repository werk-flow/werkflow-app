import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export const IDS_BASKET_BREADCRUMBS = [{ label: 'Bestellungen', href: '/inventar?tab=orders' }];

// Mirrors `IdsBasketTakeover`: the basket's facts, then one card per line
// with its decision, then the two actions.
export function IdsBasketContentSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="contents">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-5 w-48 max-w-full" />
          </div>
        ))}
      </div>
      <div className="space-y-4">
        <Skeleton className="h-6 w-28" />
        <Skeleton className="h-5 w-full max-w-xl" />
        <div className="space-y-3">
          {Array.from({ length: 3 }, (_, index) => (
            <Card key={index} className="gap-3 p-3 sm:p-4">
              <div className="flex justify-between gap-3">
                <Skeleton className="h-5 w-56 max-w-full" />
                <Skeleton className="h-5 w-16" />
              </div>
              <Skeleton className="h-4 w-64 max-w-full" />
              <Skeleton className="h-9 w-full" />
            </Card>
          ))}
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Skeleton className="h-9 w-full sm:w-28" />
          <Skeleton className="h-9 w-full sm:w-48" />
        </div>
      </div>
    </div>
  );
}

export function IdsBasketPageSkeleton() {
  return (
    <PageShell>
      <PageHeader title="Warenkorb" breadcrumbs={IDS_BASKET_BREADCRUMBS} />
      <PageBody>
        <IdsBasketContentSkeleton />
      </PageBody>
    </PageShell>
  );
}
