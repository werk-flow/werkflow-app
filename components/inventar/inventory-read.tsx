import { createContext, useState, type ComponentProps, type ReactNode } from 'react';
import { StaleRegion } from '@/components/shared/stale-region';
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

export function InventoryReadRegion({ stale, children }: { stale: boolean; children: ReactNode }) {
  const { refresh, isPending } = useRouterRefresh();
  const retry = { onRetry: async () => refresh(), retryPending: isPending };
  return (
    <StaleStockContext value={stale ? retry : null}>
      <StaleRegion stale={stale} onRetry={retry.onRetry} retryPending={retry.retryPending}>
        {children}
      </StaleRegion>
    </StaleStockContext>
  );
}
