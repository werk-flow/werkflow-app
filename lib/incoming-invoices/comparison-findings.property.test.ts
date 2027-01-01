import { expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  comparedLine,
  comparisonFixture,
  unmatchedLine,
} from '@/lib/testing/fixtures/supplier-invoice-comparison';
import { describeComparison } from './comparison-findings';
import { supplierInvoiceComparisonSchema, type SupplierInvoiceComparison } from './comparison-read';

type Line = SupplierInvoiceComparison['lines'][number];

function describeLines(...lines: Line[]) {
  return describeComparison(supplierInvoiceComparisonSchema.parse({ ...comparisonFixture, lines }), null);
}

test('even a fractional cent below floating point precision remains visible on the same price basis', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 9 }), fc.integer({ min: 1, max: 30 }), (digit, places) => {
      const tail = '0'.repeat(places) + digit;
      const line = comparedLine({ unit_price_cents: `27150.${tail}`, findings: ['price_higher'] });
      const result = describeComparison({ ...comparisonFixture, lines: [line] }, null);
      expect(result.rows[0]?.findings[0]?.text).toBe(`0,00${tail} € je Stück teurer als bestellt`);
    }),
  );
});

test('one row counts once even when both quantity differences and a higher price need review', () => {
  const other = { id: '41270000-0000-4000-8000-000000000009', invoice_number: 'R-517' };
  const line = comparedLine({
    stated_unit: 'C62',
    invoiced_quantity: '12',
    ordered_quantity: '11',
    unit_price_cents: '28400',
    price_quantity: '1.00',
    other_invoice_ids: [other.id],
    findings: ['more_than_ordered', 'more_than_received', 'price_higher'],
  });
  const result = describeComparison(
    { ...comparisonFixture, lines: [line, comparedLine({ line_position: 2 })], other_invoices: [other] },
    null,
  );
  const links = [{ id: other.id, prefix: ', zusammen mit ', label: 'R-517' }];
  expect(result.rows).toEqual([
    {
      line,
      billedLinks: [],
      findings: [
        { code: 'more_than_ordered', text: '1 Stück mehr berechnet als bestellt', review: true, links },
        {
          code: 'more_than_received',
          text: '10 Stück mehr berechnet als geliefert',
          review: true,
          links: [],
        },
        { code: 'price_higher', text: '12,50 € je Stück teurer als bestellt', review: true, links: [] },
      ],
    },
  ]);
  expect(result.deviationCount).toBe(1);
  expect(result.heading).toBe('1 von 2 Positionen weicht ab');
  expect(result.agreement).toBe('1 weitere Position stimmt mit Bestellung und Lieferung überein.');
});

test('the SQL example keeps 123 euros net, grouped tax and 146.37 gross, with freight left out', () => {
  const pipe = comparedLine({
    counted_in: 'base_unit',
    base_unit: 'meter',
    stated_unit: 'MTR',
    order_unit: 'Ring',
    stated_quantity: '50',
    invoiced_quantity: '50',
    ordered_quantity: '50',
    received_quantity: '40',
    unit_price_cents: '980',
    order_price_cents: 49000,
    overcharged_quantity: '10',
    overcharged_net_cents: 9800,
    overcharged_gross_cents: 11662,
    findings: ['more_than_received'],
  });
  const valve = comparedLine({
    line_position: 2,
    unit_price_cents: '28400',
    overcharged_net_cents: 2500,
    overcharged_gross_cents: 2975,
    findings: ['price_higher'],
  });
  const data = supplierInvoiceComparisonSchema.parse({
    ...comparisonFixture,
    net_cents: 12300,
    gross_cents: 14637,
    taxes: [{ tax_category: 'S', tax_rate_basis_points: 1900, net_cents: 12300, tax_cents: 2337 }],
    left_out: { names: ['Fracht'], net_cents: 6000 },
    lines: [
      pipe,
      valve,
      {
        ...unmatchedLine,
        line_position: 3,
        line_name: 'Fracht',
        line_net_cents: 6000,
        findings: ['article_not_on_order'],
      },
      comparedLine({ line_position: 4 }),
    ],
  });
  const result = describeComparison(data, null);
  expect([data.net_cents, data.gross_cents]).toEqual([12300, 14637]);
  expect(result.heading).toBe('3 von 4 Positionen weichen ab');
  expect(result.rows.map((row) => row.findings[0]?.text)).toEqual([
    '10 m mehr berechnet als geliefert',
    '12,50 € je Stück teurer als bestellt',
    'Steht nicht in der Bestellung',
  ]);
});

