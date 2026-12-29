import { expect, test } from 'bun:test';
import { invoiceReadingTexts, invoiceTaxLabel } from './finding-text';
import type { InvoiceFinding } from './model';
import { invoiceRecordSchema } from './record-schema';

const readingShape = invoiceRecordSchema.shape.reading.unwrap().shape;
const [formats, , , amounts, unkept] = readingShape.findings.element.options;
const checks = readingShape.rule_check.options;
const findings: InvoiceFinding[] = [
  ...formats.shape.code.options.map((code) => ({ kind: 'format', code }) as const),
  { kind: 'format', code: 'value_unreadable', field: 'taxes[0].tax_cents' },
  ...amounts.shape.code.options.map((code) => ({ kind: 'amounts', code }) as const),
  ...unkept.shape.code.options.map((code) => ({ kind: 'not_kept', code }) as const),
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
    if (finding.code === 'skonto_terms') expect(text).toContain('Trage den letzten Tag ein');
    else expect(text).not.toMatch(/übertrag|trage |Weitere Angaben/i);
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

test('invoice taxes name the category and keep the stated rate without guessing an exemption', () => {
  const label = (tax_category: string | null, tax_rate_basis_points: number | null = null) =>
    invoiceTaxLabel({ tax_category, tax_rate_basis_points });
  expect(label('S', 1900)).toBe('USt. 19 %');
  expect(label('S')).toBe('USt. ohne Satzangabe');
  expect(label('Z', 0)).toBe('Nullsteuersatz (0\u00a0%)');
  expect(label('E', 0)).toBe('steuerfrei (0\u00a0%)');
  expect(label('AE')).toBe('Ohne USt. (§ 13b UStG)');
  expect(label('K')).toBe('Innergemeinschaftlicher Umsatz');
  expect(label('G')).toBe('Ausfuhr');
  expect(label('O')).toBe('nicht steuerbar');
  expect(label('L', 700)).toBe('Kanarische Inseln (IGIC) 7 %');
  expect(label('M')).toBe('Ceuta und Melilla (IPSI)');
  expect(label('XX', 750)).toBe('Steuerart unbekannt 7,5 %');
  const other = { tax_category: 'XX', tax_rate_basis_points: null };
  expect(invoiceTaxLabel(other, 'tax', 1)).toBe('Steuerzeile 1');
  expect(invoiceTaxLabel({ ...other, tax_category: 'YY' }, 'net', 2)).toBe('Netto · Steuerzeile 2');
  expect(label(null)).toBe('');
  expect(label(null, 700)).toBe('USt. 7 %');
});
