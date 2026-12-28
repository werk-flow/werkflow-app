import type { ReactNode } from 'react';

import type { RecordStep } from '@/components/shared/record-groups';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { StatusPill } from '@/components/ui/badge';
import type { StockCount } from '@/lib/inventory/stock-count';
import { STOCK_COUNT_CRUMB } from '@/lib/inventory/stock-count-crumb';
import { INVENTORY_LOCATION_TYPE_LABELS } from '@/lib/inventory/types';

/** A count as a record, the same frame while it is counted, checked and booked. */
export function CountRecord({
  count,
  next,
  section,
}: {
  count: StockCount;
  /** What the count waits for; a booked one waits for nothing. */
  next?: RecordStep;
  section?: { title: string; count?: number; note?: string; content: ReactNode } | undefined;
}) {
  const counted = count.lines.filter((line) => line.counted !== null).length;
  return (
    <RecordPageFrame
      variant="standard"
      back={STOCK_COUNT_CRUMB}
      number="Zählung"
      state={{
        kind: 'ready',
        title: `Zählung in ${count.locationName}`,
        badges: (
          <StatusPill domain="stockCount" state={count.status}>
            {count.status === 'booked' ? 'Gebucht' : 'Offen'}
          </StatusPill>
        ),
        // Under the title, so whoever counts along a long list sees it first.
        customer: `${counted} von ${count.lines.length} Artikeln gezählt`,
        ...(next && { next }),
        ...(section && {
          main: [
            {
              id: 'artikel',
              title: section.title,
              ...(section.count !== undefined && { count: section.count }),
              ...(section.note && { note: section.note }),
              state: { kind: 'ready', content: section.content },
            },
          ],
        }),
        facts: [
          {
            id: 'typ',
            title: 'Typ',
            state: { kind: 'ready', content: INVENTORY_LOCATION_TYPE_LABELS[count.locationType] },
          },
        ],
      }}
    />
  );
}
