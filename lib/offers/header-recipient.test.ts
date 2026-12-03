import { describe, expect, test } from 'bun:test';

import { headerFormRecipient, headerRecipientToSave } from './header-recipient';

const customer = { id: 'client-weg', name: 'WEG Lindenstraße 5' };
const hausverwaltung = { id: 'client-lindenhof', name: 'Hausverwaltung Lindenhof GmbH' };

const offerWith = (recipient: { id: string; name: string }, isDefault: boolean) => ({
  client: customer,
  recipient: { ...recipient, address: null, isDefault },
});

describe('the header form keeps the recipient an offer records', () => {
  test('an offer that follows the default, its customer, opens on „Der Kunde selbst“ and saves none', () => {
    const offer = offerWith(customer, true);
    expect(headerFormRecipient(offer)).toBeNull();
    expect(headerRecipientToSave(offer, null)).toBeNull();
  });

  test('an older default naming the Einsatzort’s Hausverwaltung opens named, so a save keeps it', () => {
    const offer = offerWith(hausverwaltung, true);
    expect(headerFormRecipient(offer)).toEqual(hausverwaltung);
    expect(headerRecipientToSave(offer, headerFormRecipient(offer))).toBe(hausverwaltung.id);
  });

  test('„Der Kunde selbst“ over an older default names the customer, which the save would keep otherwise', () => {
    expect(headerRecipientToSave(offerWith(hausverwaltung, true), null)).toBe(customer.id);
  });

  test('„Der Kunde selbst“ over a chosen recipient follows the default again', () => {
    const offer = offerWith(hausverwaltung, false);
    expect(headerFormRecipient(offer)).toEqual(hausverwaltung);
    expect(headerRecipientToSave(offer, null)).toBeNull();
  });

  test('a chosen recipient, the one-click Rechnungsempfänger of the Einsatzort included, is sent', () => {
    expect(headerRecipientToSave(offerWith(customer, true), hausverwaltung)).toBe(hausverwaltung.id);
  });
});
