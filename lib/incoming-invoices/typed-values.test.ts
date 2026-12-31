import { expect, test } from 'bun:test';
import { buildInvoiceRevision, type InvoiceEdits } from './typed-values';

const scan = {
  supplier: { name: 'Beispiel GmbH' },
  invoiceNumber: 'E-1',
  issueDate: '29.02.2024',
  amounts: { gross: '119,00', rate: '19' },
} satisfies InvoiceEdits;

function typed(edits: InvoiceEdits) {
  return buildInvoiceRevision(null, { ...scan, ...edits });
}

test('a scan has no invented lines or seller facts and distinguishes missing from paid zero', () => {
  expect(typed({})).toEqual({
    ok: true,
    values: {
      kind: 'invoice',
      seller_name: null,
      seller_tax_number: null,
      seller_vat_id: null,
      supplier_name: 'Beispiel GmbH',
      supplier_proposed: false,
      issue_date: '2024-02-29',
      invoice_number: 'E-1',
      due_date: null,
      skonto_until: null,
      service_start: null,
      service_end: null,
      order_number: null,
      gross_cents: 11900,
      net_cents: 10000,
      tax_cents: 1900,
      prepaid_cents: null,
      taxes: [{ tax_category: 'S', tax_rate_basis_points: 1900, net_cents: 10000, tax_cents: 1900 }],
      lines: [],
    },
  });
  expect(typed({ prepaid: '0', dueDate: '2024-03-20', skontoUntil: '3.3.2024' })).toMatchObject({
    ok: true,
    values: { prepaid_cents: 0, due_date: '2024-03-20', skonto_until: '2024-03-03' },
  });
});

test('gross is split once to the nearest cent, even beyond safe intermediate products', () => {
  const examples = [
    ['19', '1.190,00 €', 119000, 100000],
    ['7', '107.00', 10700, 10000],
    ['19', '0,03', 3, 3],
    ['19', '0,04', 4, 3],
    ['7', '0.08', 8, 7],
    ['7', '0', 0, 0],
    ['19', '90.071.992.547.409,91', Number.MAX_SAFE_INTEGER, 7569075003984026],
    ['7', '90071992547409.91', Number.MAX_SAFE_INTEGER, 8417943228729898],
  ] as const;
  for (const [rate, gross, cents, net] of examples) {
    expect(typed({ amounts: { gross, rate } })).toMatchObject({
      ok: true,
      values: {
        gross_cents: cents,
        net_cents: net,
        tax_cents: cents - net,
        taxes: [
          {
            tax_category: 'S',
            tax_rate_basis_points: Number(rate) * 100,
            net_cents: net,
            tax_cents: cents - net,
          },
        ],
      },
    });
  }
});

test('printed pairs override the calculated cent and either rate may be absent', () => {
  const amounts = {
    rate: 'multiple',
    gross: '226',
    net19: '99.99',
    tax19: '19,01',
    net7: '100',
    tax7: '7',
  } as const;
  const standard = { tax_category: 'S', tax_rate_basis_points: 1900, net_cents: 9999, tax_cents: 1901 };
  const reduced = { tax_category: 'S', tax_rate_basis_points: 700, net_cents: 10000, tax_cents: 700 };
  expect(typed({ amounts })).toMatchObject({
    ok: true,
    values: { taxes: [standard, reduced], net_cents: 19999, tax_cents: 2601 },
  });
  expect(typed({ amounts: { ...amounts, gross: '119', net7: '', tax7: ' ' } })).toMatchObject({
    ok: true,
    values: { taxes: [standard] },
  });
  expect(typed({ amounts: { ...amounts, gross: '107', net19: '', tax19: '' } })).toMatchObject({
    ok: true,
    values: { taxes: [reduced] },
  });
  for (const field of ['net19', 'tax19', 'net7', 'tax7']) {
    expect(typed({ amounts: { ...amounts, [field]: '' } })).toMatchObject({
      ok: false,
      errors: { [field]: 'Trage für diesen Satz Netto und USt. ein.' },
    });
  }
  expect(typed({ amounts: { ...amounts, gross: '226.01' } })).toMatchObject({
    ok: false,
    errors: { gross: 'Netto und USt. ergeben nicht den Bruttobetrag. Prüfe die Beträge je Satz.' },
  });
  expect(typed({ amounts: { ...amounts, net7: '', tax7: '', gross: '119.01' } })).toMatchObject({
    ok: false,
    errors: { gross: 'Netto und USt. ergeben nicht den Bruttobetrag. Prüfe die Beträge je Satz.' },
  });
  expect(
    typed({ amounts: { ...amounts, gross: '0', net19: '', tax19: '', net7: '', tax7: '' } }),
  ).toMatchObject({ ok: false, errors: { rate: 'Trage die Beträge je Satz ein.' } });
  expect(
    typed({ amounts: { ...amounts, gross: '0', net19: '0', tax19: '0', net7: '', tax7: '' } }),
  ).toMatchObject({ ok: true, values: { taxes: [{ ...standard, net_cents: 0, tax_cents: 0 }] } });
});

