'use client';

import { useEffect, useRef, useState } from 'react';

import type { FormGroupProps } from '@/components/shared/form-body';
import { useRouterRefresh } from '@/components/ui/refresh-button';

/** A refresh whose answer never comes gives the button back after this time. */
const RETRY_LIMIT_MS = 15_000;

/**
 * What a group of a settings page read from the server; null when the read failed. A failed refresh keeps the
 * last values and the person's draft, and the group offers the retry.
 */
export function useGroupRead<T>(read: T | null): {
  shown: T | null;
  stale: NonNullable<FormGroupProps['stale']>;
} {
  const [last, setLast] = useState(read);
  if (read !== null && read !== last) setLast(read);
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
  const shown = read ?? last;
  return { shown, stale: { stale: read === null && shown !== null, onRetry } };
}
