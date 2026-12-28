'use client';

import { useEffect, useRef, useState, type ComponentProps } from 'react';

import type { StaleRegion } from '@/components/shared/stale-region';
import { useRouterRefresh } from '@/components/ui/refresh-button';

/** A refresh whose answer never comes gives the button back after this time. */
const RETRY_LIMIT_MS = 15_000;

/** Keep the last successful server read for this key. A first failure has no data to show. */
export function useGroupRead<T>(
  read: T | null,
  resetKey?: string,
): {
  shown: T | null;
  stale: Pick<ComponentProps<typeof StaleRegion>, 'stale' | 'onRetry'>;
} {
  const [last, setLast] = useState({ resetKey, read });
  const changed = resetKey !== last.resetKey;
  if (changed || (read !== null && read !== last.read)) setLast({ resetKey, read });
  const { refresh, isPending } = useRouterRefresh();
  const endRetry = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!isPending) endRetry.current?.();
  }, [isPending]);
  const onRetry = () =>
    new Promise<void>((resolve) => {
      endRetry.current = resolve;
      window.setTimeout(resolve, RETRY_LIMIT_MS);
      refresh();
    });
  const shown = changed ? read : (read ?? last.read);
  return { shown, stale: { stale: read === null && shown !== null, onRetry } };
}