test('reverse charge has no rate and a credit note leaves the sign to the balance', () => {
  expect(
    typed({ kind: 'credit_note', dueDate: '2024-03-04', amounts: { gross: '25', rate: 'AE' } }),
  ).toMatchObject({
    ok: true,
    values: {
      kind: 'credit_note',
      due_date: null,
      gross_cents: 2500,
      net_cents: 2500,
      tax_cents: 0,
      taxes: [{ tax_category: 'AE', tax_rate_basis_points: null, net_cents: 2500, tax_cents: 0 }],
    },
  });
  expect(typed({ kind: 'credit_note', amounts: { gross: '-25', rate: '19' } })).toMatchObject({
    ok: false,
    errors: { gross: 'Trage den Betrag ohne Minus ein.' },
  });
});

test('invalid input returns errors on the fields the office can correct', () => {
  expect(buildInvoiceRevision(null, {})).toMatchObject({
    ok: false,
    errors: {
      supplier: 'Wähle einen Lieferanten aus.',
      invoiceNumber: 'Trage die Rechnungsnummer ein.',
      issueDate: 'Trage das Rechnungsdatum ein.',
      gross: 'Trage den Bruttobetrag ein.',
    },
  });
  for (const gross of ['', '1.234', '0,001', '90071992547409,92', '1e2']) {
    expect(typed({ amounts: { gross, rate: '19' } })).toMatchObject({
      ok: false,
      errors: { gross: gross ? 'Gib den Betrag als Zahl ein, etwa 1234,50.' : 'Trage den Bruttobetrag ein.' },
    });
  }
  for (const supplier of [{ name: '  ' }, { name: 'a'.repeat(301) }, { id: 'invalid' }, { id: null }]) {
    expect(typed({ supplier })).toMatchObject({
      ok: false,
      errors: {
        supplier:
          'name' in supplier
            ? 'Gib einen Lieferantennamen mit höchstens 300 Zeichen ein.'
            : 'Wähle einen Lieferanten aus.',
      },
    });
  }
  expect(
    typed({
      invoiceNumber: ' ',
      issueDate: '29.02.2025',
      skontoUntil: '2024-09-31',
      dueDate: '31.11.2024',
      serviceStart: '2024-01-02',
      serviceEnd: '01.01.2024',
      prepaid: '1,001',
    }),
  ).toMatchObject({
    ok: false,
    errors: {
      invoiceNumber: 'Trage die Rechnungsnummer ein.',
      issueDate: 'Gib ein gültiges Datum ein, zum Beispiel 31.01.2027.',
      skontoUntil: 'Gib ein gültiges Datum ein, zum Beispiel 31.01.2027.',
      dueDate: 'Gib ein gültiges Datum ein, zum Beispiel 31.01.2027.',
      serviceEnd: 'Das Ende der Leistung liegt vor dem Beginn. Prüfe den Zeitraum.',
      prepaid: 'Gib den Betrag als Zahl ein, etwa 1234,50.',
    },
  });
});
