import Link from 'next/link';
import { redirect } from 'next/navigation';

import { IdsBasketTakeover } from '@/components/inventar/ids-basket-takeover';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { Button } from '@/components/ui/button';
import { readIdsBasketTakeover } from '@/lib/ids/basket-reads';
import { PURCHASE_ORDERS_CRUMB } from '@/lib/inventory/orders-crumb';

/** A wholesaler shop's basket, returned through IDS Connect, for the office to take over or discard. */
export default async function IdsBasketPage({ params }: { params: Promise<{ basketId: string }> }) {
  const { basketId } = await params;
  const result = await readIdsBasketTakeover(basketId);
  if (result.success) return <IdsBasketTakeover key={result.basket.id} basket={result.basket} />;
  if (
    result.error === 'not_authenticated' ||
    result.error === 'no_active_org' ||
    result.error === 'not_a_member'
  )
    redirect('/login');
  if (result.error === 'not_authorized') redirect('/dashboard');
  return (
    <RecordPageFrame
      variant="standard"
      back={PURCHASE_ORDERS_CRUMB}
      number="Warenkorb"
      state={
        result.error === 'basket_not_found'
          ? {
              kind: 'empty',
              empty: {
                title: 'Kein Warenkorb gefunden',
                reason:
                  'Diesen Warenkorb gibt es in deiner Organisation nicht. Empfangene Warenkörbe stehen bei den Bestellungen.',
                action: (
                  <Button variant="outline" asChild>
                    <Link href={PURCHASE_ORDERS_CRUMB.href}>Zu den Bestellungen</Link>
                  </Button>
                ),
              },
            }
          : { kind: 'failed', message: 'Der Warenkorb konnte nicht geladen werden' }
      }
    />
  );
}
