import { expect, test } from 'bun:test';

import { MAX_DEDUCTED_INSTALMENTS, type InvoiceDeductionEntry } from './types';
import { issuedGrossCentsOf, unusualReasonsOf, type UnusualFacts, type UnusualReason } from './unusual';

const invoiceId = '98300000-0000-4000-8000-000000000001';
const customer = { id: '97300000-0000-4000-8000-000000000001', name: 'Erika Musterfrau' };

function line(quantity: string, unitPriceCents = 7200) {
  return {
    name: 'Monteurstunde',
    description: '',
    quantity,
    unit: 'hour',
    unitPriceCents,
    priceQuantity: 1 as const,
    taxRateBasisPoints: 1900 as const,
    netCents: 0,
    source: null,
  };
}

const plain: UnusualFacts = {
  id: invoiceId,
  kind: 'rechnung',
  lines: [line('1.500')],
  deductions: [],
  allowances: [],
  deductibleCount: 0,
  nonDeductibleCount: 0,
  chain: [{ id: invoiceId, invoiceNumber: null, status: 'entwurf', kind: 'rechnung', issueDate: null }],
  client: customer,
  recipient: { ...customer, address: 'Hofweg 1, 10117 Berlin' },
};

// 100,00 € net at 19 % deducted from a Schlussrechnung.
const deduction: InvoiceDeductionEntry = {
  invoiceId: '98300000-0000-4000-8000-000000000002',
  invoiceNumber: 'RE-2037-001',
  issueDate: '2037-10-01',
  kind: 'abschlagsrechnung',
  taxRateBasisPoints: 1900,
  netCents: 10000,
  taxCents: 1900,
};

const cases: Array<[string, Partial<UnusualFacts>, UnusualReason[]]> = [
  ['a plain invoice to its customer', {}, []],
  ['a credit line inside a positive total', { lines: [line('2'), line('-1.000')] }, ['credit_line']],
  ['a credit only', { lines: [line('-0.500')] }, ['negative_total', 'credit_line']],
  [
    'a Schlussrechnung whose deductions exceed its lines',
    { kind: 'schlussrechnung', lines: [line('1')], deductions: [deduction] },
    ['negative_total'],
  ],
  [
    'a Schlussrechnung that deducts everything of its own recipient',
    { kind: 'schlussrechnung', lines: [line('10')], deductions: [deduction] },
    [],
  ],
  [
    'a Schlussrechnung beside instalments to another recipient',
    { kind: 'schlussrechnung', lines: [line('10')], nonDeductibleCount: 2 },
    ['undeducted_instalments'],
  ],
  [
    'an instalment never counts another recipient’s instalments',
    { kind: 'abschlagsrechnung', nonDeductibleCount: 1 },
    [],
  ],
  [
    'the correction of a cancelled invoice',
    {
      chain: [
        {
          id: deduction.invoiceId,
          invoiceNumber: 'RE-2037-002',
          status: 'storniert',
          kind: 'rechnung',
          issueDate: '2037-10-02',
        },
        { id: invoiceId, invoiceNumber: null, status: 'entwurf', kind: 'korrektur', issueDate: null },
      ],
    },
    ['correction'],
  ],
  [
    'an invoice that only another chain entry corrects',
    {
      chain: [
        { id: invoiceId, invoiceNumber: null, status: 'entwurf', kind: 'rechnung', issueDate: null },
        {
          id: deduction.invoiceId,
          invoiceNumber: null,
          status: 'entwurf',
          kind: 'korrektur',
          issueDate: null,
        },
      ],
    },
    [],
  ],
  [
    'a Rechnungsempfänger other than the customer',
    { recipient: { id: deduction.invoiceId, name: 'Hausverwaltung Lindenhof GmbH', address: null } },
    ['other_recipient'],
  ],
];

test.each(cases)('%s', (_label, change, reasons) => {
  expect(unusualReasonsOf({ ...plain, ...change })).toEqual(reasons);
});

test('the queue shows the amount left after Skonto, VAT and the deducted instalment', () => {
  const final = {
    ...plain,
    kind: 'schlussrechnung',
    lines: [line('10')],
    deductions: [{ ...deduction, kind: 'anzahlungsrechnung' }],
    allowances: [{ taxRateBasisPoints: 1900, percentBasisPoints: 200, basisCents: 72000, amountCents: 1440 }],
    deductibleCount: 1,
  } satisfies UnusualFacts;
  expect(issuedGrossCentsOf(final)).toBe(72066);
});

test('the queue flags a final invoice whose total turns negative only after Skonto', () => {
  const final = {
    ...plain,
    kind: 'schlussrechnung',
    lines: [line('1', 10200)],
    deductions: [{ ...deduction, kind: 'anzahlungsrechnung' }],
    allowances: [{ taxRateBasisPoints: 1900, percentBasisPoints: 200, basisCents: 10200, amountCents: 204 }],
    deductibleCount: 1,
  } satisfies UnusualFacts;
  expect(unusualReasonsOf(final)).toEqual(['negative_total']);
});

test('a non-final draft ignores deductions the reader may carry', () => {
  expect(unusualReasonsOf({ ...plain, lines: [line('1')], deductions: [deduction] })).toEqual([]);
});

test('a Schlussrechnung with one more deductible instalment than the reader can return stands out', () => {
  const atLimit = {
    ...plain,
    kind: 'schlussrechnung',
    lines: [line('200')],
    deductions: Array.from({ length: MAX_DEDUCTED_INSTALMENTS }, () => deduction),
    deductibleCount: MAX_DEDUCTED_INSTALMENTS,
  } satisfies UnusualFacts;
  const overflow = { ...atLimit, deductibleCount: MAX_DEDUCTED_INSTALMENTS + 1 };
  expect(unusualReasonsOf(atLimit)).toEqual([]);
  expect(issuedGrossCentsOf(atLimit)).toBe(523600);
  expect(unusualReasonsOf(overflow)).toEqual(['too_many_instalments']);
  expect(issuedGrossCentsOf(overflow)).toBeNull();
});
