import fc from 'fast-check';
import { draftAmounts } from '@/lib/invoices/amounts';
import type { invoiceDraftOf } from '@/lib/invoices/issue-model';
import type { stornoOf } from '@/lib/invoices/cancel-model';
import { INVOICE_KINDS, INVOICE_TAX_RATES, type InvoiceDeductionEntry } from '@/lib/invoices/types';
import {
  draftLineValuesArbitrary,
  invoiceLineSourceArbitrary,
  invoiceTermsArbitrary,
  roundHalfAwayFromZero,
} from './invoice-arbitraries';

/** Frozen VAT rows of issued instalments, including negative corrections and zero amounts. */
const deductionsArbitrary: fc.Arbitrary<InvoiceDeductionEntry[]> = fc
  .array(
    fc.record({
      kind: fc.constantFrom('anzahlungsrechnung' as const, 'abschlagsrechnung' as const),
      nets: fc.tuple(...INVOICE_TAX_RATES.map(() => fc.integer({ min: -100_000_000, max: 100_000_000 }))),
    }),
    { maxLength: 6 },
  )
  .map((instalments) =>
    instalments.flatMap(({ kind, nets }, index) =>
      INVOICE_TAX_RATES.map((taxRateBasisPoints, rateIndex) => {
        const netCents = nets[rateIndex];
        if (netCents === undefined) throw new Error('an instalment has a net for each rate');
        return {
          invoiceId: `instalment-${index}`,
          invoiceNumber: `RE-2037-${index + 10}`,
          issueDate: '2037-11-01',
          kind,
          taxRateBasisPoints,
          netCents,
          taxCents: Number(
            roundHalfAwayFromZero(BigInt(netCents) * BigInt(taxRateBasisPoints), BigInt(10_000)),
          ),
        };
      }),
    ),
  );

const storedLineArbitrary = fc
  .tuple(
    draftLineValuesArbitrary(fc.bigInt({ min: BigInt(-50_000), max: BigInt(500_000) })),
    invoiceLineSourceArbitrary,
  )
  .map(([line, source]) => ({ ...line, source }));

type IssuedFacts = Parameters<typeof stornoOf>[0] &
  Parameters<typeof invoiceDraftOf>[0] & { status: 'ausgestellt' | 'storniert' };

/** Issued customer invoices of every kind, with their amounts and any final deductions frozen. */
export const issuedInvoiceArbitrary: fc.Arbitrary<IssuedFacts> = fc
  .record({
    terms: invoiceTermsArbitrary.filter((terms) => terms.serviceStart !== null),
    kind: fc.constantFrom(...INVOICE_KINDS),
    lines: fc.array(storedLineArbitrary, { minLength: 1, maxLength: 40 }),
    deductions: deductionsArbitrary,
    status: fc.constantFrom('ausgestellt' as const, 'storniert' as const),
  })
  .map(({ terms, lines, kind, deductions: drawn, status }) => {
    const deductions = kind === 'schlussrechnung' ? drawn : [];
    const amounts = draftAmounts(lines, deductions);
    return {
      ...terms,
      kind,
      status,
      id: '98300000-0000-4000-8000-000000000001',
      invoiceNumber: 'RE-2037-001',
      issueDate: '2037-11-20',
      lines: lines.map((line, index) => {
        const netCents = amounts.lineNetCents[index];
        if (netCents === undefined) throw new Error('each issued line has its amount');
        return { ...line, netCents };
      }),
      ...amounts.totals,
      cancels: null,
      cancellationReason: null,
      deductions,
      allowances: [],
    };
  });
