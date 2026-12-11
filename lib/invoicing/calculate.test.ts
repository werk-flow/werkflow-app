import { describe, expect, test } from 'bun:test';

import { calculateInvoice, taxCentsOf } from './calculate';
import {
  EXEMPT_INVOICE,
  FINAL_INVOICE,
  FINAL_INVOICE_WITH_SKONTO,
  FINAL_STORNO_WITH_SKONTO,
  MIXED_RATE_INVOICE,
  REFERENCE_INVOICES,
  STANDARD_RATE_INVOICE,
  STORNO_INVOICE,
} from './fixtures/reference-invoices';
import type { CalculatedInvoice, InvoiceDraft } from './model';

// The arithmetic of the invoice core: each line rounded once (lib/inventory's
// line rule), VAT per category and rate on the sum of that rate's lines
// (EN 16931 BR-CO), never per line.
const [firstStandardLine] = STANDARD_RATE_INVOICE.lines;
if (!firstStandardLine) throw new Error('fixture without lines');

/** A deduction of `basisCents` net and `taxCents` VAT at 19 %, as an instalment was issued. */
const deducted = (number: string, basisCents: number, taxCents: number) => ({
  invoice: { number, issueDate: '2026-10-01' },
  name: `Abzug Abschlagsrechnung ${number}`,
  amounts: [{ tax: { category: 'S' as const, rateBasisPoints: 1900 }, basisCents, taxCents }],
});

