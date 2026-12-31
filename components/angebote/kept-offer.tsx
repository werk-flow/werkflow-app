'use client';

import type { ReactNode } from 'react';

import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';

/**
 * One offer's page through a refresh that fails: it keeps the offer, the typed changes and the open dialog,
 * says the data may be out of date and offers the retry. Only a first read without an offer shows its failure.
 */
export function KeptOffer({
  offerId,
  failed,
  children,
}: {
  offerId: string;
  /** The read of this render failed, so `children` is its failure. */
  failed: boolean;
  children: ReactNode;
}) {
  const { shown, stale } = useGroupRead(failed ? null : children, offerId);
  if (!shown) return children;
  return (
    <StaleRegion stale={stale.stale} onRetry={stale.onRetry} fill>
      {shown}
    </StaleRegion>
  );
}
