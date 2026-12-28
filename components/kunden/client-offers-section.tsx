import { CustomerList, CustomerOfferRows } from './customer-section-parts';
import Link from 'next/link';

import { OfferStatusBadge } from '@/components/angebote/offers-list';
import { RecordRow } from '@/components/shared/record-rows';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { TextLink } from '@/components/ui/text-link';
import type { OfferPage } from '@/lib/offers/list-page';
import { formatGermanDate } from '@/lib/utils';

/**
 * The customer's newest offers. When it has more, the link opens the offer
 * list filtered to this customer, so none is hidden.
 */
export function ClientOffersSection({ clientId, offers }: { clientId: string; offers: OfferPage | null }) {
  if (!offers || offers.entries.length === 0)
    return (
      <Section
        title="Angebote"
        state={
          offers
            ? {
                kind: 'empty',
                empty: {
                  title: 'Noch keine Angebote',
                  reason: 'Für diesen Kunden gibt es noch kein Angebot. Beim Anlegen wählst du ihn aus.',
                  action: (
                    <Button variant="outline" asChild>
                      <Link href="/angebote">Zu den Angeboten</Link>
                    </Button>
                  ),
                },
              }
            : { kind: 'failed', message: 'Die Angebote dieses Kunden konnten nicht geladen werden' }
        }
      />
    );
  return (
    <Section
      title="Angebote"
      count={offers.total}
      state={{ kind: 'ready', content: renderOffers(clientId, offers) }}
    />
  );
}

function renderOffers(clientId: string, offers: OfferPage) {
  return (
    <CustomerList>
      <CustomerOfferRows>
        {offers.entries.map((entry) => (
          <RecordRow
            key={entry.id}
            kind="file"
            icon="offer"
            title={entry.title}
            meta={[
              entry.offerNumber,
              `gültig bis ${formatGermanDate(entry.validUntil)}`,
              entry.recipientName && `Rechnung an ${entry.recipientName}`,
            ]
              .filter(Boolean)
              .join(' · ')}
            status={<OfferStatusBadge status={entry.status} validUntil={entry.validUntil} />}
            link={{
              href: `/angebote/${entry.id}`,
              prefetch: false,
              'aria-label': `Angebot öffnen: ${entry.offerNumber} ${entry.title}`,
            }}
          />
        ))}
      </CustomerOfferRows>
      {offers.total > offers.entries.length && (
        <TextLink href={`/angebote?kunde=${clientId}`}>Alle {offers.total} Angebote anzeigen</TextLink>
      )}
    </CustomerList>
  );
}
