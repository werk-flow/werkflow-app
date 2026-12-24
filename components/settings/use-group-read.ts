'use client';

import { useState } from 'react';

import type { FormGroupProps } from '@/components/shared/form-body';
import { useRouterRefresh } from '@/components/ui/refresh-button';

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
  const { refresh } = useRouterRefresh();
  const shown = read ?? last;
  return { shown, stale: { stale: read === null && shown !== null, onRetry: async () => refresh() } };
}
