import { expect, test } from 'bun:test';
import { remainingAfterApproval } from './approval-preview';

const request = { id: 'one', employeeRecordId: 'person', startDate: '2027-01-08', endDate: '2027-01-11' };
const balance = { year: 2027, entitlementDays: 27, takenDays: 24, pendingDays: 2, remainingDays: 3 };
const item = { request, balance, totalDays: 2, hasEntitlement: true };
const other = { ...request, id: 'two' };

test('only the days of this decision reduce the remaining balance, including half days and overdrafts', () => {
  expect(remainingAfterApproval(item, [item])).toBe(1);
  expect(remainingAfterApproval({ ...item, totalDays: 0.5 }, [item])).toBe(2.5);
  expect(remainingAfterApproval({ ...item, totalDays: 3 }, [item])).toBe(0);
  expect(remainingAfterApproval({ ...item, totalDays: 3.5 }, [item])).toBe(-0.5);
});

test('a missing entitlement or balance makes no promise, a recorded zero still counts', () => {
  expect(remainingAfterApproval({ ...item, hasEntitlement: false }, [item])).toBeNull();
  expect(remainingAfterApproval({ ...item, balance: null }, [item])).toBeNull();
  for (const change of [{ entitlementDays: null }, { remainingDays: null }]) {
    expect(remainingAfterApproval({ ...item, balance: { ...balance, ...change } }, [item])).toBeNull();
  }
  const zero = { ...balance, entitlementDays: 0, takenDays: 0, remainingDays: 0 };
  expect(remainingAfterApproval({ ...item, balance: zero }, [item])).toBe(-2);
});

test('the whole request must fall in the balance year', () => {
  const crossing = { ...item, request: { ...request, endDate: '2028-01-01' } };
  expect(remainingAfterApproval(crossing, [crossing])).toBeNull();
  expect(remainingAfterApproval({ ...item, balance: { ...balance, year: 2028 } }, [item])).toBeNull();
});

test('another open request for this person touching even one day of the year hides the preview', () => {
  for (const dates of [
    { startDate: '2027-04-01', endDate: '2027-04-04' },
    { startDate: '2026-12-30', endDate: '2027-01-01' },
    { startDate: '2027-12-31', endDate: '2028-01-04' },
  ]) {
    expect(remainingAfterApproval(item, [item, { request: { ...other, ...dates } }])).toBeNull();
  }
});

test('another person or another year leaves the preview intact', () => {
  const colleague = { request: { ...other, employeeRecordId: 'colleague' } };
  const later = { request: { ...other, startDate: '2028-01-01', endDate: '2028-01-02' } };
  expect(remainingAfterApproval(item, [item, colleague, later])).toBe(1);
});
