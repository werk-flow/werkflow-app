'use client';

import { createContext, type ReactNode, use } from 'react';

import { type RetryStale, useStaleRecordGuard } from '@/components/dokumente/stale-record-guard';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';

const KeptOfferContext = createContext<ReturnType<typeof useGroupRead>['stale'] | undefined>(undefined);

/** Whether the page still shows an earlier read of its offer, and the retry. */
export function useKeptOffer() {
  return use(KeptOfferContext);
}

/**
 * An open dialog covers the page's own notice. While the page's last read failed, or the dialog's `own`,
 * its write waits, the retry stands in the dialog and the typed values stay.
 */
export function useKeptOfferGuard(onWrite: () => void, own?: RetryStale) {
  const page = useKeptOffer();
  const retry = page?.stale ? page.onRetry : own;
  return useStaleRecordGuard(retry, onWrite, 'Deine Eingaben bleiben erhalten.');
}

/**
 * One offer's page through a refresh that fails: it keeps the offer, the typed changes and the open dialog.
 * The draft's form and the record below say that the data may be out of date and offer the retry. Only a
 * first read without an offer shows its failure.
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
  return <KeptOfferContext value={stale}>{shown}</KeptOfferContext>;
}

/** The record of an offer that was sent, inert below the notice while its last read failed. */
export function KeptOfferRecord({ children }: { children: ReactNode }) {
  const kept = useKeptOffer();
  if (!kept) return children;
  return (
    <StaleRegion {...kept} fill>
      {children}
    </StaleRegion>
  );
}