test('cart, cancellation, ambiguity and unknown quantities each request review', () => {
  const cart = comparedLine({ order_state: 'warenkorb', findings: ['order_not_placed'] });
  const lines = [
    cart,
    comparedLine({ order_state: 'storniert', findings: ['order_not_placed'] }),
    comparedLine({ ...unmatchedLine, findings: ['order_line_ambiguous'] }),
    comparedLine({ counted_in: null, invoiced_quantity: null, findings: ['unit_not_convertible'] }),
    comparedLine({ stated_quantity: null, invoiced_quantity: null, findings: ['invoiced_quantity_unknown'] }),
    comparedLine({ received_quantity: null, findings: ['received_quantity_unknown'] }),
  ];
  const result = describeLines(...lines);
  expect(result.deviationCount).toBe(lines.length);
  expect(result.rows.map((row) => row.findings[0]?.text)).toEqual([
    'Die Bestellung ist noch ein Warenkorb',
    'Die Bestellung ist storniert',
    'Passt zu mehreren Positionen der Bestellung',
    'Einheit passt nicht zur Bestellung, Menge bitte selbst vergleichen',
    'Berechnete Menge unklar, bitte selbst vergleichen',
    'Gelieferte Menge unklar, bitte selbst vergleichen',
  ]);
  expect(describeLines(cart).heading).toBe('1 Position weicht ab');
});

test('informational findings count neither as deviations nor as agreement', () => {
  const result = describeLines(
    comparedLine({ unit_price_cents: null, findings: ['price_unknown'] }),
    comparedLine({ unit_price_cents: '25900', findings: ['price_lower'] }),
    comparedLine({ invoiced_quantity: '-0.0001', findings: ['less_than_received'] }),
  );
  expect(result.rows.map((row) => row.findings[0]?.text)).toEqual([
    'Kein Preis zum Vergleichen',
    '12,50 € je Stück günstiger als bestellt',
    '2,0001 Stück noch nicht berechnet',
  ]);
  expect(result.deviationCount).toBe(0);
  expect(result.agreement).toBeNull();
  expect(result.heading).toBeNull();
});

test('a pack and its base unit or unequal price quantities show the two bases without subtracting', () => {
  const pack = comparedLine({
    order_unit: 'Packung',
    order_price_cents: 200,
    base_unit: 'meter',
    stated_unit: 'MTR',
    unit_price_cents: '300.1',
    findings: ['price_higher'],
  });
  const result = describeLines(
    pack,
    comparedLine({ ...pack, unit_price_cents: '290', findings: ['price_lower'] }),
    comparedLine({
      unit_price_cents: '1233.9999',
      price_quantity: '100',
      order_price_cents: 13,
      findings: ['price_lower'],
    }),
    comparedLine({ ...pack, counted_in: 'order_unit', stated_unit: 'Packung', unit_price_cents: '201' }),
    comparedLine({
      order_price_quantity: 100,
      price_quantity: '100.0',
      unit_price_cents: '27151',
      findings: ['price_higher'],
    }),
  );
  expect(result.rows.map((row) => row.findings[0]?.text)).toEqual([
    'Teurer als bestellt (3,001 € je m statt 2,00 € je Packung)',
    'Günstiger als bestellt (2,90 € je m statt 2,00 € je Packung)',
    'Günstiger als bestellt (12,339999 € je 100 Stück statt 0,13 € je Stück)',
    '0,01 € je Packung teurer als bestellt',
    '0,01 € je 100 Stück teurer als bestellt',
  ]);
});

