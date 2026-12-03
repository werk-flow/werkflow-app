import type { OfferDetail } from './types';

type Recipient = { id: string; name: string };
type OfferParties = Pick<OfferDetail, 'client' | 'recipient' | 'site'>;

/**
 * The recipient in „Angebotskopf bearbeiten“: untouched, it is the one the
 * offer records; once the office picks one (or „Der Kunde selbst“, null), it
 * is that choice.
 */
export type HeaderRecipientChoice = { chosen: false } | { chosen: true; recipient: Recipient | null };

/**
 * The recipient the form shows; null reads „Der Kunde selbst“. An untouched
 * default follows the customer, except that a default recorded before the
 * customer became the default may name the Einsatzort's Rechnungsempfänger,
 * which stays while the Einsatzort does (as update_offer keeps it).
 */
export function shownHeaderRecipient(
  offer: OfferParties,
  siteId: string,
  choice: HeaderRecipientChoice,
): Recipient | null {
  if (choice.chosen) return choice.recipient;
  const recorded = { id: offer.recipient.id, name: offer.recipient.name };
  if (!offer.recipient.isDefault) return recorded;
  return recorded.id !== offer.client.id && siteId === (offer.site?.id ?? '') ? recorded : null;
}

/**
 * The recipient the header save sends: none for an untouched default, which
 * update_offer keeps or derives; the recorded one when it was chosen; else
 * the choice. „Der Kunde selbst“ over a default that names another customer
 * names the customer, since a save without a recipient would keep that one.
 */
export function headerRecipientToSave(offer: OfferParties, choice: HeaderRecipientChoice): string | null {
  if (!choice.chosen) return offer.recipient.isDefault ? null : offer.recipient.id;
  if (choice.recipient) return choice.recipient.id;
  return offer.recipient.isDefault && offer.recipient.id !== offer.client.id ? offer.client.id : null;
}