const CASES: ReadonlyArray<{
  case: string;
  draft: InvoiceDraft;
  lineNetCents: number[];
  taxSubtotals: Array<{ rate: number | null; basisCents: number; taxCents: number }>;
  totals: CalculatedInvoice['totals'];
}> = [
  {
    case: 'a three-decimal quantity, a price per 100 and a negative line at 19 %',
    draft: STANDARD_RATE_INVOICE,
    // 2 × 24,50; 3,25 h × 68,00; 12,125 m × 12,34 € per 100 m = 1,4962 → 1,50; −35,00
    lineNetCents: [4900, 22100, 150, -3500],
    taxSubtotals: [{ rate: 1900, basisCents: 23650, taxCents: 4494 }],
    totals: {
      lineNetCents: 23650,
      allowanceCents: 0,
      taxBasisCents: 23650,
      taxCents: 4494,
      grossCents: 28144,
      paidCents: 0,
      dueCents: 28144,
    },
  },
  {
    case: 'two tax rates, each taxed on its own sum',
    draft: MIXED_RATE_INVOICE,
    lineNetCents: [18900, 3990, 396],
    taxSubtotals: [
      // 19 % of 192,96 = 36,6624 → 36,66
      { rate: 1900, basisCents: 19296, taxCents: 3666 },
      // 7 % of 39,90 = 2,793 → 2,79
      { rate: 700, basisCents: 3990, taxCents: 279 },
    ],
    totals: {
      lineNetCents: 23286,
      allowanceCents: 0,
      taxBasisCents: 23286,
      taxCents: 3945,
      grossCents: 27231,
      paidCents: 0,
      dueCents: 27231,
    },
  },
  {
    case: 'a § 19 UStG exemption carries no VAT',
    draft: EXEMPT_INVOICE,
    lineNetCents: [8250],
    taxSubtotals: [{ rate: null, basisCents: 8250, taxCents: 0 }],
    totals: {
      lineNetCents: 8250,
      allowanceCents: 0,
      taxBasisCents: 8250,
      taxCents: 0,
      grossCents: 8250,
      paidCents: 0,
      dueCents: 8250,
    },
  },
  {
    case: 'a Storno negates every amount, rounding half away from zero',
    draft: STORNO_INVOICE,
    lineNetCents: [-18900, -3990, -396],
    taxSubtotals: [
      { rate: 1900, basisCents: -19296, taxCents: -3666 },
      { rate: 700, basisCents: -3990, taxCents: -279 },
    ],
    totals: {
      lineNetCents: -23286,
      allowanceCents: 0,
      taxBasisCents: -23286,
      taxCents: -3945,
      grossCents: -27231,
      paidCents: 0,
      dueCents: -27231,
    },
  },
  {
    case: 'a credit whose tax rounds to nothing owes 0, never -0',
    // −0,02 € at 19 % = −0,0038 € → 0
    draft: { ...STANDARD_RATE_INVOICE, lines: [{ ...firstStandardLine, quantity: '1', unitPriceCents: -2 }] },
    lineNetCents: [-2],
    taxSubtotals: [{ rate: 1900, basisCents: -2, taxCents: 0 }],
    totals: {
      lineNetCents: -2,
      allowanceCents: 0,
      taxBasisCents: -2,
      taxCents: 0,
      grossCents: -2,
      paidCents: 0,
      dueCents: -2,
    },
  },
  {
    case: 'a Schlussrechnung deducts each instalment per rate with its VAT as issued, the 7 % fully',
    draft: FINAL_INVOICE,
    // The work's four lines, then the Anzahlung at 19 % and the Abschlag at 19 % and 7 %.
    lineNetCents: [4800000, 123457, 416500, 3990, -960000, -1529000, -3990],
    taxSubtotals: [
      // 19 % of 53.399,57 = 10.145,92; less 1.824,00 and 2.905,10
      { rate: 1900, basisCents: 2850957, taxCents: 541682 },
      // 7 % of 39,90 = 2,79; less the Abschlag's 2,79
      { rate: 700, basisCents: 0, taxCents: 0 },
    ],
    totals: {
      lineNetCents: 2850957,
      allowanceCents: 0,
      taxBasisCents: 2850957,
      taxCents: 541682,
      grossCents: 3392639,
      paidCents: 0,
      dueCents: 3392639,
    },
  },
  {
    case: 'a remainder keeps the cent the instalments rounded away: 1 ct VAT on 1 ct net',
    // 19 % of 10,03 = 1,9057 → 1,91; each 5,01 Abschlag 0,9519 → 0,95; left 0,01, whose own 19 % rounds to 0
    draft: {
      ...STANDARD_RATE_INVOICE,
      lines: [{ ...firstStandardLine, quantity: '1', unitPriceCents: 1003 }],
      deductions: [deducted('RE-1', 501, 95), deducted('RE-2', 501, 95)],
    },
    lineNetCents: [1003, -501, -501],
    taxSubtotals: [{ rate: 1900, basisCents: 1, taxCents: 1 }],
    totals: {
      lineNetCents: 1,
      allowanceCents: 0,
      taxBasisCents: 1,
      taxCents: 1,
      grossCents: 2,
      paidCents: 0,
      dueCents: 2,
    },
  },
  {
    case: 'a Skonto für Anzahlung comes off each rate of the whole work before the deductions, rounded once per rate',
    draft: FINAL_INVOICE_WITH_SKONTO,
    lineNetCents: [4800000, 123457, 416500, 3990, -960000, -1529000, -3990],
    taxSubtotals: [
      // 2 % of 53.399,57 = 1.067,9914 → 1.067,99; 19 % of 52.331,58 = 9.943,0002 → 9.943,00; less 1.824,00 and 2.905,10
      { rate: 1900, basisCents: 2744158, taxCents: 521390 },
      // 2 % of 39,90 = 0,798 → 0,80; 7 % of 39,10 = 2,737 → 2,74; less the Abschlag's 2,79
      { rate: 700, basisCents: -80, taxCents: -5 },
    ],
    totals: {
      lineNetCents: 2850957,
      allowanceCents: 106879,
      taxBasisCents: 2744078,
      taxCents: 521385,
      grossCents: 3265463,
      paidCents: 0,
      dueCents: 3265463,
    },
  },
  {
    case: 'the Stornorechnung of a Schlussrechnung with Skonto negates the allowances with the lines',
    draft: FINAL_STORNO_WITH_SKONTO,
    lineNetCents: [-4800000, -123457, -416500, -3990, 960000, 1529000, 3990],
    taxSubtotals: [
      { rate: 1900, basisCents: -2744158, taxCents: -521390 },
      { rate: 700, basisCents: 80, taxCents: 5 },
    ],
    totals: {
      lineNetCents: -2850957,
      allowanceCents: -106879,
      taxBasisCents: -2744078,
      taxCents: -521385,
      grossCents: -3265463,
      paidCents: 0,
      dueCents: -3265463,
    },
  },
  {
    case: 'a Schlussrechnung whose instalments exceed the work owes a negative remainder',
    draft: {
      ...STANDARD_RATE_INVOICE,
      lines: [{ ...firstStandardLine, quantity: '1', unitPriceCents: 10000 }],
      deductions: [deducted('RE-1', 15000, 2850)],
    },
    lineNetCents: [10000, -15000],
    taxSubtotals: [{ rate: 1900, basisCents: -5000, taxCents: -950 }],
    totals: {
      lineNetCents: -5000,
      allowanceCents: 0,
      taxBasisCents: -5000,
      taxCents: -950,
      grossCents: -5950,
      paidCents: 0,
      dueCents: -5950,
    },
  },
];

const rateOf = (tax: CalculatedInvoice['taxSubtotals'][number]['tax']) =>
  tax.category === 'S' ? tax.rateBasisPoints : null;

