import Link from 'next/link';
import { redirect } from 'next/navigation';

import { PurchaseOrderDetailView } from '@/components/inventar/order-detail-view';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { Button } from '@/components/ui/button';
import { readPurchaseOrder } from '@/lib/inventory/order-reads';
import { PURCHASE_ORDERS_CRUMB } from '@/lib/inventory/orders-crumb';

export default async function PurchaseOrderPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const result = await readPurchaseOrder(orderId);
  if (result.success) return <PurchaseOrderDetailView key={result.order.id} order={result.order} />;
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
      number="Bestellung"
      state={
        result.error === 'order_not_found'
          ? {
              kind: 'empty',
              empty: {
                title: 'Keine Bestellung gefunden',
                reason: 'Diese Bestellung gibt es in deiner Organisation nicht.',
                action: (
                  <Button variant="outline" asChild>
                    <Link href={PURCHASE_ORDERS_CRUMB.href}>Zu den Bestellungen</Link>
                  </Button>
                ),
              },
            }
          : { kind: 'failed', message: 'Die Bestellung konnte nicht geladen werden' }
      }
    />
  );
}
