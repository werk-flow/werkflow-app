import { expect, test } from 'bun:test';
import { fetchInGroups, stopAfterAnswer, TIMEOUTS_TO_STOP } from './part-stop';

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

/** A part over a stand-in wholesaler that times out on the numbers starting with „slow“. */
async function part(numbers: string[], timeoutsBefore: number) {
  const asked: string[] = [];
  const result = await fetchInGroups(numbers, timeoutsBefore, async (articleNumber) => {
    asked.push(articleNumber);
    return articleNumber.startsWith('slow')
      ? ({ success: false, error: 'timeout' } as const)
      : ({ success: true } as const);
  });
  return { ...result, asked };
}

test('a part that ends on two timeouts hands the streak on, and the next part stops at its first timeout', async () => {
  const first = await part(['NR-1', 'NR-2', 'slow-3', 'slow-4'], 0);
  expect(first).toMatchObject({ stopped: null, timeoutsInARow: 2 });

  const second = await part(
    ['slow-5', 'NR-6', 'NR-7', 'NR-8', 'NR-9', 'NR-10', 'NR-11', 'NR-12'],
    first.timeoutsInARow,
  );
  expect(second.stopped).toBe('timeout');
  // The group with the stop is answered in full; no later group is asked.
  expect(second.asked).toEqual(['slow-5', 'NR-6', 'NR-7', 'NR-8']);
  expect(second.answers.map((entry) => entry.articleNumber)).toEqual(['slow-5', 'NR-6', 'NR-7', 'NR-8']);
});

test('without a handed-on streak the same part does not stop', async () => {
  const fresh = await part(['slow-5', 'NR-6', 'NR-7', 'NR-8', 'NR-9'], 0);
  expect(fresh).toMatchObject({ stopped: null, timeoutsInARow: 0 });
  expect(fresh.asked).toHaveLength(5);
});
