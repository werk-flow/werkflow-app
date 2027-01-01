'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';

import type { StaleRegion } from '@/components/shared/stale-region';
import { useRouterRefresh } from '@/components/ui/refresh-button';

/** A refresh whose answer never comes gives the button back after this time. */
const RETRY_LIMIT_MS = 15_000;

/** The route refresh as a retry a region can await. */
export function useRouteRetry() {
  const { refresh, isPending } = useRouterRefresh();
  const waiting = useRef<Array<() => void>>([]);
  useEffect(() => {
    if (!isPending) for (const end of waiting.current.splice(0)) end();
  }, [isPending]);
  const onRetry = useCallback(
    () =>
      new Promise<void>((resolve) => {
        waiting.current.push(resolve);
        window.setTimeout(resolve, RETRY_LIMIT_MS);
        refresh();
      }),
    [refresh],
  );
  return useMemo(() => ({ onRetry, refresh, isPending }), [onRetry, refresh, isPending]);
}

type GroupRead<T> = {
  shown: T | null;
  stale: Pick<ComponentProps<typeof StaleRegion>, 'stale' | 'onRetry'>;
};

/** `useGroupRead` for a page whose reads share one retry. */
export function useGroupReadWith<T>(
  { onRetry }: Pick<ReturnType<typeof useRouteRetry>, 'onRetry'>,
  read: T | null,
  resetKey?: string,
): GroupRead<T> {
  const [last, setLast] = useState({ resetKey, read });
  const changed = resetKey !== last.resetKey;
  if (changed || (read !== null && read !== last.read)) setLast({ resetKey, read });
  const shown = changed ? read : (read ?? last.read);
  return { shown, stale: { stale: read === null && shown !== null, onRetry } };
}

/** Keep the last successful server read for this key. A first failure has no data to show. */
export function useGroupRead<T>(read: T | null, resetKey?: string): GroupRead<T> {
  return useGroupReadWith(useRouteRetry(), read, resetKey);
}
