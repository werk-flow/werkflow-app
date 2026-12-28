import { expect, test } from 'bun:test';
import { endedAccountingMonth, parseMonthPreview } from './month-preview';

const id = '98760000-0000-0000-0000-000000000001';
const partner = { client_id: id, supplier_id: null, name: 'Testwerk GmbH', account_number: '10088' };
const booking = {
  purpose: 'revenue',
  tax_category: 'S',
  tax_rate_basis_points: 1900,
  contra_account_number: '8501',
  tax_key: null,
  side: 'debit',
  amount_cents: 101,
  problems: [],
};
const doc = {
  kind: 'customer_invoice',
  source_id: id,
  is_reversal: false,
  invoice_id: id,
  document_number: 'R-52',
  document_date: '2026-03-02',
  invoice_kind: 'schlussrechnung',
  sum_cents: 76,
  partner,
  bookings: [
    booking,
    { ...booking, side: 'credit', amount_cents: 25, purpose: 'deposit', contra_account_number: '1712' },
  ],
};
const totals = { documents: 1, bookings: 2, debit_cents: 101, credit_cents: 25, open_change_cents: 76 };
const empty = { documents: 0, bookings: 0, debit_cents: 0, credit_cents: 0, open_change_cents: 0 };
const preview = {
  period_from: '2026-03-01',
  period_to: '2026-03-31',
  covered_kinds: ['customer_invoice'],
  replaces_export_id: null,
  totals: { customer_invoice: totals },
  document_count: 1,
  sum_cents: 76,
  fingerprint: 'a3'.repeat(32),
  documents: [doc],
  findings: [],
  changes: null,
};

test('a clean month keeps the reviewed fingerprint, current name, every booking and signed control totals', () => {
  const result = parseMonthPreview(preview);
  expect(result).toMatchObject({ ...preview, closeBlocker: null });
  expect(result.documents[0]?.directions).toEqual(['10088 an 8501', '1712 an 10088']);
});

test.each(['customer_payment', 'supplier_invoice', 'supplier_payment'])(
  'even zero bookings of %s prevent a close',
  (kind) => {
    expect(
      parseMonthPreview({
        ...preview,
        covered_kinds: ['customer_invoice', kind],
        totals: { ...preview.totals, [kind]: empty },
      }).closeBlocker,
    ).toBe('accounting_export_kind_not_supported');
  },
);

test('earlier work blocks even an otherwise empty month and never enters its totals', () => {
  const none = {
    ...preview,
    documents: [],
    totals: { customer_invoice: empty },
    document_count: 0,
    sum_cents: 0,
  };
  expect(parseMonthPreview(none).closeBlocker).toBe('accounting_export_empty');
  const earlier = {
    reason: 'earlier_period',
    partners: [partner],
    documents: [{ ...doc, document_date: '2026-02-13' }],
    month: '2026-02-01',
  };
  const result = parseMonthPreview({ ...none, findings: [earlier] });
  expect(result.closeBlocker).toBe('accounting_export_blocked');
  expect(result.sum_cents).toBe(0);
});

test('a blocked booking can lack both numbers without losing its causes or their order', () => {
  const missing = { ...partner, account_number: null };
  const problems = ['account_missing', 'partner_account_missing'];
  const findings = problems
    .toReversed()
    .map((reason) => ({ reason, partners: [missing], documents: [doc], ...booking }));
  const result = parseMonthPreview({
    ...preview,
    findings,
    documents: [
      {
        ...doc,
        partner: missing,
        sum_cents: 101,
        bookings: [{ ...booking, contra_account_number: null, problems }],
      },
    ],
    sum_cents: 101,
    totals: { customer_invoice: { ...totals, bookings: 1, credit_cents: 0, open_change_cents: 101 } },
  });
  expect(result.findings.map((f) => f.reason)).toEqual(['partner_account_missing', 'account_missing']);
  expect(result.documents[0]?.directions).toEqual(['Debitorennummer fehlt', 'Konto fehlt']);
  expect(result.closeBlocker).toBe('accounting_export_blocked');
});

test('a new month refuses both a replacement and a change comparison', () => {
  const changes = { is_changed: false, unchanged_count: 1, documents: [], partners: [], settings: {} };
  expect(() => parseMonthPreview({ ...preview, replaces_export_id: id, changes })).toThrow();
  expect(() => parseMonthPreview({ ...preview, replaces_export_id: id })).toThrow();
  expect(() => parseMonthPreview({ ...preview, changes })).toThrow();
});

test('a repair cannot point to an unrelated document or an uncovered kind', () => {
  const missing = {
    ...doc,
    document_date: null,
    bookings: doc.bookings.map((b) => ({ ...b, problems: ['date_missing'] })),
  };
  for (const patch of [{ source_id: '98760000-0000-0000-0000-000000000099' }, { kind: 'supplier_invoice' }]) {
    const findings = [{ reason: 'date_missing', partners: [partner], documents: [{ ...missing, ...patch }] }];
    expect(() => parseMonthPreview({ ...preview, documents: [missing], findings })).toThrow(
      'accounting_preview_invalid',
    );
  }
});

test('a failed or inconsistent preview cannot look ready', () => {
  for (const patch of [
    { fingerprint: '' },
    { period_to: '2026-03-32' },
    { covered_kinds: ['unknown'] },
    { totals: {} },
    { totals: { ...preview.totals, other: empty } },
    { document_count: 2 },
    { sum_cents: 77 },
    { sum_cents: 1.5 },
    { totals: { customer_invoice: { ...totals, bookings: 1 } } },
    ...[
      { kind: 'other' },
      { invoice_kind: 'other' },
      { document_date: null },
      { sum_cents: 77 },
      { partner: { ...partner, account_number: null } },
      ...[
        { side: 'other' },
        { purpose: 'other' },
        { problems: ['other'] },
        { problems: ['date_missing'] },
        { amount_cents: null },
        { amount_cents: 2 ** 53 },
        { amount_cents: 1.5 },
      ].map((change) => ({ bookings: [{ ...booking, ...change }, doc.bookings[1]] })),
    ].map((change) => ({ documents: [{ ...doc, ...change }] })),
  ])
    expect(() => parseMonthPreview({ ...preview, ...patch })).toThrow('accounting_preview_invalid');
});

