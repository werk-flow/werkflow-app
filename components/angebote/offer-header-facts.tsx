'use client';

import { FormPair } from '@/components/shared/form-pair';
import { type MetadataField, MetadataSection } from '@/components/shared/metadata-section';
import { SectionTitle } from '@/components/shared/section-title';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { skontoTierText } from '@/lib/offers/skonto-tiers';
import type { OfferDetail } from '@/lib/offers/types';
import { formatGermanDate } from '@/lib/utils';

function withAddress(name: string, address: string | null) {
  return (
    <>
      <span className="block">{name}</span>
      {address && <span className="block text-muted-foreground">{address}</span>}
    </>
  );
}

function draftFact({ label, value }: MetadataField) {
  return (
    <div key={label} role="group" aria-label={label} className="flex min-w-0 flex-col gap-1.5 wrap-anywhere">
      <span className="text-action leading-normal font-medium">{label}</span>
      <div className="text-sm whitespace-pre-wrap">{value}</div>
    </div>
  );
}

/** The header of one offer; another session's change to it or a record it names reads the page again. */
export function OfferHeaderFacts({ offer }: { offer: OfferDetail }) {
  // The header shows the current names and addresses of customer, Objekt, contact and responsible person.
  useRealtimeRouterRefresh({
    tables: ['offers', 'clients', 'client_sites', 'client_contacts', 'profile_signals'],
  });
  const customer = { label: 'Kunde', value: offer.client.name };
  const site = {
    label: 'Einsatzort',
    value: offer.site ? withAddress(offer.site.name, offer.site.address) : '—',
  };
  const contact = { label: 'Ansprechpartner', value: offer.contact?.name ?? '—' };
  const recipient = {
    label: 'Rechnungsempfänger',
    value: withAddress(offer.recipient.name, offer.recipient.address),
  };
  const date = { label: 'Gültig bis', value: formatGermanDate(offer.validUntil) };
  const owner = { label: 'Verantwortlich', value: offer.owner?.name ?? '—' };
  const details = [
    ...(offer.work ? [{ label: 'Geschrieben für', value: offer.work.label }] : []),
    {
      label: 'Skonto für Anzahlung',
      value:
        offer.skontoTiers.length === 0
          ? '—'
          : offer.skontoTiers.map((tier) => (
              <span key={tier.prepaymentShareBasisPoints} className="block">
                {skontoTierText(tier)}
              </span>
            )),
    },
    { label: 'Einleitung', value: offer.openingText || '—' },
    { label: 'Schluss', value: offer.closingText || '—' },
  ];

  if (offer.status !== 'entwurf') {
    return (
      <MetadataSection
        title="Angebotskopf"
        isEditable={false}
        fields={[customer, site, contact, recipient, date, owner, ...details]}
      />
    );
  }
  return (
    <section aria-labelledby="offer-header-title">
      <SectionTitle as="h2" id="offer-header-title" className="mb-3.5 text-foreground">
        Angebotskopf
      </SectionTitle>
      <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">
        <FormPair>
          {draftFact(customer)}
          {draftFact(site)}
        </FormPair>
        <FormPair>
          {draftFact(contact)}
          {draftFact(recipient)}
        </FormPair>
        <FormPair>
          {draftFact(date)}
          {draftFact(owner)}
        </FormPair>
        {details.map(draftFact)}
      </div>
    </section>
  );
}
