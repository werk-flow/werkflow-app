'use client';

import Link from 'next/link';

import { StatusPill } from '@/components/ui/badge';
import { ListRow } from '@/components/ui/list-row';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import {
  isOfferExpired,
  OFFER_STATUS_LABELS,
  type OfferListEntry,
  type OfferStatus,
} from '@/lib/offers/types';
import { ClientRecipientLine } from '@/components/shared/client-recipient-line';
import { formatGermanDate } from '@/lib/utils';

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

/** The customer page's newest offers as cards, each a real link. */
export function OffersCards({ entries }: { entries: readonly OfferListEntry[] }) {
  return (
    <div className="space-y-2">
      {entries.map((entry) => (
        <ListRow key={entry.id} rowId={entry.id} asChild interactive>
          <Link
            href={`/angebote/${entry.id}`}
            aria-label={`Angebot öffnen: ${entry.offerNumber} ${entry.title}`}
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-sm font-medium">{entry.title}</p>
                <OfferStatusBadge status={entry.status} validUntil={entry.validUntil} />
              </div>
              <div className="text-xs text-muted-foreground">
                <ClientRecipientLine clientName={entry.clientName} recipientName={entry.recipientName} />
              </div>
              <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground tabular-nums">
                <span>{entry.offerNumber}</span>
                <span>gültig bis {formatGermanDate(entry.validUntil)}</span>
              </p>
            </div>
          </Link>
        </ListRow>
      ))}
    </div>
  );
}