test('only ended Berlin months in the DATEV range can start a new handover', () => {
  const today = '2024-03-01';
  expect(endedAccountingMonth('2024-02', today)).toEqual({
    period_from: '2024-02-01',
    period_to: '2024-02-29',
  });
  for (const month of ['1999-12', '2024-2', '2024-03', '2024-04', '2023-13', '2023-01-02'])
    expect(endedAccountingMonth(month, today)).toBeNull();
  expect(endedAccountingMonth('2100-01', '2100-02-01')).toBeNull();
  expect(endedAccountingMonth('2024-01', 'bad')).toBeNull();
});
test('a missing split leaves the document amount unknown, even when both control totals are zero', () => {
  const payment = {
    ...doc,
    kind: 'customer_payment',
    invoice_id: null,
    invoice_kind: null,
    sum_cents: null,
    bookings: [
      { ...booking, purpose: 'customer_skonto', amount_cents: null, problems: ['tax_split_missing'] },
    ],
  };
  const result = parseMonthPreview({
    ...preview,
    documents: [payment],
    covered_kinds: ['customer_payment'],
    totals: { customer_payment: { ...empty, documents: 1, bookings: 1 } },
    sum_cents: 0,
    findings: [{ reason: 'tax_split_missing', documents: [payment], partners: [partner] }],
  });
  expect(result.documents[0]?.sum_cents).toBeNull();
  expect(result.findings[0]?.repair).toBeNull();
  expect(result.closeBlocker).toBe('accounting_export_kind_not_supported');
});
test('unsafe money and missing values cannot pass even if the controls agree', () => {
  for (const amount of [2 ** 53, 1.1, 1_000_000_000_000]) {
    const one = { ...doc, sum_cents: amount, bookings: [{ ...booking, amount_cents: amount }] };
    const control = { ...empty, documents: 1, bookings: 1, debit_cents: amount, open_change_cents: amount };
    const answer = { ...preview, documents: [one], sum_cents: amount, totals: { customer_invoice: control } };
    expect(() => parseMonthPreview(answer)).toThrow('accounting_preview_invalid');
  }
});

test('a blocked and undated supplier invoice stays visible without a fabricated invoice id', () => {
  const supplier = { ...partner, client_id: null, supplier_id: id, account_number: '70091' };
  const bill = {
    ...doc,
    kind: 'supplier_invoice',
    invoice_id: null,
    invoice_kind: null,
    document_date: null,
    document_number: null,
    partner: supplier,
    sum_cents: 101,
    bookings: [
      {
        ...booking,
        purpose: 'expense',
        side: 'credit',
        problems: ['date_missing', 'document_number_missing'],
      },
    ],
  };
  const result = parseMonthPreview({
    ...preview,
    documents: [bill],
    covered_kinds: ['supplier_invoice'],
    totals: {
      supplier_invoice: { ...empty, documents: 1, bookings: 1, credit_cents: 101, open_change_cents: 101 },
    },
    sum_cents: 101,
    findings: ['document_number_missing', 'date_missing'].map((reason) => ({
      reason,
      documents: [bill],
      partners: [supplier],
    })),
  });
  expect(result.findings.map((f) => f.sentence)).toEqual([
    'Die Rechnungsnummer fehlt',
    'Das Rechnungsdatum fehlt',
  ]);
  expect(result.documents[0]?.directions).toEqual(['8501 an 70091']);
});

test('only the requested correction can carry changes and an unchanged file cannot close', () => {
  const changes = { is_changed: false, unchanged_count: 1, documents: [], partners: [], settings: {} };
  const correction = { ...preview, replaces_export_id: id, changes };
  expect(parseMonthPreview(correction, id).closeBlocker).toBe('unchanged');
  expect(() => parseMonthPreview(correction, partner.client_id.replace(/1$/, '2'))).toThrow();
  expect(() => parseMonthPreview(preview, id)).toThrow();
  expect(() => parseMonthPreview({ ...correction, changes: null }, id)).toThrow();
  const settings = { client_number: { before: 3, after: 4 } };
  expect(
    parseMonthPreview({ ...correction, changes: { ...changes, settings, is_changed: true } }, id)
      .closeBlocker,
  ).toBeNull();
});

test('a comparison must count the actual unchanged documents and match each proposed booking', () => {
  const after = {
    ...booking,
    document_number: doc.document_number,
    document_date: doc.document_date,
    account_number: partner.account_number,
  };
  const before = { ...after, contra_account_number: '8400' };
  const proposal = (unchanged_count: number, account: string) => ({
    ...preview,
    replaces_export_id: id,
    changes: {
      is_changed: true,
      unchanged_count,
      partners: [],
      settings: {},
      documents: [
        {
          ...doc,
          bookings: [{ ...booking, before, after: { ...after, contra_account_number: account } }],
        },
      ],
    },
  });
  expect(parseMonthPreview(proposal(0, '8501'), id).closeBlocker).toBeNull();
  expect(() => parseMonthPreview(proposal(999, '8501'), id)).toThrow('accounting_preview_invalid');
  expect(() => parseMonthPreview(proposal(0, '9999'), id)).toThrow('accounting_preview_invalid');
});
