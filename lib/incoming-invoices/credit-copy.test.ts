import { expect, test } from 'bun:test';
import { comparisonFixture, comparedLine } from '@/lib/testing/fixtures/supplier-invoice-comparison';
import { creditProposal, creditEffect } from './credit-copy';

test('only a positive server amount or an unresolved finding proposes a credit', () => {
  const lines = [comparedLine({ findings: ['price_higher'] })];
  const comparison = { ...comparisonFixture, lines };
  const propose = (answer: typeof comparison | null) => creditProposal(answer, 148750, 2);
  expect(propose(null)).toBeNull();
  expect(propose(comparison)).toBeNull();
  expect(propose({ ...comparison, gross_cents: -50 })).toBeNull();
  expect(propose({ ...comparison, gross_cents: null })?.title).toBe('1 Abweichung prüfen');
  expect(propose({ ...comparison, gross_cents: 14637 })?.title).toMatch(/146,37.€ zu viel/);
  expect(propose({ ...comparisonFixture, gross_cents: null })).toBeNull();
});

test('an invoice without an amount to pay expects no credit, because the database refuses it', () => {
  const comparison = { ...comparisonFixture, gross_cents: 14637 };
  expect(creditProposal(comparison, 1, 2)).not.toBeNull();
  expect(creditProposal(comparison, 0, 2)).toBeNull();
  expect(creditProposal(comparison, -148750, 2)).toBeNull();
});

test('a comparison of a later revision proposes nothing for the values on screen', () => {
  const lines = [comparedLine({ invoice_version: 3, findings: ['price_higher'] })];
  const comparison = { ...comparisonFixture, lines, gross_cents: 14637 };
  expect(creditProposal(comparison, 148750, 2)).toBeNull();
  // A decision raises the version of the record and keeps its values.
  expect(creditProposal(comparison, 148750, 3)).not.toBeNull();
  expect(creditProposal(comparison, 148750, 4)).not.toBeNull();
});

test('coverage and set-off are distinct when only part of the invoice remains payable', () => {
  expect(
    creditEffect(
      {
        invoice_number: 'N',
        open_cents: 14637,
        covered_cents: 11900,
        set_off_cents: 10000,
        invoice_open_cents: 10000,
      },
      11900,
    ),
  ).toMatch(/27,37.€ bleiben offen.*100,00.€.*19,00.€/);
});
