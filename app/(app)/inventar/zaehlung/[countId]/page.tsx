import type { ComponentProps } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { DiscardCount, StockCountView } from '@/components/inventar/stock-count-view';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { Button } from '@/components/ui/button';
import { STOCK_COUNT_LINE_LIMIT } from '@/lib/inventory/stock-count';
import { STOCK_COUNT_CRUMB } from '@/lib/inventory/stock-count-crumb';
import { readInventoryStockCount } from '@/lib/inventory/stock-count-read';

const FAILED = 'Die Zählung konnte nicht geladen werden';

/** Why a count cannot be shown, with the way on. */
function unavailableState(error: string, countId: string): ComponentProps<typeof RecordPageFrame>['state'] {
  if (error === 'count_not_found')
    return {
      kind: 'empty',
      empty: {
        title: 'Keine Zählung gefunden',
        reason: 'Diese Zählung gibt es nicht mehr. Vielleicht hat sie jemand verworfen.',
        action: (
          <Button variant="outline" asChild>
            <Link href={STOCK_COUNT_CRUMB.href}>Zu den Lagern</Link>
          </Button>
        ),
      },
    };
  if (error === 'too_many_lines')
    // A count too long to show can still be discarded.
    return {
      kind: 'ready',
      title: 'Zählung',
      main: [
        {
          id: 'fehler',
          region: (
            <RegionLoadError title={FAILED}>
              {`Dieses Lager hält mehr als ${STOCK_COUNT_LINE_LIMIT.toLocaleString('de-DE')} Artikel; so viele zeigt eine Zählung nicht.`}
            </RegionLoadError>
          ),
        },
        {
          id: 'verwerfen',
          region: (
            <div>
              <DiscardCount
                countId={countId}
                trigger={
                  <Button type="button" variant="outline">
                    Zählung verwerfen
                  </Button>
                }
              />
            </div>
          ),
        },
      ],
    };
  return { kind: 'failed', message: FAILED };
}

export default async function StockCountPage({ params }: { params: Promise<{ countId: string }> }) {
  const { countId } = await params;
  const result = await readInventoryStockCount(countId);
  if (result.success) return <StockCountView key={result.count.id} count={result.count} />;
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
      back={STOCK_COUNT_CRUMB}
      number="Zählung"
      state={unavailableState(result.error, countId)}
    />
  );
}
