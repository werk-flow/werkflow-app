import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { IdsBasketTakeover } from '@/components/inventar/ids-basket-takeover';
import {
  IDS_BASKET_BREADCRUMBS,
  IdsBasketContentSkeleton,
} from '@/components/loading-states/ids-basket-page-skeleton';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { EmptyState } from '@/components/ui/empty-state';
import { TextLink } from '@/components/ui/text-link';
import { readIdsBasketTakeover } from '@/lib/ids/basket-reads';

async function IdsBasketData({ basketId }: { basketId: string }) {
  const result = await readIdsBasketTakeover(basketId);
  if (result.success) return <IdsBasketTakeover key={result.basket.id} basket={result.basket} />;
  if (
    result.error === 'not_authenticated' ||
    result.error === 'no_active_org' ||
    result.error === 'not_a_member'
  )
    redirect('/login');
  if (result.error === 'not_authorized') redirect('/dashboard');
  if (result.error === 'basket_not_found')
    return (
      <EmptyState
        title="Kein Warenkorb gefunden"
        description="Diesen Warenkorb gibt es in deiner Organisation nicht. Empfangene Warenkörbe stehen bei den Bestellungen."
        action={<TextLink href="/inventar?tab=orders">Zu den Bestellungen</TextLink>}
      />
    );
  return (
    <RegionLoadError title="Der Warenkorb konnte nicht geladen werden">
      Der Warenkorb ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
    </RegionLoadError>
  );
}

/** A wholesaler shop's basket, returned through IDS Connect, for the office to take over or discard. */
export default async function IdsBasketPage({ params }: { params: Promise<{ basketId: string }> }) {
  const { basketId } = await params;
  return (
    <PageShell>
      <PageHeader title="Warenkorb" breadcrumbs={IDS_BASKET_BREADCRUMBS} />
      <PageBody>
        <Suspense fallback={<IdsBasketContentSkeleton />}>
          <IdsBasketData basketId={basketId} />
        </Suspense>
      </PageBody>
    </PageShell>
  );
}
