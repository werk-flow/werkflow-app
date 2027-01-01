'use client';

import type { ReactNode } from 'react';

import { OfferStatusBadge } from '@/components/angebote/offers-list';
import { RecordFormFrame } from '@/components/shared/record-form-frame';
import type { OfferDetail } from '@/lib/offers/types';
import { useKeptRecord } from '@/components/shared/kept-record';
import { OFFERS_CRUMB } from './offers-crumb';

/** The page of an offer in „Entwurf“: one form column under the path and the title. */
export function OfferDraftFrame({
  offer,
  sentRevision,
  tools,
  children,
}: {
  offer: Pick<OfferDetail, 'title' | 'status' | 'offerNumber' | 'validUntil' | 'client'>;
  sentRevision: number;
  tools?: ReactNode;
  children: ReactNode;
}) {
  const stale = useKeptRecord();
  return (
    <RecordFormFrame
      back={OFFERS_CRUMB}
      number={offer.offerNumber}
      title={offer.title}
      badges={<OfferStatusBadge status={offer.status} validUntil={offer.validUntil} />}
      details={[`Revision ${sentRevision + 1}`, `für ${offer.client.name}`]}
      tools={tools}
      stale={stale}
    >
      {children}
    </RecordFormFrame>
  );
}
