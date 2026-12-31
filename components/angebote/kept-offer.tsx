'use client';

import { createContext, type ReactNode, use } from 'react';

import { type RetryStale, useStaleRecordGuard } from '@/components/dokumente/stale-record-guard';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';

const RetryOfferContext = createContext<RetryStale>(undefined);

/**
 * An open dialog covers the page's own notice. While the page's last read failed, or the dialog's `own`,
 * its write waits, the retry stands in the dialog and the typed values stay.
 */
export function useKeptOfferGuard(onWrite: () => void, own?: RetryStale) {
  const page = use(RetryOfferContext);
  return useStaleRecordGuard(page ?? own, onWrite, 'Deine Eingaben bleiben erhalten.');
}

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
    <RetryOfferContext value={stale.stale ? stale.onRetry : undefined}>
      <StaleRegion stale={stale.stale} onRetry={stale.onRetry} fill>
        {shown}
      </StaleRegion>
    </RetryOfferContext>
  );
}
