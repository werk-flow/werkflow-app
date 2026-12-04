import { describe, expect, test } from 'bun:test';
import { findPersonalDataLike } from '../export-profile/personal-data';
import { characterShape, redactRows, type TokenRow } from './redact';

const redact = (...rows: (string | string[])[]): string[] =>
  redactRows(
    rows.map(
      (row): TokenRow => (typeof row === 'string' ? [row.split(' ')] : row.map((cell) => cell.split(' '))),
    ),
  ).map((tokens) =>
    tokens
      .map((token) => token.text)
      .filter((text) => text !== '')
      .join(' '),
  );

describe('structure probe redaction: shapes are blanked before any word', () => {
  test.each([
    ['E-Mail: max.mustermann@example.de', 'E-Mail: [EMAIL]'],
    ['www.sonnenberg-haustechnik.de und https://example.org/x', '[URL] und [URL]'],
    ['IBAN: DE89 3704 0044 0532 0130 00', 'IBAN: [IBAN]'],
    [
      'Tel. 0123 / 45 67 89, Fax (0123) 456-780, mobil +49 170 1234567',
      'Tel. [TELEFON], Fax [TELEFON], mobil [TELEFON]',
    ],
    [
      'Lindenweg 12, Berliner Straße 5a, Am Ring 12-14, Hauptstr. 7',
      '[ADRESSE], [ADRESSE], [ADRESSE], [ADRESSE]',
    ],
    ['12345 Musterstadt und 01234 Essen', '[PLZ] [ORT] und [PLZ] [ORT]'],
    // OCR drops a space: two values in one token keep both placeholders.
    ['Tel. info@example.test,+49 1234567', 'Tel. [EMAIL],[TELEFON]'],
    ['Lindenweg 12,0170 1234567', '[ADRESSE],[TELEFON]'],
    ['12345 Lindenweg 12,0170 1234567', '[ZAHL-5] [ADRESSE],[TELEFON]'],
    // A phone number glued to another value's tail cuts that value short.
    ['www.example.test,+49 1234567', '[URL],[TELEFON]'],
    // …but a value that holds the whole match stays one value.
    ['info+491234567@example.test', '[EMAIL]'],
  ])('%s', (row, expected) => {
    expect(redact(row)).toEqual([expected]);
  });

  // The probe withholds a document whose output the self-check calls a phone
  // number, so every number it calls one must already be [TELEFON] here.
  test('every number the self-check calls a phone number is [TELEFON], a foreign or 00 prefix included', () => {
    const numbers = [
      ...['+31', '+43', '+352', '0031', '0043', '00352'].flatMap((prefix) =>
        [' ', '-', '/', ' / ', ''].map((separator) => `${prefix}${separator}664${separator}1234567`),
      ),
      '+41 44 123 45 67',
      '0041-44-123 45 67',
      '+49 170 1234567',
      '(0123) 456-780',
      '0123 / 45 67 89',
      // The check's own edges: an ASCII word boundary, four digits after +dd, a superscript after.
      'ö0123456789',
      '+49 1 / 2-3',
      '+43 664 1234567²',
      // Two numbers that share a token, and one the wider form extends.
      '+49 1234567/+43 664 1234567',
      '0123 4567 – 89',
    ];
    const missed = numbers.filter(
      (number) =>
        !findPersonalDataLike(number).some((finding) => finding.kind === 'phone') ||
        !/^\[TELEFON\](?:[/,]\[TELEFON\])?$/.test(redact(number)[0] ?? ''),
    );
    expect(missed).toEqual([]);
  });

  test('five digits before a capitalized word are PLZ and Ort, even an allow-listed one; before a label a number', () => {
    expect(redact('12345 Bogen')).toEqual(['[PLZ] [ORT]']);
    expect(redact('Kundennummer 10023 Pos. 7')).toEqual(['Kundennummer [ZAHL-5] Pos. [ZAHL-1]']);
  });

  test('a shape stays inside its cell: two number columns are not one phone number, nor PLZ and Ort', () => {
    expect(redact(['01234', '567890'])).toEqual(['[ZAHL-5] [ZAHL-6]']);
    expect(redact(['12345', 'Bogen'])).toEqual(['[ZAHL-5] Bogen']);
  });

  test('a symbol outside plain punctuation never passes, alone or in a code', () => {
    expect(redact('Ⓜⓐⓧ A9Ⓜⓐⓧ – & €')).toEqual(['[ZEICHEN] [CODE:A9???] – & €']);
  });
});

