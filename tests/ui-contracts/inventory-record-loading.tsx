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
const order = {
  ...ORDER,
  lines: ORDER.lines.map((line) => ({ ...line, supplierArticleNumber: 'NR-101', priceCents: 500 })),
};
export function InventoryRecordLoading() {
  const [record, setRecord] = useState('Bestellung');
  const [ready, setReady] = useState(false);
  return (
    <BannerProvider>
      <h1>Komponentenverträge</h1>
      <Button onClick={() => setRecord('Zählung')}>Zählung</Button>
      <Button onClick={() => setRecord('Warenkorb')}>Warenkorb</Button>
      <Button onClick={() => setReady(true)}>Anzeigen</Button>
      <main className="h-dvh">
        {record === 'Warenkorb' ? (
          ready ? (
            <IdsBasketTakeover basket={BASKET} />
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
          <PurchaseOrderDetailView order={order} />
        ) : (
          <PurchaseOrderPageSkeleton />
        )}
      </main>
    </BannerProvider>
  );
}
