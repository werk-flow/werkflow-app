'use client';

import { useEffect, useRef, type ReactNode } from 'react';

import { ListPreview } from '@/components/shared/list-rows';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { useClientRead } from '@/hooks/use-client-read';
import { useMediaQuery } from '@/hooks/use-media-query';
import { readInBackground } from '@/lib/data/background-read-client';
import type { OfferListEntry } from '@/lib/offers/types';
import { formatGermanDate } from '@/lib/utils';
import { OfferStatusBadge } from './offers-list';
import { offerPath } from './offers-rows';

function PreviewFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-2.5" style={{ paddingBlock: 'calc(var(--spacing) * 2.25)' }}>
      <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 wrap-anywhere">{children}</dd>
    </div>
  );
}

const waiting = <Skeleton className="h-5 w-32" />;

/** The row's own facts at once; site and responsible person follow with one read for this offer. */
export function OfferListPreview({ entry, onClose }: { entry: OfferListEntry; onClose: () => void }) {
  // False until the page has hydrated, so a narrow screen never starts the read.
  const wide = useMediaQuery('(width >= 96rem)');
  const { data, failure, reload } = useClientRead({
    read: (signal) => readInBackground('offer-preview', { offerId: entry.id }, signal),
    deps: [entry.id],
    enabled: wide,
    failureMessage: 'Einsatzort und verantwortliche Person konnten nicht geladen werden',
  });
  // A page that was read again may show a changed offer: the preview follows it and keeps its facts meanwhile.
  const read = useRef(entry);
  useEffect(() => {
    if (read.current !== entry && read.current.id === entry.id) reload();
    read.current = entry;
  }, [entry, reload]);
  const preview = data?.preview;
  return (
    <ListPreview
      title={entry.title}
      number={entry.offerNumber}
      href={offerPath(entry)}
      onClose={onClose}
      meta={
        <>
          <OfferStatusBadge status={entry.status} validUntil={entry.validUntil} />
          <span className="tabular-nums">gültig bis {formatGermanDate(entry.validUntil)}</span>
        </>
      }
    >
      <dl className="divide-y text-action">
        <PreviewFact label="Kunde">{entry.clientName}</PreviewFact>
        {entry.recipientName && <PreviewFact label="Rechnung an">{entry.recipientName}</PreviewFact>}
        {(preview || !failure) && (
          <>
            <PreviewFact label="Einsatzort">
              {preview ? (
                <>
                  {preview.site?.name ?? '—'}
                  {preview.site?.address && (
                    <span className="block text-muted-foreground">{preview.site.address}</span>
                  )}
                </>
              ) : (
                waiting
              )}
            </PreviewFact>
            <PreviewFact label="Verantwortlich">{preview ? (preview.ownerName ?? '—') : waiting}</PreviewFact>
          </>
        )}
      </dl>
      {failure && <SectionError failure={failure} />}
    </ListPreview>
  );
}