test('no order is explained once, with the stated number when known, or only for the unmatched positions', () => {
  const second = { ...unmatchedLine, line_position: 2 };
  const next =
    'Gibt es eine Bestellung in WerkFlow, ordne sie zu. Dann siehst du, ob Mengen und Preise stimmen.';
  const result = describeLines(unmatchedLine, second);
  expect(result.rows).toEqual([]);
  expect(result.agreement).toBeNull();
  expect(result.heading).toBeNull();
  expect(result.noOrder).toBe(`Auf der Rechnung steht keine Bestellnummer. ${next}`);
  expect(describeComparison({ ...comparisonFixture, lines: [unmatchedLine] }, 'B-43').noOrder).toBe(
    `Die Bestellung B-43 gibt es in WerkFlow nicht. ${next}`,
  );
  const none = { ...comparisonFixture, lines: [unmatchedLine, second] };
  expect(describeComparison(none, 'AB 300', ['AB 999', 'AB 999']).noOrder).toContain('Die Bestellung AB 999');
  expect(describeComparison(none, 'AB 300', ['AB 999', null]).noOrder).toContain(
    'Für diese Positionen wurde keine Bestellung gefunden.',
  );
  expect(describeLines(comparedLine(), second).noOrder).toBe(
    `Für Position 2 wurde keine Bestellung gefunden. ${next}`,
  );
  expect(describeLines(unmatchedLine, second, comparedLine({ line_position: 3 })).noOrder).toBe(
    `Für die Positionen 1 und 2 wurde keine Bestellung gefunden. ${next}`,
  );
});

test('only finding-free lines agree, with singular and plural for the whole invoice and the rest', () => {
  const line = comparedLine();
  expect(describeLines().agreement).toBeNull();
  expect(describeLines(line).agreement).toBe('Die Position stimmt mit Bestellung und Lieferung überein.');
  expect(describeLines(line, line).agreement).toBe(
    'Alle 2 Positionen stimmen mit Bestellung und Lieferung überein.',
  );
  expect(describeLines(line, line, unmatchedLine).agreement).toBe(
    '2 weitere Positionen stimmen mit Bestellung und Lieferung überein.',
  );
});

test('an unknown price alone leaves no heading, no agreement and no invented total', () => {
  const data = supplierInvoiceComparisonSchema.parse({
    ...comparisonFixture,
    net_cents: null,
    gross_cents: null,
    taxes: null,
    lines: [
      comparedLine({
        order_price_cents: null,
        findings: ['price_unknown'],
        overcharged_net_cents: null,
        overcharged_gross_cents: null,
      }),
    ],
  });
  const result = describeComparison(data, null);
  expect(result.heading).toBeNull();
  expect(result.agreement).toBeNull();
  expect(result.rows[0]?.findings[0]?.text).toBe('Kein Preis zum Vergleichen');
  expect(data.gross_cents).toBeNull();
});

test('each contributing invoice remains linkable even when it has no number', () => {
  const first = { id: '41270000-0000-4000-8000-000000000009', invoice_number: null };
  const second = { id: '41270000-0000-4000-8000-000000000010', invoice_number: 'R-81' };
  const line = comparedLine({
    invoiced_quantity: null,
    other_invoice_ids: [second.id, first.id],
    findings: ['invoiced_quantity_unknown'],
  });
  const result = describeComparison(
    { ...comparisonFixture, lines: [line], other_invoices: [first, second] },
    null,
  );
  expect(result.rows[0]?.findings[0]?.links).toEqual([
    { prefix: ', zusammen mit ', id: second.id, label: 'R-81' },
    { prefix: ', ', id: first.id, label: 'Rechnung ohne Nummer' },
  ]);
});
