import { describe, expect, test } from 'bun:test';

import { headerRecipientToSave, shownHeaderRecipient, type HeaderRecipientChoice } from './header-recipient';

const customer = { id: 'client-weg', name: 'WEG Lindenstraße 5' };
const hausverwaltung = { id: 'client-lindenhof', name: 'Hausverwaltung Lindenhof GmbH' };
const haus = { id: 'site-haus', name: 'Haus Lindenstraße', address: 'Lindenstraße 5, 10115 Berlin' };
const garage = 'site-garage';

const offerWith = (recipient: { id: string; name: string }, isDefault: boolean) => ({
  client: customer,
  site: haus,
  recipient: { ...recipient, address: null, isDefault },
});
const untouched: HeaderRecipientChoice = { chosen: false };
const chosen = (recipient: { id: string; name: string } | null): HeaderRecipientChoice => ({
  chosen: true,
  recipient,
});

describe('the header form keeps the recipient an offer records', () => {
  test('an offer that follows the default, its customer, shows „Der Kunde selbst“ and saves none', () => {
    const offer = offerWith(customer, true);
    expect(shownHeaderRecipient(offer, haus.id, untouched)).toBeNull();
    expect(headerRecipientToSave(offer, untouched)).toBeNull();
  });

  test('an older default naming the Einsatzort’s Hausverwaltung shows it and saves none, which keeps it', () => {
    const offer = offerWith(hausverwaltung, true);
    expect(shownHeaderRecipient(offer, haus.id, untouched)).toEqual(hausverwaltung);
    expect(headerRecipientToSave(offer, untouched)).toBeNull();
  });

  test('another Einsatzort shows the customer for an untouched older default, as the save derives it', () => {
    expect(shownHeaderRecipient(offerWith(hausverwaltung, true), garage, untouched)).toBeNull();
  });

  test('„Der Kunde selbst“ over an older default names the customer, which the save would keep otherwise', () => {
    expect(headerRecipientToSave(offerWith(hausverwaltung, true), chosen(null))).toBe(customer.id);
  });

  test('a chosen recipient stays through a save and through another Einsatzort', () => {
    const offer = offerWith(hausverwaltung, false);
    expect(shownHeaderRecipient(offer, garage, untouched)).toEqual(hausverwaltung);
    expect(headerRecipientToSave(offer, untouched)).toBe(hausverwaltung.id);
    expect(headerRecipientToSave(offer, chosen(null))).toBeNull();
  });

  test('the one-click Rechnungsempfänger of the Einsatzort is sent as a choice', () => {
    const offer = offerWith(customer, true);
    expect(shownHeaderRecipient(offer, haus.id, chosen(hausverwaltung))).toEqual(hausverwaltung);
    expect(headerRecipientToSave(offer, chosen(hausverwaltung))).toBe(hausverwaltung.id);
  });
});
