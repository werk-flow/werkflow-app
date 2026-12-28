'use client';

import type { ReactNode } from 'react';

import { ListPreview } from '@/components/shared/list-rows';
import { StaleRegion } from '@/components/shared/stale-region';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { useLiveView } from '@/hooks/use-live-view';
import { useMediaQuery } from '@/hooks/use-media-query';
import { readInBackground } from '@/lib/data/background-read-client';
import type { OfferListEntry, OfferPreview } from '@/lib/offers/types';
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

/** The row's own facts at once; site and responsible person follow with one live read for this offer. */
function OfferPreviewFacts({ entry }: { entry: OfferListEntry }) {
  // False until the page has hydrated, so a narrow screen neither reads nor listens.
  const wide = useMediaQuery('(width >= 96rem)');
  const view = useLiveView<OfferPreview>({
    tables: [
      'offers',
      'client_sites',
      'profile_signals',
      // Who may read it, checked by the server with each read.
      'employee_records',
      'organization_members',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    ],
    read: async ({ signal }) => {
      const result = await readInBackground('offer-preview', { offerId: entry.id }, signal);
      return result.success ? { ok: true, data: result.preview } : { ok: false };
    },
    enabled: wide,
  });
  const preview = view.data;
  const failed = wide && !preview && !view.isLoading;
  return (
    <>
      <div className="divide-y text-action">
        <dl className="divide-y">
          <PreviewFact label="Kunde">{entry.clientName}</PreviewFact>
          {entry.recipientName && <PreviewFact label="Rechnung an">{entry.recipientName}</PreviewFact>}
        </dl>
        {!failed && (
          <div className={view.isStale ? 'pt-3' : undefined}>
            <StaleRegion stale={view.isStale} onRetry={view.replace}>
              <dl className="divide-y">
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
                <PreviewFact label="Verantwortlich">
                  {preview ? (preview.ownerName ?? '—') : waiting}
                </PreviewFact>
              </dl>
            </StaleRegion>
          </div>
        )}
      </div>
      {failed && (
        <SectionError
          title="Einsatzort und verantwortliche Person konnten nicht geladen werden"
          onRetry={view.replace}
        />
      )}
    </>
  );
}

export function OfferListPreview({ entry, onClose }: { entry: OfferListEntry; onClose: () => void }) {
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
      <OfferPreviewFacts key={entry.id} entry={entry} />
    </ListPreview>
  );
}
