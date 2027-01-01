import { contactActions } from '@/components/shared/contact-actions';
import { KeptRecordRegion } from '@/components/shared/kept-record';
import { section } from '@/components/shared/record-groups';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import type { OfferPhone } from '@/lib/offers/contact-phone-read';
import type { OfferDecisions, OfferDetail, OfferRevision } from '@/lib/offers/types';
import type { OfferExtra, OfferWork } from '@/lib/orders/types';
import { hasOfferDecision, OfferDecision } from './offer-decision';
import type { OfferReasonStep } from './offer-decision-reason';
import { offerFacts, offerTexts } from './offer-facts';
import { offerNextStep, type SentRead } from './offer-next-step';
import { OfferRevisions } from './offer-revisions';
import { OfferToolsMenu } from './offer-step-controls';
import { OFFERS_CRUMB } from './offers-crumb';
import { OfferStatusBadge } from './offers-list';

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
  const texts = offerTexts(offer);
  const reasons = reasonSteps(offer, !!newest, convertible);
  return (
    <RecordPageFrame
      variant="standard"
      back={OFFERS_CRUMB}
      number={newest ? `${offer.offerNumber}, Revision ${newest.revision}` : offer.offerNumber}
      region={KeptRecordRegion}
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
        ...offerNextStep({ offer, newest, work, convertible, sent, extra }),
        ...(hasOfferDecision(decisions) && {
          main: [
            section(
              'entscheidung',
              'Entscheidung des Kunden',
              <OfferDecision decisions={decisions} work={work === 'failed' ? null : work} />,
            ),
          ],
        }),
        ...(texts && { side: { afterMain: [texts] } }),
        facts: offerFacts(offer, phone),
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
