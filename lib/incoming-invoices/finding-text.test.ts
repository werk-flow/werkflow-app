import { expect, test } from 'bun:test';
import { invoiceReadingTexts } from './finding-text';
import type { InvoiceFinding, RuleCheck } from './model';
import { invoiceRecordSchema } from './record-schema';

const formats = [
  'no_structured_data',
  'profile_not_accepted',
  'syntax_not_accepted',
  'document_type_not_accepted',
  'currency_not_accepted',
  'several_embedded_invoices',
  'pdf_unreadable',
  'dtd',
  'malformed',
  'too_large',
  'too_deep',
  'too_many_lines',
] as const;
const amounts = [
  'total_missing',
  'gross_total',
  'net_by_tax_rate',
  'tax_by_tax_rate',
  'line_total',
  'allowance_total',
  'charge_total',
  'net_total',
] as const;
const unkept = [
  'price_in_another_unit',
  'several_due_dates',
  'several_delivery_dates',
  'rounding_amount',
  'skonto_terms',
] as const;
const checks: RuleCheck[] = [
  'passed',
  'failed',
  'unavailable',
  'not_checked_ubl',
  'not_checked_too_large',
  'no_data',
];
const findings: InvoiceFinding[] = [
  ...formats.map((code) => ({ kind: 'format', code }) as const),
  { kind: 'format', code: 'value_unreadable', field: 'taxes[0].tax_cents' },
  ...amounts.map((code) => ({ kind: 'amounts', code }) as const),
  ...unkept.map((code) => ({ kind: 'not_kept', code }) as const),
];
const totals = { net_cents: 100000, tax_cents: 19000, gross_cents: 119500 };

test('all 32 fixed codes parse and give distinct German guidance, only passed confirms the check', () => {
  const texts = new Set<string>();
  for (const finding of findings) {
    const reading = invoiceRecordSchema.shape.reading.parse({ rule_check: 'no_data', findings: [finding] });
    const [text] = invoiceReadingTexts(reading, totals);
    if (finding.code === 'syntax_not_accepted') expect(text).toBe('WerkFlow kennt dieses Dateiformat nicht.');
    else expect(text).toMatch(/\w+.*\. .+\./);
    expect(text).not.toContain(finding.code);
    expect(text).not.toMatch(/übertrag|trage |Weitere Angaben/i);
    texts.add(text ?? '');
  }
  for (const rule_check of checks) {
    const reading = invoiceRecordSchema.shape.reading.parse({ rule_check, findings: [] });
    const [text] = invoiceReadingTexts(reading, null);
    expect(text).toMatch(/\. .+\./);
    expect(text?.includes('keinen Fehler')).toBe(rule_check === 'passed');
    texts.add(text ?? '');
  }
  expect(texts.size).toBe(32);
  expect(
    texts.has(
      'Netto und USt. ergeben 1.190,00 €, auf der Rechnung stehen 1.195,00 €. Vergleiche die Werte mit dem Original.',
    ),
  ).toBe(true);
  expect(invoiceReadingTexts(null, null)).toEqual([
    'Zu dieser Rechnung ist keine Prüfung gespeichert. Vergleiche die Angaben mit dem Original.',
  ]);
});

test('fields from both readers count from one and arbitrary rule ids or fields never reach the page', () => {
  const rule = (field: string): InvoiceFinding => ({ kind: 'rule', code: 'BR-private', field });
  const texts = invoiceReadingTexts(
    {
      rule_check: 'failed',
      findings: [
        rule('lines[2].unitPriceCents'),
        rule('seller.vatId'),
        rule('taxSubtotals[0]'),
        rule('privateField'),
        rule('constructor'),
        rule('lines[2].unitPriceCents'),
      ],
    },
    null,
  );
  expect(texts.join(' ')).toContain('Position 3, Einzelpreis');
  expect(texts.join(' ')).toContain('USt-IdNr. des Lieferanten');
  expect(texts.join(' ')).toContain('Steuerzeile 1');
  expect(texts.join(' ')).not.toMatch(/private|constructor|undefined|lines\[|vatId/);
  expect(texts).toHaveLength(4);
  const unreadable = (field: string) =>
    invoiceReadingTexts(
      { rule_check: 'no_data', findings: [{ kind: 'format', code: 'value_unreadable', field }] },
      null,
    );
  expect(unreadable('lines[0].unit_price')).toEqual([
    'WerkFlow konnte „Position 1, Einzelpreis“ nicht lesen. Prüfe die Angabe im Original.',
  ]);
  expect(unreadable('taxes[1].tax_cents').join(' ')).toContain('Steuerzeile 2, USt.');
  expect(unreadable('raw_field').join(' ')).not.toContain('raw_field');
});
