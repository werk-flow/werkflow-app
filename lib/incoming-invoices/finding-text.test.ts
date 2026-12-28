import { expect, test } from 'bun:test';
import { invoiceReadingTexts, invoiceRefusalText } from './finding-text';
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
    expect(text).toMatch(/\w+.*\. .+\./);
    expect(text).not.toContain(finding.code);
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
    'WerkFlow konnte „Position 1, Einzelpreis“ nicht lesen. Prüfe die Angabe im Original und trage die Rechnungsdaten ein.',
  ]);
  expect(unreadable('taxes[1].tax_cents').join(' ')).toContain('Steuerzeile 2, USt.');
  expect(unreadable('raw_field').join(' ')).not.toContain('raw_field');
});

test('every refusal has guidance without a raw code and blocked credits offer no undo', () => {
  for (const code of [
    'supplier_invoice_duplicate',
    'stale_version',
    'attempt_changed',
    'supplier_invoice_decided',
    'decision_not_allowed',
    'supplier_not_found',
    'supplier_invoice_not_found',
    'reason_required',
    'invalid_input',
    'file_empty',
    'file_missing',
    'file_too_large',
    'document_not_found',
    'document_changed',
    'already_finalized',
    'document_linked',
    'document_filed',
    'document_is_supplier_invoice',
    'protected_document_boundary',
    'not_authenticated',
    'no_active_org',
    'not_authorized',
    'forbidden_origin',
    'read_committed_required',
    'load_failed',
    'save_failed',
    'upload_failed',
    'unavailable',
    'supplier_missing',
    'amounts_do_not_add_up',
  ]) {
    const text = invoiceRefusalText(code);
    expect(text).toMatch(/.+\.$/);
    expect(text).not.toContain(code);
    if (
      !['read_committed_required', 'load_failed', 'save_failed', 'upload_failed', 'unavailable'].includes(
        code,
      )
    )
      expect(text).not.toBe(invoiceRefusalText('unknown'));
  }
  expect(invoiceRefusalText('credit_still_expected')).toBe(
    'Zu dieser Rechnung wird noch eine Gutschrift erwartet.',
  );
  expect(invoiceRefusalText('credit_note_in_use')).toBe('Diese Gutschrift ist einer Rechnung zugeordnet.');
  expect(invoiceRefusalText('supplier_invoice_set_off')).toBe('Die Gutschrift wurde schon verrechnet.');
  expect(invoiceRefusalText('constructor')).toBe(invoiceRefusalText('unavailable'));
});

test('upload-only refusals keep the guidance shown in Eingang', () => {
  expect(invoiceRefusalText('document_changed')).toBe(
    'Die Datei hat sich geändert. Lade das Original erneut hoch.',
  );
  expect(invoiceRefusalText('document_is_supplier_invoice')).toBe(
    'Die Datei ist schon gespeichert. Prüfe, ob die Rechnung im Eingang steht.',
  );
  expect(invoiceRefusalText('file_missing')).toBe(invoiceRefusalText('document_not_found'));
});
