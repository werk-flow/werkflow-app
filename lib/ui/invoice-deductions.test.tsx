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

test('issued invoices and drafts without other-buyer instalments show no cancellation warning', () => {
  for (const invoice of [
    { ...DRAFT, status: 'ausgestellt' as const },
    { ...DRAFT, nonDeductibleCount: 0, nonDeductible: [] },
  ]) {
    expect(render(invoice)).not.toContain('Nicht abgezogen');
    expect(render(invoice)).not.toContain('Prüfe, ob du sie stornieren musst');
  }
});
