import type { OfferDetail } from './types';

type Recipient = { id: string; name: string };
type OfferParties = Pick<OfferDetail, 'client' | 'recipient'>;

/**
 * The recipient „Angebotskopf bearbeiten“ opens with: null while the offer
 * follows the default, its customer. A default recorded before the customer
 * became the default may name the Einsatzort's Rechnungsempfänger; the form
 * names it, as it names any chosen recipient.
 */
export function headerFormRecipient(offer: OfferParties): Recipient | null {
  return offer.recipient.isDefault && offer.recipient.id === offer.client.id
    ? null
    : { id: offer.recipient.id, name: offer.recipient.name };
}

/**
 * The recipient the header save sends. „Der Kunde selbst“ sends none, which
 * follows the default, unless the offer records another customer as its
 * default: update_offer keeps a recorded default when no recipient is sent,
 * so the save names the customer.
 */
export function headerRecipientToSave(offer: OfferParties, chosen: Recipient | null): string | null {
  if (chosen) return chosen.id;
  return offer.recipient.isDefault && offer.recipient.id !== offer.client.id ? offer.client.id : null;
}
