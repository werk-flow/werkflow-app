import { CheckCircle2 } from 'lucide-react';
import { Suspense, use } from 'react';

import { contactActions } from '@/components/shared/contact-actions';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { RecordNextStep, section } from '@/components/shared/record-groups';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { TextLink } from '@/components/ui/text-link';
import type { OfferPhone } from '@/lib/offers/contact-phone-read';
import { skontoTierText } from '@/lib/offers/skonto-tiers';
import type { OfferDecisions, OfferDetail, OfferRevision } from '@/lib/offers/types';
import type { OfferExtra, OfferWork } from '@/lib/orders/types';
import { formatGermanDate } from '@/lib/utils';
import type { AcceptanceRevision } from './offer-acceptance-dialog';
import { hasOfferDecision, OfferDecision } from './offer-decision';
import type { OfferReasonStep } from './offer-decision-reason';
import { OfferExtraFailure, OfferExtraNote } from './offer-extra-note';
import { OfferRevisions } from './offer-revisions';
import { OfferAcceptanceStep, OfferConversionStep, OfferToolsMenu } from './offer-step-controls';
import { OFFERS_CRUMB } from './offers-crumb';
import { OfferStatusBadge } from './offers-list';

type SentRead = Promise<AcceptanceRevision | null | 'failed'>;

type OfferRecordProps = {
  offer: OfferDetail;
  revisions: readonly OfferRevision[];
  decisions: OfferDecisions;
  /** The work an accepted offer became, null while it has not. */
  work: OfferWork | null | 'failed';
  /** The Nachtrag a Nachtragsangebot prices, null for any other offer. */
  extra: OfferExtra | null | 'failed';
  phone: OfferPhone;
  sent: SentRead;
};

/** The step waits for the revision's frozen content; its words are known before. */
function AcceptanceStep({ sent, detail }: { sent: SentRead; detail: string }) {
  const awaited = use(sent);
  if (awaited === 'failed') return <SentRevisionFailure />;
  return awaited && <OfferAcceptanceStep sent={awaited} detail={detail} />;
}

export function SentRevisionFailure() {
  return (
    <RegionLoadError title="Annahme erfassen ist gerade nicht möglich">
      Die gesendete Revision konnte nicht geladen werden.
    </RegionLoadError>
  );
}

function nextStep({
  offer,
  newest,
  work,
  convertible,
  sent,
}: Pick<OfferRecordProps, 'offer' | 'work' | 'sent'> & {
  newest: OfferRevision | undefined;
  convertible: boolean;
}) {
  if (offer.status === 'gesendet' && newest) {
    const detail = `Revision ${newest.revision} · gültig bis ${formatGermanDate(newest.validUntil)}`;
    return (
      <Suspense
        fallback={
          <RecordNextStep
            step={{
              kind: 'loading',
              title: 'Entscheidung des Kunden',
              detail,
              action: { label: 'Annahme erfassen', icon: CheckCircle2 },
            }}
          />
        }
      >
        <AcceptanceStep sent={sent} detail={detail} />
      </Suspense>
    );
  }
  if (offer.status === 'angenommen' && work === 'failed') {
    return (
      <RegionLoadError title="In Arbeit übernehmen ist gerade nicht möglich">
        Ob aus dem Angebot schon Arbeit entstanden ist, konnte nicht geladen werden.
      </RegionLoadError>
    );
  }
  return convertible ? <OfferConversionStep /> : null;
}

/** The note says what the step changes, so it stands above it. */
function next(props: Parameters<typeof nextStep>[0] & Pick<OfferRecordProps, 'extra'>) {
  const { extra } = props;
  const step = nextStep(props);
  if (!step && !extra) return {};
  return {
    next: {
      region: (
        <div className="space-y-4">
          {extra === 'failed' ? <OfferExtraFailure /> : extra && <OfferExtraNote extra={extra} />}
          {step}
        </div>
      ),
    },
  };
}

function facts(offer: OfferDetail, phone: OfferPhone) {
  const { client, site, contact, recipient, owner, work, skontoTiers } = offer;
  return [
    section(
      'angebotskopf',
      'Angebotskopf',
      <>
        <p className="text-base font-semibold">{client.name}</p>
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
        <p className="font-semibold">{recipient.name}</p>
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

/** The rare steps on what was sent; nothing takes an Annahme back once it has become work or changed an order. */
function reasonSteps(offer: OfferDetail, sent: boolean, convertible: boolean): OfferReasonStep[] {
  if (offer.status === 'gesendet' && sent) return ['abgelehnt', 'zurueckgezogen'];
  return convertible ? ['annahme'] : [];
}

/** An offer that has been sent: what the customer decided, what follows and the copies they received. */
export function OfferRecord({ offer, revisions, decisions, work, extra, phone, sent }: OfferRecordProps) {
  const [newest] = revisions;
  const address = offer.site?.address ?? null;
  // Once work exists from the Annahme it stands; until then it can become work or be withdrawn.
  // A Nachtragsangebot's Annahme changed its order already.
  const convertible = offer.status === 'angenommen' && work === null && extra === null;
  const reasons = reasonSteps(offer, !!newest, convertible);
  return (
    <RecordPageFrame
      variant="standard"
      back={OFFERS_CRUMB}
      number={newest ? `${offer.offerNumber}, Revision ${newest.revision}` : offer.offerNumber}
      tools={<OfferToolsMenu revisable={offer.status === 'gesendet' && !!newest} reasons={reasons} />}
      state={{
        kind: 'ready',
        title: offer.title,
        badges: <OfferStatusBadge status={offer.status} validUntil={offer.validUntil} />,
        customer: `für ${offer.client.name}`,
        ...(address && { address }),
        quick: contactActions({
          person: offer.contact?.name ?? offer.client.name,
          callHref: phone && phone !== 'failed' ? phone.href : null,
          address,
        }),
        ...next({ offer, newest, work, convertible, sent, extra }),
        ...(hasOfferDecision(decisions) && {
          main: [
            section(
              'entscheidung',
              'Entscheidung des Kunden',
              <OfferDecision decisions={decisions} work={work === 'failed' ? null : work} />,
            ),
          ],
        }),
        ...((offer.openingText || offer.closingText) && {
          side: {
            afterMain: [
              section(
                'texte',
                'Texte',
                <dl className="space-y-3 text-sm">
                  <OfferText label="Einleitung" text={offer.openingText} />
                  <OfferText label="Schluss" text={offer.closingText} />
                </dl>,
              ),
            ],
          },
        }),
        facts: facts(offer, phone),
        history: [
          section(
            'revisionen',
            'Gesendete Revisionen',
            <OfferRevisions offerId={offer.id} revisions={revisions} />,
          ),
        ],
      }}
    />
  );
}