describe('calculateInvoice', () => {
  for (const entry of CASES) {
    test(entry.case, () => {
      const invoice = calculateInvoice(entry.draft);
      expect(invoice.lines.map((line) => line.netCents)).toEqual(entry.lineNetCents);
      expect(
        invoice.taxSubtotals.map((row) => ({
          rate: rateOf(row.tax),
          basisCents: row.basisCents,
          taxCents: row.taxCents,
        })),
      ).toEqual(entry.taxSubtotals);
      expect(invoice.totals).toEqual(entry.totals);
      // toEqual may not tell -0 from 0; an XML amount of „-0.00“ would.
      for (const row of invoice.taxSubtotals) expect(Object.is(row.taxCents, -0)).toBe(false);
    });
  }

  test('VAT is computed on the sum of a rate, never per line: three lines of 0,03 € at 19 % owe 0,02 €', () => {
    const [, , seal] = MIXED_RATE_INVOICE.lines;
    if (!seal) throw new Error('fixture without a third line');
    const invoice = calculateInvoice({
      ...MIXED_RATE_INVOICE,
      lines: ['1', '2', '3'].map((id) => ({ ...seal, id, quantity: '1', unitPriceCents: 3 })),
    });
    // Per line 0,57 ct would round to 1 ct each, 3 ct in all; on the sum 9 ct × 19 % = 1,71 → 2 ct.
    expect(invoice.taxSubtotals[0]?.taxCents).toBe(2);
  });

  test.each([
    {
      quantity: '1',
      lineNetCents: 3_000_000_000_000,
      taxCents: 570_000_000_000,
      grossCents: 3_570_000_000_000,
    },
    {
      quantity: '-1',
      lineNetCents: -3_000_000_000_000,
      taxCents: -570_000_000_000,
      grossCents: -3_570_000_000_000,
    },
  ])(
    'three lines at the per-line limit total $grossCents cents including VAT',
    ({ quantity, lineNetCents, taxCents, grossCents }) => {
      const invoice = calculateInvoice({
        ...STANDARD_RATE_INVOICE,
        lines: ['1', '2', '3'].map((id) => ({
          ...firstStandardLine,
          id,
          quantity,
          unitPriceCents: 1_000_000_000_000,
        })),
      });
      expect(invoice.taxSubtotals).toEqual([
        { tax: firstStandardLine.tax, basisCents: lineNetCents, taxCents },
      ]);
      expect(invoice.totals).toMatchObject({ lineNetCents, taxCents, grossCents });
    },
  );

  test('the due date is the Zahlungsziel after the invoice date', () => {
    expect(calculateInvoice(STANDARD_RATE_INVOICE).dueDate).toBe('2026-11-28');
  });

  test('every reference invoice satisfies BR-CO-10 to BR-CO-16 in cents', () => {
    for (const draft of Object.values(REFERENCE_INVOICES)) {
      const invoice = calculateInvoice(draft);
      const lineSum = invoice.lines.reduce((sum, line) => sum + line.netCents, 0);
      const taxSum = invoice.taxSubtotals.reduce((sum, row) => sum + row.taxCents, 0);
      const basisSum = invoice.taxSubtotals.reduce((sum, row) => sum + row.basisCents, 0);
      const allowanceSum = invoice.allowances.reduce((sum, row) => sum + row.amountCents, 0);
      expect(invoice.totals.lineNetCents).toBe(lineSum); // BR-CO-10
      expect(invoice.totals.allowanceCents).toBe(allowanceSum); // BR-CO-11
      expect(invoice.totals.taxBasisCents).toBe(lineSum - allowanceSum); // BR-CO-13
      expect(invoice.totals.taxCents).toBe(taxSum); // BR-CO-14
      expect(basisSum).toBe(lineSum - allowanceSum); // BR-CO-18 with BR-CO-13
      expect(invoice.totals.grossCents).toBe(lineSum - allowanceSum + taxSum); // BR-CO-15, BR-CO-16
    }
  });

  test('an exemption with two different reasons is refused, because one breakdown row holds one reason', () => {
    const [first] = EXEMPT_INVOICE.lines;
    if (!first) throw new Error('fixture without lines');
    expect(() =>
      calculateInvoice({
        ...EXEMPT_INVOICE,
        lines: [first, { ...first, id: '2', tax: { category: 'E', exemptionReason: 'Anderer Grund' } }],
      }),
    ).toThrow(RangeError);
  });

  test('a sum that leaves the safe integer range is refused, so no cent is lost between lines', () => {
    const [first] = MIXED_RATE_INVOICE.lines;
    if (!first) throw new Error('fixture without lines');
    // Each line is exact; their sum is not representable as an integer number of cents.
    // A zero rate owes no tax, so only the sums overflow.
    const huge = {
      ...first,
      quantity: '1',
      unitPriceCents: Number.MAX_SAFE_INTEGER - 1,
      priceQuantity: 1 as const,
      tax: { category: 'Z' as const },
    };
    expect(() => calculateInvoice({ ...MIXED_RATE_INVOICE, lines: [huge, { ...huge, id: '2' }] })).toThrow(
      RangeError,
    );
  });

  test('a gross that leaves the safe integer range is refused although its net and tax fit', () => {
    const [first] = MIXED_RATE_INVOICE.lines;
    if (!first) throw new Error('fixture without lines');
    // The net sum stays 5 cents below the limit; the taxed line's 19 cents of VAT pass it.
    const line = { ...first, quantity: '1', priceQuantity: 1 as const };
    const zeroRated = {
      ...line,
      unitPriceCents: Number.MAX_SAFE_INTEGER - 105,
      tax: { category: 'Z' as const },
    };
    const taxed = {
      ...line,
      id: '2',
      unitPriceCents: 100,
      tax: { category: 'S' as const, rateBasisPoints: 1900 },
    };
    expect(() => calculateInvoice({ ...MIXED_RATE_INVOICE, lines: [zeroRated, taxed] })).toThrow(RangeError);
  });

  test('the rounded VAT can reach the safe integer limit but cannot exceed it', () => {
    expect(taxCentsOf(Number.MAX_SAFE_INTEGER, 10000)).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => taxCentsOf(Number.MAX_SAFE_INTEGER, 10001)).toThrow(RangeError);
  });

  test('a paid amount leaves the gross minus it due (BR-CO-16)', () => {
    const invoice = calculateInvoice({ ...EXEMPT_INVOICE, payee: null, paidCents: 3000 });
    expect(invoice.totals).toMatchObject({ grossCents: 8250, paidCents: 3000, dueCents: 5250 });
  });

  test('a paid amount above the gross, below zero or in fractions of a cent is refused', () => {
    for (const paidCents of [8251, -1, 0.5]) {
      expect(() => calculateInvoice({ ...EXEMPT_INVOICE, paidCents })).toThrow(RangeError);
    }
  });

  test("a payee is the credit transfer of E2c's drafts; a draft with both a payee and a payment is refused", () => {
    expect(calculateInvoice(EXEMPT_INVOICE).payment).toEqual({
      kind: 'credit-transfer',
      payee: { iban: 'DE00111111111111111111', bic: null, accountName: 'Erika Musterfrau' },
    });
    expect(() =>
      // @ts-expect-error -- Tier 1 probe: a draft names a payee or a payment, never both; the guard holds at run time too.
      calculateInvoice({ ...EXEMPT_INVOICE, payment: { kind: 'card', lastFour: '4242' } }),
    ).toThrow(RangeError);
  });

  test('an allowance is taken off each rate with a net and gives its row and amount, none on a rate without', () => {
    const invoice = calculateInvoice(FINAL_INVOICE_WITH_SKONTO);
    expect(
      invoice.allowances.map(({ tax, basisCents, amountCents }) => ({ tax, basisCents, amountCents })),
    ).toEqual([
      { tax: { category: 'S', rateBasisPoints: 1900 }, basisCents: 5339957, amountCents: 106799 },
      { tax: { category: 'S', rateBasisPoints: 700 }, basisCents: 3990, amountCents: 80 },
    ]);
    // A line at 7 % that cancels out leaves no row to discount.
    const [first, second] = MIXED_RATE_INVOICE.lines;
    if (!first || !second) throw new Error('fixture without lines');
    const cancelled = calculateInvoice({
      ...MIXED_RATE_INVOICE,
      lines: [first, second, { ...second, id: '3', quantity: `-${second.quantity}` }],
      allowance: { percentBasisPoints: 500, reasonCode: '95', reason: 'Skonto für Anzahlung' },
    });
    expect(cancelled.allowances.map((row) => row.tax)).toEqual([first.tax]);
  });

  test('a large allowance rounds half away from zero and reduces the taxable basis', () => {
    const [first] = MIXED_RATE_INVOICE.lines;
    if (!first) throw new Error('fixture without lines');
    const invoice = calculateInvoice({
      ...MIXED_RATE_INVOICE,
      lines: [{ ...first, quantity: '1', unitPriceCents: 1_000_000_000_001 }],
      allowance: { percentBasisPoints: 5000, reasonCode: '95', reason: 'Skonto für Anzahlung' },
    });
    expect(invoice.totals).toMatchObject({
      allowanceCents: 500_000_000_001,
      taxBasisCents: 500_000_000_000,
      taxCents: 95_000_000_000,
      grossCents: 595_000_000_000,
    });
  });

  test('an allowance outside 0,01 to 100 % is refused', () => {
    for (const percentBasisPoints of [0, 10001, 1.5]) {
      expect(() =>
        calculateInvoice({
          ...MIXED_RATE_INVOICE,
          allowance: { percentBasisPoints, reasonCode: '95', reason: 'Skonto für Anzahlung' },
        }),
      ).toThrow(RangeError);
    }
  });

  test('an invoice without lines is refused', () => {
    expect(() => calculateInvoice({ ...MIXED_RATE_INVOICE, lines: [] })).toThrow(RangeError);
  });
});
