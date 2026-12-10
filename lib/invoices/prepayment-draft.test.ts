import { expect, test } from 'bun:test';
import type { AcceptedScopeSection } from '@/lib/offers/accepted-scope';
import { draftAmounts } from './amounts';
import { prepaymentDraftLines } from './prepayment-draft';
import { prepaymentSkontoOf } from './prepayment-skonto';

test('a deposit combines frozen work lines and adjustments before rounding each VAT rate up', () => {
  const section: AcceptedScopeSection = {
    number: '1',
    title: 'Arbeiten',
    netCents: 0,
    positions: [
      {
        kind: 'free',
        number: '1.1',
        name: 'Montage',
        description: '',
        quantity: '1',
        unit: 'flat_rate',
        unitLabel: 'Pauschale',
        unitPriceCents: 10011,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 10011,
      },
      {
        kind: 'adjustment',
        number: '1.2',
        name: 'Nachlass',
        description: '',
        adjustment: { direction: 'rabatt' },
        amountCents: -12,
        taxSplit: [
          { taxRateBasisPoints: 1900, amountCents: -10 },
          { taxRateBasisPoints: 0, amountCents: -2 },
        ],
      },
    ],
  };
  const change: AcceptedScopeSection = {
    ...section,
    positions: [
      {
        kind: 'adjustment',
        number: '1.1',
        name: 'Zuschlag',
        description: '',
        adjustment: { direction: 'zuschlag' },
        amountCents: 4001,
        taxSplit: [{ taxRateBasisPoints: 700, amountCents: 4001 }],
      },
    ],
  };
  const lines = prepaymentDraftLines(
    [
      {
        offerNumber: 'ANG-2037-012',
        scope: [section],
        changes: [
          { decision: 'released', scope: [change] },
          { decision: 'declined', scope: [change] },
        ],
      },
    ],
    3000,
  );
  expect(
    lines?.map(({ name, taxRateBasisPoints, unitPriceCents }) => [name, taxRateBasisPoints, unitPriceCents]),
  ).toEqual([
    ['Anzahlung 30 % gemäß Angebot ANG-2037-012', 1900, 3001],
    ['Anzahlung 30 % gemäß Angebot ANG-2037-012', 700, 1201],
  ]);
});

test('the drafted deposit reaches the ticked tier under the Schlussrechnung’s exact threshold', () => {
  const chosenTier = { prepaymentShareBasisPoints: 3000, skontoBasisPoints: 300 };
  const workNetCents = 10001 + 4001;
  const lines = prepaymentDraftLines(
    [
      {
        offerNumber: 'ANG-2037-012',
        scope: [
          {
            number: '1',
            title: 'Arbeiten',
            netCents: workNetCents,
            positions: [
              {
                kind: 'adjustment',
                number: '1.1',
                name: 'Zuschlag',
                description: '',
                adjustment: { direction: 'zuschlag' },
                amountCents: workNetCents,
                taxSplit: [
                  { taxRateBasisPoints: 1900, amountCents: 10001 },
                  { taxRateBasisPoints: 700, amountCents: 4001 },
                ],
              },
            ],
          },
        ],
        changes: [],
      },
    ],
    chosenTier.prepaymentShareBasisPoints,
  );
  if (!lines) throw new Error('Deposit lines did not fit in the draft.');
  const amounts = draftAmounts(lines);
  const skonto = prepaymentSkontoOf({
    tiers: [chosenTier],
    conflict: false,
    removed: false,
    workNetCents,
    deductions: lines.map((line, index) => ({
      invoiceId: '98200000-0000-4000-8000-000000000003',
      invoiceNumber: 'AZ-2037-001',
      issueDate: '2037-11-01',
      kind: 'anzahlungsrechnung',
      taxRateBasisPoints: line.taxRateBasisPoints,
      netCents: amounts.lineNetCents[index] ?? 0,
      taxCents: amounts.taxSubtotals[index]?.taxCents ?? 0,
    })),
  });
  expect(skonto.prepaidNetCents).toBe(4202);
  expect(skonto.reached).toEqual(chosenTier);
});
