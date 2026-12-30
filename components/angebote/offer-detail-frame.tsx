import { MapPin } from 'lucide-react';
import type { ReactNode } from 'react';

import { OfferStatusBadge } from '@/components/angebote/offers-list';
import { RecordHeading, StandardRecordHeader } from '@/components/shared/page-header';
import { AREA_COLUMN, PageBody, PageShell } from '@/components/shared/page-shell';
import { skeletonProps } from '@/components/ui/skeleton';
import type { OfferDetail } from '@/lib/offers/types';
import { cn } from '@/lib/utils';

const BACK = { label: 'Angebote', href: '/angebote' };

type FrameProps =
  | {
      offer: Pick<OfferDetail, 'title' | 'status' | 'offerNumber' | 'validUntil' | 'client' | 'site'>;
      sentRevision: number;
      children: ReactNode;
    }
  | { offer?: never; sentRevision?: never; children?: ReactNode };

/** The path and the dialog owners keep their place when a draft becomes a record or vice versa. */
export function OfferDetailFrame({ offer, sentRevision, children }: FrameProps) {
  const draft = offer?.status === 'entwurf';
  const number =
    offer && !draft && sentRevision ? `${offer.offerNumber}, Revision ${sentRevision}` : offer?.offerNumber;
  const loading = !offer && !children;
  return (
    <PageShell pattern={draft ? 'form' : 'record-page'}>
      <PageBody className="p-0 sm:p-0">
        <div
          className={cn(
            'record-body [&_.record-number]:whitespace-normal px-4 sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8',
            !draft && 'mx-auto',
          )}
        >
          <StandardRecordHeader breadcrumbs={number ? [BACK, { label: number }] : [BACK]} actions={null} />
          <div
            style={draft ? AREA_COLUMN : undefined}
            className={cn('grid min-w-0 grid-cols-1 pt-3 md:pt-0', draft ? 'gap-7.5' : 'gap-5.5')}
          >
            <div
              role={loading ? 'status' : undefined}
              aria-label={loading ? 'Angebot wird geladen' : undefined}
            >
              <RecordHeading standard>
                {loading ? (
                  <span {...skeletonProps('block h-14 w-64 max-w-full md:h-8')} />
                ) : (
                  <span className={cn('block wrap-anywhere', draft && 'text-lg sm:text-2xl')}>
                    {offer?.title ?? 'Angebot'}
                  </span>
                )}
              </RecordHeading>
              {offer && (
                <div className="record-meta mt-2 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-action wrap-anywhere text-muted-foreground">
                  <OfferStatusBadge status={offer.status} validUntil={offer.validUntil} />
                  {draft && <span>Revision {sentRevision + 1}</span>}
                  <span>für {offer.client.name}</span>
                  {!draft && offer.site && (
                    <span className="flex min-h-5 min-w-0 items-center gap-2 max-md:w-full">
                      <span aria-hidden className="hidden md:block">
                        ·
                      </span>
                      <MapPin aria-hidden className="size-4 shrink-0 md:hidden" />
                      {offer.site.address}
                    </span>
                  )}
                </div>
              )}
            </div>
            {children}
          </div>
        </div>
      </PageBody>
    </PageShell>
  );
}
