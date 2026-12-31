import { expect, test } from 'bun:test';
import { monthFindingSchema } from './month-findings';

const id = '70940000-0000-0000-0000-000000000001';
const client = { client_id: id, supplier_id: null, name: 'Birke', account_number: '10222' };
const doc = {
  kind: 'customer_invoice',
  source_id: id,
  invoice_id: id,
  is_reversal: false,
  document_number: 'R-77',
  document_date: '2026-02-13',
};
const cause = (reason: string, detail: object = {}) =>
  monthFindingSchema.parse({ reason, partners: [client], documents: [doc], ...detail });
test('all missing numbers use one repair with each customer once', () => {
  const first = { ...client, account_number: null };
  const second = { ...first, name: 'Kiefer', client_id: '70940000-0000-0000-0000-000000000002' };
  const finding = cause('partner_account_missing', { partners: [first, second, first] });
  expect(finding.clientIds).toEqual([id, second.client_id]);
  expect(finding.sentence).toBe('2 Kunden haben noch keine Debitorennummer');
  expect(finding.repair).toEqual({ kind: 'numbers', label: 'Nummern vergeben' });
  expect(cause('partner_account_missing', { partners: [first] }).sentence).toBe(
    '1 Kunde hat noch keine Debitorennummer',
  );
});
test('the number repair distinguishes either length, the stated range and a shared account', () => {
  for (const [number, word] of [
    ['1022', 'wenige'],
    ['102222', 'viele'],
  ]) {
    const result = cause('partner_account_not_allowed', {
      partners: [{ ...client, account_number: number }],
      required_length: 5,
    });
    expect(result.sentence).toBe(`Die Debitorennummer ${number} hat zu ${word} Stellen: 5 sind nötig`);
    expect(result.repair?.kind).toBe('number');
  }
  expect(
    cause('partner_account_outside_range', { first_number: '10000', last_number: '69999' }).sentence,
  ).toBe('Die Debitorennummer muss zwischen 10000 und 69999 liegen.');
  expect(
    cause('account_used_twice', {
      partners: [client, { ...client, client_id: '70940000-0000-0000-0000-000000000002' }],
    }).sentence,
  ).toBe('Die Debitorennummer 10222 haben zwei Kunden');
});
test('the refused name and the actual company or person limit decide the repair', () => {
  for (const max_length of [30, 50]) {
    const value = 'a'.repeat(max_length + 1);
    const result = cause('partner_name_not_allowed', {
      value,
      length: value.length,
      max_length,
      characters: [],
    });
    expect(result).toMatchObject({
      value,
      sentence: `Der Name ist zu lang für DATEV: ${value.length} Zeichen, höchstens ${max_length}`,
      repair: { kind: 'name', label: 'Name kürzen' },
    });
  }
  const fault = { max_length: 50, length: 1, value: 'ł', characters: ['ł'] };
  expect(cause('partner_name_not_allowed', fault).sentence).toBe(
    'Der Name enthält ein Zeichen, das DATEV nicht kennt: ł',
  );
  expect(
    cause('partner_name_not_allowed', { ...fault, value: null, length: 0, characters: [] }).sentence,
  ).toBe('Gib einen Namen ein.');
});
test('address repair keeps each offending field, including an unknown country and extra lines', () => {
  const fields = [
    { field: 'country_code', value: 'AB' },
    { field: 'postal_code', value: 'K2' },
    { field: 'street', value: 'ł', length: 1, max_length: 36, characters: ['ł'] },
    { field: 'address_lines' },
  ];
  expect(cause('partner_address_not_allowed', { fields })).toMatchObject({
    fields,
    sentence: 'Die Adresse passt nicht in die Datei',
    repair: { kind: 'address' },
  });
});
test('account settings get the exact purpose and VAT case', () => {
  const tax = { purpose: 'deposit', tax_category: 'S', tax_rate_basis_points: 700 };
  expect(cause('account_missing', tax)).toMatchObject({
    ...tax,
    sentence: 'Konto für Anzahlungsrechnungen mit 7 % USt. fehlt',
    repair: { kind: 'account', label: 'Konto eintragen' },
  });
  expect(cause('account_not_allowed', { ...tax, account_number: '85001', max_length: 4 }).sentence).toBe(
    'Das Konto 85001 hat mehr Stellen als eure Sachkonten',
  );
});
test('forbidden characters and excessive length lead to numbering, never a modified invoice', () => {
  const invalid = {
    documents: [{ ...doc, document_number: 'R 23.45' }],
    characters: [' ', '.'],
    max_length: 36,
    is_too_long: false,
  };
  expect(cause('document_number_not_allowed', invalid)).toMatchObject({
    sentence:
      'DATEV nimmt die Rechnungsnummer R 23.45 nicht: ein Leerzeichen und ein Punkt sind nicht erlaubt',
    repair: { kind: 'numbering' },
  });
  expect(
    cause('document_number_not_allowed', {
      ...invalid,
      characters: [],
      is_too_long: true,
      documents: [{ ...doc, document_number: 'R'.repeat(37) }],
    }).sentence,
  ).toContain('36 Zeichen');
});
test('only an earlier month supplies the month to open', () => {
  expect(cause('earlier_period', { month: '2026-02-01' })).toMatchObject({
    sentence: 'R-77 ist vom 13.02.2026 und gehört in den Februar',
    repair: { kind: 'month', label: 'Februar öffnen' },
  });
});
test.each([
  'date_missing',
  'document_number_missing',
  'reduction_exceeds_invoice',
  'invoice_not_handed_over',
  'reduction_not_reversed',
])('%s never invents an invoice or a batch link', (reason) => {
  const result = cause(reason, { documents: [{ ...doc, invoice_id: null, kind: 'supplier_invoice' }] });
  expect(result.repair).toBeNull();
  expect(result.sentence).not.toContain('null');
  expect(result.sentence).not.toContain('Übergabe 2');
});
test.each(['amounts_do_not_add_up', 'amount_out_of_range', 'tax_split_missing'])(
  '%s gives the office no manual repair',
  (reason) => {
    const result = cause(reason);
    expect(result.sentence).toContain('Support');
    expect(result.repair).toBeNull();
  },
);
test('unknown reasons, incomplete details and unknown document kinds fail visibly', () => {
  for (const reason of ['unknown', 'partner_name_not_allowed', 'account_missing', 'earlier_period'])
    expect(() => cause(reason)).toThrow();
  expect(() => cause('date_missing', { documents: [{ ...doc, kind: 'other' }] })).toThrow();
});

test('a known invoice is reachable, an address names each part to repair and a blank number has no invented characters', () => {
  expect(cause('reduction_not_reversed').repair).toEqual({ kind: 'invoice', label: 'Rechnung öffnen' });
  expect(
    cause('partner_address_not_allowed', {
      fields: [{ field: 'country_code', value: 'XX' }, { field: 'address_lines' }],
    }),
  ).toMatchObject({ fields: [{ label: 'Land' }, { label: 'Adresszeilen' }] });
  expect(
    cause('document_number_not_allowed', {
      max_length: 36,
      characters: [],
      is_too_long: false,
      documents: [{ ...doc, document_number: '' }],
    }).sentence,
  ).toBe('Die Rechnungsnummer fehlt');
});
