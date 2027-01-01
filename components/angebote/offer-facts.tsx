import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { section } from '@/components/shared/record-groups';
import { TextLink } from '@/components/ui/text-link';
import type { OfferPhone } from '@/lib/offers/contact-phone-read';
import { skontoTierText } from '@/lib/offers/skonto-tiers';
import type { OfferDetail } from '@/lib/offers/types';
import { formatGermanDate } from '@/lib/utils';

/** The facts of an offer that has been sent. */
export function offerFacts(offer: OfferDetail, phone: OfferPhone) {
  const { client, site, contact, recipient, owner, work, skontoTiers } = offer;
  return [
    section(
      'angebotskopf',
      'Angebotskopf',
      <>
        <p className="text-base font-semibold hyphens-auto">{client.name}</p>
        {site && (
          <>
            <p className="mt-1.5">{site.name}</p>
            <p className="text-muted-foreground">{site.address}</p>
          </>
        )}
        {contact && <p className="mt-1.5">{`Ansprechpartner: ${contact.name}`}</p>}
        {phone && phone !== 'failed' && <TextLink href={phone.href}>{phone.phone}</TextLink>}
      </>,
    ),
    ...(phone === 'failed'
      ? [
          {
            id: 'telefon',
            title: 'Telefon',
            state: { kind: 'failed', message: 'Die Telefonnummer konnte nicht geladen werden' } as const,
          },
        ]
      : []),
    section(
      'empfaenger',
      'Rechnungsempfänger',
      <>
        <p className="font-semibold hyphens-auto">{recipient.name}</p>
        {recipient.address && <p className="text-muted-foreground">{recipient.address}</p>}
      </>,
    ),
    {
      id: 'daten',
      state: {
        kind: 'ready',
        content: (
          <MetadataFacts
            fields={[
              { label: 'Gültig bis', value: formatGermanDate(offer.validUntil) },
              { label: 'Verantwortlich', value: owner?.name ?? '' },
            ]}
          />
        ),
      } as const,
    },
    ...(work ? [section('geschrieben-fuer', 'Geschrieben für', <p>{work.label}</p>)] : []),
    section(
      'skonto',
      'Skonto für Anzahlung',
      skontoTiers.length === 0
        ? '—'
        : skontoTiers.map((tier) => <p key={tier.prepaymentShareBasisPoints}>{skontoTierText(tier)}</p>),
    ),
  ];
}

function OfferText({ label, text }: { label: string; text: string }) {
  if (!text) return null;
  return (
    <div className="space-y-1">
      <dt className="text-action text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-line wrap-anywhere">{text}</dd>
    </div>
  );
}

/** The words around the positions, null while the offer has neither. */
export function offerTexts({ openingText, closingText }: Pick<OfferDetail, 'openingText' | 'closingText'>) {
  if (!openingText && !closingText) return null;
  return section(
    'texte',
    'Texte',
    <dl className="space-y-3 text-sm">
      <OfferText label="Einleitung" text={openingText} />
      <OfferText label="Schluss" text={closingText} />
    </dl>,
  );
}
