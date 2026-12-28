import { expect, test } from 'bun:test';
import { comparisonFixture, comparedLine } from '@/lib/testing/fixtures/supplier-invoice-comparison';
import { creditProposal, creditEffect } from './credit-copy';

test('only a positive server amount or an unresolved finding proposes a credit', () => {
  const lines = [comparedLine({ findings: ['price_higher'] })];
  const comparison = { ...comparisonFixture, lines };
  expect(creditProposal(null)).toBeNull();
  expect(creditProposal(comparison)).toBeNull();
  expect(creditProposal({ ...comparison, gross_cents: -50 })).toBeNull();
  expect(creditProposal({ ...comparison, gross_cents: null })?.title).toBe('1 Abweichung prüfen');
  expect(creditProposal({ ...comparison, gross_cents: 14637 })?.title).toMatch(/146,37.€ zu viel/);
  expect(creditProposal({ ...comparisonFixture, gross_cents: null })).toBeNull();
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
