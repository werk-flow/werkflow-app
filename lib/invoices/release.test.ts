import { expect, test } from 'bun:test';

import { issuesInvoices } from './release';

test('with the setting off every office member issues, as before the setting existed', () => {
  expect(issuesInvoices('admin', false)).toBe(true);
  expect(issuesInvoices('buero', false)).toBe(true);
});

test('with the setting on Büro submits and only the Admin issues and cancels', () => {
  expect(issuesInvoices('buero', true)).toBe(false);
  expect(issuesInvoices('admin', true)).toBe(true);
});
