'use client';

import { StatusPill } from '@/components/ui/badge';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { isOfferExpired, OFFER_STATUS_LABELS, type OfferStatus } from '@/lib/offers/types';

export function OfferStatusBadge({ status, validUntil }: { status: OfferStatus; validUntil: string }) {
  if (isOfferExpired({ status, validUntil }, getBusinessTodayIso())) {
    return (
      <StatusPill domain="offer" state="expired">
        Abgelaufen
      </StatusPill>
    );
  }
  return (
    <StatusPill domain="offer" state={status}>
      {OFFER_STATUS_LABELS[status]}
    </StatusPill>
  );
}
