import Link from 'next/link';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { DiscardCount, StockCountView } from '@/components/inventar/stock-count-view';
import { StockCountContentSkeleton } from '@/components/loading-states/stock-count-page-skeleton';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { readInventoryStockCount } from '@/lib/inventory/stock-count-read';
import { STOCK_COUNT_LINE_LIMIT } from '@/lib/inventory/stock-count';

const STOCK_COUNT_BREADCRUMBS = [{ label: 'Lager', href: '/inventar?tab=locations' }];

async function StockCountData({ countId }: { countId: string }) {
  const result = await readInventoryStockCount(countId);
  if (result.success) return <StockCountView key={result.count.id} count={result.count} />;
  if (
    result.error === 'not_authenticated' ||
    result.error === 'no_active_org' ||
    result.error === 'not_a_member'
  )
    redirect('/login');
  if (result.error === 'not_authorized') redirect('/dashboard');
  if (result.error === 'count_not_found')
    return (
      <EmptyState
        title="Keine Zählung gefunden"
        reason="Diese Zählung gibt es nicht mehr. Vielleicht hat sie jemand verworfen."
        action={
          <Button variant="outline" asChild>
            <Link href="/inventar?tab=locations">Zu den Lagern</Link>
          </Button>
        }
      />
    );
  if (result.error === 'too_many_lines')
    return (
      <div className="space-y-4">
        <RegionLoadError title="Die Zählung konnte nicht geladen werden">
          {`Dieses Lager hält mehr als ${STOCK_COUNT_LINE_LIMIT.toLocaleString('de-DE')} Artikel; so viele zeigt eine Zählung nicht.`}
        </RegionLoadError>
        <DiscardCount countId={countId} />
      </div>
    );
  return (
    <RegionLoadError title="Die Zählung konnte nicht geladen werden">
      Die Zählung ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
    </RegionLoadError>
  );
}

export default async function StockCountPage({ params }: { params: Promise<{ countId: string }> }) {
  const { countId } = await params;
  return (
    <PageShell>
      <PageHeader title="Zählung" breadcrumbs={STOCK_COUNT_BREADCRUMBS} />
      <PageBody>
        <Suspense fallback={<StockCountContentSkeleton />}>
          <StockCountData countId={countId} />
        </Suspense>
      </PageBody>
    </PageShell>
  );
}
