import { useState } from 'react';
import { PurchaseOrderDetailView } from '@/components/inventar/order-detail-view';
import { StockCountView } from '@/components/inventar/stock-count-view';
import { PurchaseOrderPageSkeleton } from '@/components/loading-states/purchase-order-page-skeleton';
import { StockCountPageSkeleton } from '@/components/loading-states/stock-count-page-skeleton';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ORDER } from './inventory-goods-receipt-fixture';
import { BASKET } from './ids-basket-fixture';
import { IdsBasketTakeover } from '@/components/inventar/ids-basket-takeover';
import { IdsBasketPageSkeleton } from '@/components/loading-states/ids-basket-page-skeleton';
import { COUNT } from './inventory-stock-count-fixture';

const count = {
  ...COUNT,
  locationName: 'Hauptlager',
  lines: ['Kupferrohr', 'Muffe', 'Siphon', 'Fitting', 'Kugelhahn', 'Rohrschelle', 'Ventil'].map(
    (name, index) => ({
      itemId: String(index),
      name,
      sku: 'K-15',
      unit: 'piece',
      onHand: 10,
      counted: null,
      reviewedOnHand: null,
    }),
  ),
};
const BASKETS: Partial<Record<string, typeof BASKET>> = {
  Warenkorb: BASKET,
  'Nicht bestellt': { ...BASKET, returnKind: 'warenkorb' },
  'Ohne Rückmeldung': { ...BASKET, returnKind: 'warenkorb', returnFlagMissing: true },
  Verworfen: { ...BASKET, state: 'verworfen', returnFlagMissing: true },
};
const order = {
  ...ORDER,
  lines: ORDER.lines.map((line) => ({ ...line, supplierArticleNumber: 'NR-101', priceCents: 500 })),
};
const ORDERS: Partial<Record<string, typeof order>> = {
  Bestellung: order,
  'Offene Bestellung': { ...order, state: 'warenkorb' },
};
export function InventoryRecordLoading() {
  const [record, setRecord] = useState('Bestellung');
  const [ready, setReady] = useState(false);
  const basket = BASKETS[record];
  return (
    <BannerProvider>
      <h1>Komponentenverträge</h1>
      <Button onClick={() => setRecord('Zählung')}>Zählung</Button>
      {['Offene Bestellung', ...Object.keys(BASKETS)].map((name) => (
        <Button key={name} onClick={() => setRecord(name)}>
          {name}
        </Button>
      ))}
      <Button onClick={() => setReady(true)}>Anzeigen</Button>
      <main className="h-dvh">
        {basket ? (
          ready ? (
            <IdsBasketTakeover basket={basket} />
          ) : (
            <IdsBasketPageSkeleton />
          )
        ) : record === 'Zählung' ? (
          ready ? (
            <StockCountView count={count} />
          ) : (
            <StockCountPageSkeleton />
          )
        ) : ready ? (
          <PurchaseOrderDetailView order={ORDERS[record] ?? order} />
        ) : (
          <PurchaseOrderPageSkeleton />
        )}
      </main>
    </BannerProvider>
  );
}
