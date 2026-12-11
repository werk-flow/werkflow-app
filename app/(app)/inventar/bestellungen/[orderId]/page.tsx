import Link from 'next/link';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { PurchaseOrderDetailView } from '@/components/inventar/order-detail-view';
import {
  PURCHASE_ORDER_BREADCRUMBS,
  PurchaseOrderContentSkeleton,
} from '@/components/loading-states/purchase-order-page-skeleton';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { readPurchaseOrder } from '@/lib/inventory/order-reads';

async function PurchaseOrderData({ orderId }: { orderId: string }) {
  const result = await readPurchaseOrder(orderId);
  if (result.success) return <PurchaseOrderDetailView key={result.order.id} order={result.order} />;
  if (
    result.error === 'not_authenticated' ||
    result.error === 'no_active_org' ||
    result.error === 'not_a_member'
  )
    redirect('/login');
  if (result.error === 'not_authorized') redirect('/dashboard');
  if (result.error === 'order_not_found')
    return (
      <EmptyState
        title="Keine Bestellung gefunden"
        reason="Diese Bestellung gibt es in deiner Organisation nicht."
        action={
          <Button variant="outline" asChild>
            <Link href="/inventar?tab=orders">Zu den Bestellungen</Link>
          </Button>
        }
      />
    );
  return (
    <RegionLoadError title="Die Bestellung konnte nicht geladen werden">
      Die Bestellung ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
    </RegionLoadError>
  );
}

export default async function PurchaseOrderPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  return (
    <PageShell>
      <PageHeader title="Bestellung" breadcrumbs={PURCHASE_ORDER_BREADCRUMBS} />
      <PageBody>
        <Suspense fallback={<PurchaseOrderContentSkeleton />}>
          <PurchaseOrderData orderId={orderId} />
        </Suspense>
      </PageBody>
    </PageShell>
  );
}
