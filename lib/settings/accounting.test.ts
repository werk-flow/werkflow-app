import { expect, test } from 'bun:test';
import { accountingForm, accountingWrite, accountingFieldErrors } from './accounting';

const empty = {
  version: 0,
  settings: null,
  saved_at: null,
  saved_by_name: null,
  accounts: [],
  invoice_cases: [],
};
const settings = {
  chart: 'SKR04',
  adviser_number: 1001,
  client_number: 1,
  account_length: 4,
  fiscal_year_start_month: 12,
  reversal_style: 'reversed_booking',
  customer_invoices_from: '2026-03-01',
};
const saved = {
  ...empty,
  version: 1,
  settings,
  saved_at: '2026-09-01T22:30:00Z',
  saved_by_name: 'Mara Muster',
};
const account = {
  purpose: 'deposit',
  tax_category: 'Z',
  tax_rate_basis_points: 0,
  account_number: '0010',
  tax_key: '0001',
};
test('no mapping suggests no values and a broken answer is never a blank form', () => {
  const { draft, open } = accountingForm(empty);
  expect(open).toEqual([]);
  expect(
    Object.values(draft)
      .filter((v) => typeof v === 'string')
      .every((v) => v === ''),
  ).toBe(true);
  expect(draft.accounts).toEqual(Array(9).fill({ number: '', key: '' }));
  expect(Object.keys(accountingFieldErrors(draft))).toHaveLength(7);
  expect(() => accountingForm({ ...empty, version: 1 })).toThrow();
  expect(() => accountingForm({ ...saved, accounts: null })).toThrow();
});
test('a change round trips leading zeroes, other purposes, tax cases and other start days', () => {
  const others = [
    { ...account, purpose: 'money', tax_category: null, tax_rate_basis_points: null },
    { ...account, tax_category: 'AE' },
  ];
  const days = {
    customer_payments_from: '2025-03-01',
    supplier_invoices_from: null,
    supplier_payments_from: '2025-02-01',
  };
  const { draft, open } = accountingForm({
    ...saved,
    settings: { ...settings, ...days },
    accounts: [...others, account],
    invoice_cases: [{ purpose: 'progress', tax_category: 'S', tax_rate_basis_points: 700 }],
  });
  expect(open).toEqual([5, 7]);
  expect(accountingFieldErrors(draft)).toEqual({});
  expect(accountingWrite(draft, days, [...others, account])).toEqual({
    settings: { ...settings, ...days },
    accounts: [...others, account],
  });
  draft.accounts[5] = { number: '', key: '' };
  expect(accountingWrite(draft, days, [...others, account]).accounts).toEqual(others);
});
test('a folded account keeps its own error when visible accounts come first', () => {
  const { draft } = accountingForm(saved);
  draft.accounts[5] = { number: '0000', key: '' };
  expect(Object.keys(accountingFieldErrors(draft, [5, 7, 8]))).toEqual(['number-5']);
});
test('a key needs an account, zero is no account and an account must fit the selected length', () => {
  const { draft } = accountingForm(saved);
  draft.accounts[0] = { number: '', key: '12345' };
  draft.accounts[1] = { number: '000', key: '' };
  draft.accounts[2] = { number: '12345', key: '' };
  expect(Object.keys(accountingFieldErrors(draft))).toEqual(['number-0', 'key-0', 'number-1', 'number-2']);
  expect(
    Object.keys(
      accountingFieldErrors({
        ...draft,
        adviser: '1000',
        client: '0',
        length: '9',
        month: '13',
        from: '2026-02-29',
      }),
    ),
  ).toEqual(expect.arrayContaining(['adviser', 'client', 'length', 'month', 'from']));
});
