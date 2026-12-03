import { expect, test } from 'bun:test';

import { draftActionOf, issuesInvoices } from './release';

const submission = { at: '2037-11-20T09:00:00+00:00', byName: 'Max Mustermann' };

test('with the setting off every office member issues, as before the setting existed', () => {
  expect(draftActionOf('admin', { required: false, submission: null })).toBe('issue');
  expect(draftActionOf('buero', { required: false, submission: null })).toBe('issue');
  expect(issuesInvoices('buero', false)).toBe(true);
});

test('with the setting on Büro submits and only the Admin issues and cancels', () => {
  expect(draftActionOf('buero', { required: true, submission: null })).toBe('submit');
  expect(draftActionOf('admin', { required: true, submission: null })).toBe('issue');
  expect(issuesInvoices('buero', true)).toBe(false);
  expect(issuesInvoices('admin', true)).toBe(true);
});

test('a waiting draft offers the Admin its release and Büro nothing', () => {
  expect(draftActionOf('admin', { required: true, submission })).toBe('release');
  expect(draftActionOf('buero', { required: true, submission })).toBe('waiting');
});
