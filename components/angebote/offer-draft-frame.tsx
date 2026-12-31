import type { ReactNode } from 'react';

import { OfferStatusBadge } from '@/components/angebote/offers-list';
import { RecordHeading, StandardRecordHeader } from '@/components/shared/page-header';
import { AREA_COLUMN, PageBody, PageShell } from '@/components/shared/page-shell';
import type { OfferDetail } from '@/lib/offers/types';
import { OFFERS_CRUMB } from './offers-crumb';

/** The page of an offer in „Entwurf“: one form column under the path and the title. */
export function OfferDraftFrame({
  offer,
  sentRevision,
  children,
}: {
  offer: Pick<OfferDetail, 'title' | 'status' | 'offerNumber' | 'validUntil' | 'client'>;
  sentRevision: number;
  children: ReactNode;
}) {
  return (
    <PageShell pattern="form">
      <PageBody className="p-0 sm:p-0">
        <div className="record-body px-4 sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
          <StandardRecordHeader breadcrumbs={[OFFERS_CRUMB, { label: offer.offerNumber }]} actions={null} />
          <div style={AREA_COLUMN} className="grid min-w-0 grid-cols-1 gap-7.5 pt-3 md:pt-0">
            <div>
              <RecordHeading standard>
                <span className="block text-lg wrap-anywhere sm:text-2xl">{offer.title}</span>
              </RecordHeading>
              <div className="record-meta mt-2 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-action wrap-anywhere text-muted-foreground">
                <OfferStatusBadge status={offer.status} validUntil={offer.validUntil} />
                <span>Revision {sentRevision + 1}</span>
                <span>für {offer.client.name}</span>
              </div>
            </div>
            {children}
          </div>
        </div>
      </PageBody>
    </PageShell>
  );
}
