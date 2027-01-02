import { FileCheck2 } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { OfferRevisionDelivery } from '@/components/angebote/offer-revision-delivery';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import { OFFER_CHANNEL_LABELS, type OfferRevision } from '@/lib/offers/types';
import { formatGermanDate } from '@/lib/utils';

/**
 * The sent revisions of an offer, newest first, each with the day, the
 * channel the office named and its filed PDF in the library. An older
 * revision stays readable, marked as replaced by the next.
 * „Versenden“ emails the newest through E2c's delivery; a replaced one lists its sends.
 */
export function OfferRevisions({
  offerId,
  revisions,
  steps,
}: {
  offerId: string;
  revisions: readonly OfferRevision[];
  /** What a draft of the next revision still offers on the newest sent one. */
  steps?: ReactNode;
}) {
  const list = (
    <ul className="divide-y">
      {revisions.map((revision, index) => {
        const replacedBy = index > 0 ? revisions[index - 1]?.revision : undefined;
        return (
          <li
            key={revision.revision}
            className="flex flex-col gap-3 py-3 text-sm first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 gap-3">
              <FileCheck2 className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 space-y-1 wrap-anywhere">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  Revision {revision.revision}
                  {replacedBy !== undefined && (
                    <StatusPill domain="offerRevision" state="replaced">
                      Ersetzt durch Revision {replacedBy}
                    </StatusPill>
                  )}
                </p>
                <p className="text-muted-foreground">
                  Als gesendet festgehalten am {formatGermanDate(revision.sentOn)}
                  {` · ${OFFER_CHANNEL_LABELS[revision.channel]}`}
                  {revision.sentBy ? ` · von ${revision.sentBy}` : ''}
                </p>
                <p className="text-muted-foreground">
                  An {revision.recipientName} · gültig bis {formatGermanDate(revision.validUntil)} ·{' '}
                  <span className="tabular-nums">{formatScreenEuroCents(revision.grossCents)}</span> brutto
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2 self-start sm:self-auto">
              <OfferRevisionDelivery
                offerId={offerId}
                revision={revision.revision}
                recipientName={revision.recipientName}
                replacedBy={replacedBy}
              />
              <Button asChild variant="outline" size="sm">
                <Link href={`/dokumente?document=${revision.documentId}`}>PDF öffnen</Link>
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
  if (!steps) return list;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">{steps}</div>
      {list}
    </div>
  );
}
