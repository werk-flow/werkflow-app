import { describe, expect, test } from 'bun:test';

import { AMOUNT_KIND } from '@/lib/ui/amount-input';
import { IBAN_KIND, PHONE_KIND, POSTAL_CODE_KIND } from '@/lib/ui/forgiving-input';

describe('forgiving input normalizes what people type when they leave the field', () => {
  test('a phone number keeps its digits and a leading plus, with single spaces between groups', () => {
    expect(PHONE_KIND.normalize(' 0171/123-45.67 ')).toEqual({ value: '0171 123 45 67' });
    expect(PHONE_KIND.normalize('+49 (0)171 1234567')).toEqual({ value: '+49 171 1234567' });
    expect(PHONE_KIND.normalize(' +49 171 1234567 ')).toEqual({ value: '+49 171 1234567' });
    expect(PHONE_KIND.normalize('(+49) 171 1234567')).toEqual({ value: '+49 171 1234567' });
    expect(PHONE_KIND.normalize('')).toEqual({ value: '' });
    expect(PHONE_KIND.normalize('12').invalid).toBe(
      'Die Telefonnummer ist zu kurz. Prüf sie bitte noch mal.',
    );
  });

  test('an IBAN reads in groups of four, upper case, and a wrong check digit is named', () => {
    expect(IBAN_KIND.normalize('de89 3704-0044 0532 0130 00')).toEqual({
      value: 'DE89 3704 0044 0532 0130 00',
    });
    expect(IBAN_KIND.normalize('DE88370400440532013000').invalid).toBe(
      'Diese IBAN stimmt nicht. Prüf sie bitte noch mal.',
    );
    // A German IBAN has 22 characters even when the checksum of a shorter one happens to hold.
    expect(IBAN_KIND.normalize('DE8937040044053201300').invalid).toBeDefined();
    expect(IBAN_KIND.normalize('AT61 1904 3002 3457 3201')).toEqual({ value: 'AT61 1904 3002 3457 3201' });
  });

  test('a postal code has five digits; spaces and „D-“ fall away', () => {
    expect(POSTAL_CODE_KIND.normalize('D-10 115')).toEqual({ value: '10115' });
    expect(POSTAL_CODE_KIND.normalize('1011').invalid).toBe('Eine Postleitzahl hat fünf Ziffern.');
  });

  test('an amount takes a comma or a dot, thousands spaces and a euro sign, and reads with a comma', () => {
    expect(AMOUNT_KIND.normalize('1 234,5 €')).toEqual({ value: '1234,50' });
    expect(AMOUNT_KIND.normalize('1234.5')).toEqual({ value: '1234,50' });
    expect(AMOUNT_KIND.normalize('1.234,56')).toEqual({ value: '1234,56' });
    expect(AMOUNT_KIND.normalize('')).toEqual({ value: '' });
    expect(AMOUNT_KIND.normalize('zwölf').invalid).toBe('Gib den Betrag als Zahl ein, etwa 1234,50.');
  });
});
