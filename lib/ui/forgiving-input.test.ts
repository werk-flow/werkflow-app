import { describe, expect, test } from 'bun:test';

import { normalizeInput } from '@/lib/ui/forgiving-input';

describe('forgiving input normalizes what people type when they leave the field', () => {
  test('a phone number keeps its digits and a leading plus, with single spaces between groups', () => {
    expect(normalizeInput('phone', ' 0171/123-45.67 ')).toEqual({ value: '0171 123 45 67' });
    expect(normalizeInput('phone', '+49 (0)171 1234567')).toEqual({ value: '+49 171 1234567' });
    expect(normalizeInput('phone', ' +49 171 1234567 ')).toEqual({ value: '+49 171 1234567' });
    expect(normalizeInput('phone', '(+49) 171 1234567')).toEqual({ value: '+49 171 1234567' });
    expect(normalizeInput('phone', '')).toEqual({ value: '' });
    expect(normalizeInput('phone', '12').invalid).toBe(
      'Die Telefonnummer ist zu kurz. Prüf sie bitte noch mal.',
    );
  });

  test('an IBAN reads in groups of four, upper case, and a wrong check digit is named', () => {
    expect(normalizeInput('iban', 'de89 3704-0044 0532 0130 00')).toEqual({
      value: 'DE89 3704 0044 0532 0130 00',
    });
    expect(normalizeInput('iban', 'DE88370400440532013000').invalid).toBe(
      'Diese IBAN stimmt nicht. Prüf sie bitte noch mal.',
    );
    // A German IBAN has 22 characters even when the checksum of a shorter one happens to hold.
    expect(normalizeInput('iban', 'DE8937040044053201300').invalid).toBeDefined();
    expect(normalizeInput('iban', 'AT61 1904 3002 3457 3201')).toEqual({ value: 'AT61 1904 3002 3457 3201' });
  });

  test('a postal code has five digits; spaces and „D-“ fall away', () => {
    expect(normalizeInput('postalCode', 'D-10 115')).toEqual({ value: '10115' });
    expect(normalizeInput('postalCode', '1011').invalid).toBe('Eine Postleitzahl hat fünf Ziffern.');
  });

  test('an amount takes a comma or a dot, thousands spaces and a euro sign, and reads with a comma', () => {
    expect(normalizeInput('amount', '1 234,5 €')).toEqual({ value: '1234,50' });
    expect(normalizeInput('amount', '1234.5')).toEqual({ value: '1234,50' });
    expect(normalizeInput('amount', '1.234,56')).toEqual({ value: '1234,56' });
    expect(normalizeInput('amount', '')).toEqual({ value: '' });
    expect(normalizeInput('amount', 'zwölf').invalid).toBe('Gib den Betrag als Zahl ein, etwa 1234,50.');
  });
});
