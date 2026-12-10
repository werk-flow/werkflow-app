import { expect, test } from 'bun:test';
import { stopAfterAnswer, TIMEOUTS_TO_STOP } from './part-stop';

test('a timeout that continues the previous part streak stops the refresh', () => {
  expect(stopAfterAnswer('timeout', TIMEOUTS_TO_STOP - 1)).toEqual({
    timeoutsInARow: TIMEOUTS_TO_STOP,
    stop: 'timeout',
  });
});

test('a timeout below the streak limit counts on without stopping', () => {
  expect(stopAfterAnswer('timeout', 0)).toEqual({ timeoutsInARow: 1, stop: null });
});

test('any other answer ends the timeout streak', () => {
  expect(stopAfterAnswer(null, TIMEOUTS_TO_STOP - 1)).toEqual({ timeoutsInARow: 0, stop: null });
  expect(stopAfterAnswer('not_found', TIMEOUTS_TO_STOP - 1)).toEqual({ timeoutsInARow: 0, stop: null });
});

test('a refused login or a brake stops at once', () => {
  expect(stopAfterAnswer('access_denied', 0).stop).toBe('access_denied');
  expect(stopAfterAnswer('throttled', 0).stop).toBe('throttled');
});
