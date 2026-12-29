import type { IdsWaitingBaskets } from '@/lib/ids/basket-schemas';
import type { PurchaseOrderPage } from '@/lib/inventory/order-schemas';
import type { InventoryMovementPage, InventoryOverview } from '@/lib/inventory/types';
import { createContext, useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { DEFAULT_STALE_NOTICE, StaleRegion } from '@/components/shared/stale-region';
import { useRouterRefresh } from '@/components/ui/refresh-button';

/**
 * What a page shows after each of its reads: this read, or after a failed one the last read
 * of the same key, so an open dialog keeps its entries. Null when that key never loaded.
 */
export function useLastRead<Read extends object>(
  /** The caller and the query of the read: another one never shows this one's records. */
  readKey: string,
  /** Null when the read failed; the same object until the next read. */
  read: Read | null,
): Read | null {
  const [last, setLast] = useState({ readKey, read });
  if (last.readKey !== readKey || (read && last.read !== read)) setLast({ readKey, read });
  return read ?? (last.readKey === readKey ? last.read : null);
}

type Retry = Pick<ComponentProps<typeof StaleRegion>, 'onRetry' | 'retryPending'>;

// A transfer opens in a portal. It needs the same retry as the list behind it,
// whose inert content cannot prevent the dialog from submitting.
export const StaleStockContext = createContext<Retry | null>(null);

export function InventoryReadRegion({
  stale,
  children,
  notice = DEFAULT_STALE_NOTICE,
}: {
  stale: boolean;
  children: ReactNode;
  notice?: string;
}) {
  const { refresh, isPending } = useRouterRefresh();
  const retry = { onRetry: async () => refresh(), retryPending: isPending };
  return (
    <StaleStockContext value={stale ? retry : null}>
      <StaleRegion stale={stale} notice={notice} onRetry={retry.onRetry} retryPending={retry.retryPending}>
        {children}
      </StaleRegion>
    </StaleStockContext>
  );
}

export type OfficeReads = {
  readKey: string;
  overview: InventoryOverview | null;
  /** The movement history's page; null on every other tab. */
  history: InventoryMovementPage | null;
  /** The orders' page; null on every other tab. */
  orders: PurchaseOrderPage | null;
  /** The received IDS baskets waiting for the office; null on every other tab. */
  waitingBaskets: IdsWaitingBaskets | null;
};

export type OfficeRead = Omit<OfficeReads, 'overview'> & {
  overview: InventoryOverview;
  ordersStale: boolean;
  basketsStale: boolean;
};

/** Keep each failed region's rows only for the same organization, reader and query. */
export function useOfficeRead({ readKey, overview, history, orders, waitingBaskets }: OfficeReads) {
  const movements = useLastRead(readKey, history?.status === 'loaded' ? history : null);
  const purchases = useLastRead(readKey, orders?.status === 'loaded' ? orders : null);
  const lastBaskets = useLastRead(readKey, waitingBaskets?.status === 'loaded' ? waitingBaskets : null);
  // An empty basket list has no heading. Keep the named failure and retry when no rows remain.
  const baskets = lastBaskets?.baskets.length ? lastBaskets : null;
  const read = useMemo(
    () =>
      overview && {
        readKey,
        overview,
        history: movements ?? history,
        orders: purchases ?? orders,
        waitingBaskets: baskets ?? waitingBaskets,
        ordersStale: orders?.status === 'failed' && !!purchases,
        basketsStale: waitingBaskets?.status === 'failed' && !!baskets,
      },
    [readKey, overview, movements, history, purchases, orders, baskets, waitingBaskets],
  );
  return {
    shown: useLastRead<OfficeRead>(readKey, read),
    stale: !read || (history?.status === 'failed' && !!movements),
  };
}
