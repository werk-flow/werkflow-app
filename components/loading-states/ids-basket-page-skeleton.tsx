import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Card } from '@/components/ui/card';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

export const IDS_BASKET_BREADCRUMBS = [{ label: 'Bestellungen', href: '/inventar?tab=orders' }];

// Mirrors `IdsBasketTakeover`: the basket's facts, then one card per line
// (its header, shop price, an optional shop note, the choice and the article
// field), then the two actions.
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
        <Skeleton className="h-5 w-28" />
        <div>
          <Skeleton className="h-5 w-full max-w-3xl" />
          <Skeleton className="h-5 w-full xl:hidden" />
          <Skeleton className="h-5 w-2/3 sm:hidden" />
        </div>
        <div className="space-y-3">
          {[true, false].map((hasNote, index) => (
            <Card key={index} className="gap-3 p-3 sm:p-4">
              <div className="flex flex-col gap-1 sm:flex-row sm:justify-between sm:gap-3">
                <div>
                  <Skeleton className="h-5 w-56 max-w-full" />
                  <Skeleton className="h-4 w-32" />
                </div>
                <Skeleton className="h-5 w-16" />
              </div>
              <Skeleton className="h-4 w-36" />
              {hasNote && <Skeleton className="h-4 w-64 max-w-full" />}
              {[0, 1].map((field) => (
                <div key={field} className="grid gap-2">
                  <Skeleton className="h-3.5 w-40" />
                  <Skeleton className="h-9 w-full" />
                </div>
              ))}
            </Card>
          ))}
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <ButtonSkeleton variant="outline" className="w-full sm:w-fit">
            Verwerfen
          </ButtonSkeleton>
          <ButtonSkeleton className="w-full sm:w-fit">Bestellung übernehmen</ButtonSkeleton>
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
