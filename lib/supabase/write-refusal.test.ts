import { expect, test } from 'bun:test';
import { isConfirmedWriteRefusal, writeRefusalFor } from './write-refusal';

test('only a raised refusal or a constraint violation confirms that a write function wrote nothing', () => {
  expect(isConfirmedWriteRefusal({ code: 'P0001' })).toBe(true);
  expect(isConfirmedWriteRefusal({ code: '23505' })).toBe(true);
  // A transport failure, a gateway body, a timeout or a lost connection leaves the outcome unknown.
  expect(isConfirmedWriteRefusal({ code: '' })).toBe(false);
  expect(isConfirmedWriteRefusal({})).toBe(false);
  expect(isConfirmedWriteRefusal({ code: '57014' })).toBe(false);
  expect(isConfirmedWriteRefusal({ code: '08006' })).toBe(false);
  expect(isConfirmedWriteRefusal(null)).toBe(false);
});

test('a reused retry key reaches the caller from every module; another unlisted refusal does not', () => {
  const refusal = writeRefusalFor(new Set(['client_archived']));
  expect(refusal({ message: 'client_archived' }, 'save_failed', 'test')).toEqual({
    success: false,
    error: 'client_archived',
  });
  expect(refusal({ message: 'attempt_changed' }, 'save_failed', 'test')).toEqual({
    success: false,
    error: 'attempt_changed',
  });
  expect(refusal({ message: 'leistung_not_found' }, 'save_failed', 'test')).toEqual({
    success: false,
    error: 'save_failed',
  });
});
