import { expect, test } from 'bun:test';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { InvoiceDeductions } from '@/components/rechnungen/invoice-deductions';

const DRAFT: ComponentProps<typeof InvoiceDeductions>['invoice'] = {
  kind: 'schlussrechnung',
  status: 'entwurf',
  cancels: null,
  work: { kind: 'job', label: 'Auftrag K-50', href: '/auftraege/K-50' },
  lines: [],
  deductions: [],
  deductibleCount: 0,
  nonDeductibleCount: 1,
  allowances: [],
  nonDeductible: [
    {
      invoiceNumber: 'AR-2027-004',
      kind: 'abschlagsrechnung',
      recipientName: 'Hausverwaltung Lindenhof GmbH',
    },
  ],
};

function render(invoice: ComponentProps<typeof InvoiceDeductions>['invoice']): string {
  return renderToStaticMarkup(<InvoiceDeductions invoice={invoice} />);
}

test('a Schlussrechnung draft names instalments of another buyer and asks you to check their cancellation', () => {
  const html = render(DRAFT);
  expect(html).toContain(
    'Nicht abgezogen, weil an einen anderen Kunden oder Rechnungsempfänger gestellt: Abschlagsrechnung AR-2027-004 (Hausverwaltung Lindenhof GmbH). Prüfe, ob du sie stornieren musst, bevor du die Schlussrechnung ausstellst.',
  );
});

test('a capped warning says how many other-buyer instalments it leaves out', () => {
  const html = render({ ...DRAFT, nonDeductibleCount: 2 });
  expect(html).toContain('Die 1 ältesten von 2 Rechnungen sind aufgeführt.');
});

test('draft remainder amounts identify the saved lines even while the separate editor changes', () => {
  const invoice: ComponentProps<typeof InvoiceDeductions>['invoice'] = {
    ...DRAFT,
    lines: [
      {
        name: 'Leistung',
        description: '',
        quantity: '1',
        unit: 'flat_rate',
        unitPriceCents: 10000,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        netCents: 10000,
        source: null,
      },
    ],
    deductibleCount: 1,
    deductions: [
      {
        invoiceId: 'anzahlung',
        invoiceNumber: 'RE-2027-001',
        issueDate: '2027-01-15',
        kind: 'anzahlungsrechnung',
        taxRateBasisPoints: 1900,
        netCents: 5000,
        taxCents: 950,
      },
    ],
  };
  const html = render(invoice);
  expect(html).toContain('Stand der letzten Speicherung');
  expect(html).toContain('Zu zahlen');
  expect(html).toContain('119,00');
  expect(html).toContain('59,50');
  expect(render({ ...invoice, status: 'ausgestellt' })).not.toContain('Stand der letzten Speicherung');
});

test('issued invoices and drafts without other-buyer instalments show no cancellation warning', () => {
  for (const invoice of [
    { ...DRAFT, status: 'ausgestellt' as const },
    { ...DRAFT, nonDeductibleCount: 0, nonDeductible: [] },
  ]) {
    expect(render(invoice)).not.toContain('Nicht abgezogen');
    expect(render(invoice)).not.toContain('Prüfe, ob du sie stornieren musst');
  }
});