describe('structure probe redaction: tokens', () => {
  test.each([
    ['Datum: 03.12.2026, 3.1.27 oder 2026-12-03.', 'Datum: [DATUM], [DATUM] oder [DATUM].'],
    ['von 07:30 bis 16:00 Uhr', 'von [UHRZEIT] bis [UHRZEIT] Uhr'],
    ['Summe 1.234,56 € netto 12,50 EUR, 99,- €', 'Summe [BETRAG] € netto [BETRAG] EUR, [BETRAG] €'],
    ['zzgl. 19% MwSt. und 2,5% Skonto', 'zzgl. [PROZENT] MwSt. und [PROZENT] Skonto'],
    ['Kundennummer 10023 Pos. 7', 'Kundennummer [ZAHL-5] Pos. [ZAHL-1]'],
    ['Angebot AN-2024-0815 Müller2 KD/12a', 'Angebot [CODE:AA-9999-9999] [CODE:AAAAAA9] [CODE:AA/99A]'],
    ['Heizung im Gästebad defekt.', 'Heizung im [NAME?] defekt.'],
    ['Pumpe gluckert hörbar', 'Pumpe [WORT] [WORT]'],
  ])('%s', (row, expected) => {
    expect(redact(row)).toEqual([expected]);
  });

  test('an allow-listed unit with a digit or superscript stays; an unlisted identifier stays a code', () => {
    expect(redact('CO2 O2 m² m³ m2 kW')).toEqual(['CO2 O2 m² m³ m2 kW']);
    expect(redact('CO3 X²')).toEqual(['[CODE:AA9] [CODE:A9]']);
  });

  test('a shape depends only on which characters are letters, digits or punctuation', () => {
    const value = 'Erika Musterfrau, +43 (664) 123-45/67 ÄÖÜß é ٣ ² Ⓜ\tz.Hd.';
    const swapped = value.replace(/\p{L}/gu, 'q').replace(/\p{N}/gu, '5');
    expect(characterShape(value)).toBe('AAAAA AAAAAAAAAA, +99 (999) 999-99/99 AAAA A 9 9 ? A.AA.');
    expect(characterShape(swapped)).toBe(characterShape(value));
  });

  test('a code shape is capped at 24 characters', () => {
    expect(redact('K-1234567890-1234567890-12345')).toEqual(['[CODE:A-9999999999-9999999999-…]']);
  });

  test('allow-list matching ignores case and keeps the word as written', () => {
    expect(redact('RECHNUNG Gas-Wärmepumpe')).toEqual(['RECHNUNG Gas-Wärmepumpe']);
  });

  test('the deny-list wins over the allow-list, also in a hyphenated word', () => {
    expect(redact('Keller Koch-Heizung Essen')).toEqual(['[NAME?] [NAME?] [NAME?]']);
  });
});

describe('structure probe redaction: names after a marker', () => {
  test('up to three words after a marker are names, even allow-listed ones, until a comma', () => {
    expect(redact('Herr Rohr Wasser, Heizung')).toEqual(['Herr [NAME?] [NAME?], Heizung']);
    expect(redact('Frau Dr. Erika Musterfrau Heizung')).toEqual(['Frau [NAME?] [NAME?] [NAME?] Heizung']);
    expect(redact('gez. M. Pumpe')).toEqual(['gez. [NAME?] [NAME?]']);
    expect(redact('z. Hd. Heizung Wasser')).toEqual(['z. Hd. [NAME?] [NAME?]']);
  });

  test('a marker that ends its row reaches the next row, for three words', () => {
    expect(redact('Herrn', 'Thomas Wasser', 'Wasser Heizung')).toEqual([
      'Herrn',
      '[NAME?] [NAME?]',
      '[NAME?] Heizung',
    ]);
    expect(redact('Herr', 'Hans Holz')).toEqual(['Herr', '[NAME?] [NAME?]']);
  });

  test('a name run goes on in the next row until its count, a comma, colon or full stop ends it', () => {
    expect(redact('Herr Hans', 'Holz')).toEqual(['Herr [NAME?]', '[NAME?]']);
    expect(redact('Herr Hans,', 'Holz')).toEqual(['Herr [NAME?],', 'Holz']);
  });

  test('a name run stops before a field label with its own colon, in its row or the next', () => {
    expect(redact('Kunde: Holz', 'Datum: 03.12.2026')).toEqual(['Kunde: [NAME?]', 'Datum: [DATUM]']);
    expect(redact('Kunde: Holz Datum: 03.12.2026')).toEqual(['Kunde: [NAME?] Datum: [DATUM]']);
    expect(redact(['Firma:', 'Holz'], ['Telefon', ':', '0123 456789'])).toEqual([
      'Firma: [NAME?]',
      'Telefon : [TELEFON]',
    ]);
  });

  test('a table header row starts no name run carried from the row above', () => {
    expect(redact('Herr Hans', ['Name', 'Ort', 'Telefon'])).toEqual(['Herr [NAME?]', 'Name Ort Telefon']);
  });

  test('a name run crosses a cell gap, but not in a table header row', () => {
    expect(redact(['Firma:', 'Holz'])).toEqual(['Firma: [NAME?]']);
    expect(redact(['Kunde', 'Wasser Bad'])).toEqual(['Kunde [NAME?] [NAME?]']);
    expect(redact(['Datum', 'Monteur', 'von', 'bis'])).toEqual(['Datum Monteur von bis']);
  });

  test('a row with a colon is no table header, a lone colon included', () => {
    expect(redact(['Firma:', 'Anlage Material Service'], ['Firma :', 'Anlage Material Service'])).toEqual([
      'Firma: [NAME?] [NAME?] [NAME?]',
      'Firma : [NAME?] [NAME?] [NAME?]',
    ]);
  });

  test('a marker inside a name is masked and restarts the count', () => {
    expect(redact(['Name:', 'Kunde Rohr'])).toEqual(['Name: [NAME?] [NAME?]']);
  });

  test('a marker closed by a comma names no one', () => {
    expect(redact('Ort, Datum')).toEqual(['Ort, Datum']);
  });
});

describe('structure probe redaction: token alignment', () => {
  test('a span keeps one token per input word, absorbed words empty', () => {
    const [row] = redactRows([[['Lindenweg', '12,', 'Heizung']]]);
    expect(row?.map((token) => token.text)).toEqual(['[ADRESSE],', '', 'Heizung']);
    expect(row?.map((token) => token.kept)).toEqual([false, false, true]);
  });
});
