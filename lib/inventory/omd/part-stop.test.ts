import { expect, test } from 'bun:test';
import type { OmdFailureCode } from './product';
import { fetchInGroups, TIMEOUTS_TO_STOP } from './part-stop';

/** A part over a stand-in wholesaler that answers each number with the code `codes` names, or a price. */
async function part(numbers: string[], timeoutsBefore: number, codes: Record<string, OmdFailureCode> = {}) {
  const asked: string[] = [];
  const result = await fetchInGroups(numbers, timeoutsBefore, async (articleNumber) => {
    asked.push(articleNumber);
    const error = codes[articleNumber] ?? (articleNumber.startsWith('slow') ? 'timeout' : undefined);
    return error ? { success: false, error } : { success: true };
  });
  return { ...result, asked };
}

test('a part that ends on two timeouts hands the streak on, and the next part stops at its first timeout', async () => {
  const first = await part(['NR-1', 'NR-2', 'slow-3', 'slow-4'], 0);
  expect(first).toMatchObject({ stopped: null, timeoutsInARow: TIMEOUTS_TO_STOP - 1 });

  const second = await part(
    ['slow-5', 'NR-6', 'NR-7', 'NR-8', 'NR-9', 'NR-10', 'NR-11', 'NR-12'],
    first.timeoutsInARow,
  );
  expect(second.stopped).toBe('timeout');
  // The group with the stop is answered in full; no later group is asked.
  expect(second.asked).toEqual(['slow-5', 'NR-6', 'NR-7', 'NR-8']);
  expect(second.answers.map((entry) => entry.articleNumber)).toEqual(['slow-5', 'NR-6', 'NR-7', 'NR-8']);
});

test('without a handed-on streak the same part does not stop, and an answer ends the streak', async () => {
  const fresh = await part(['slow-5', 'NR-6', 'NR-7', 'NR-8', 'NR-9'], 0);
  expect(fresh).toMatchObject({ stopped: null, timeoutsInARow: 0 });
  expect(fresh.asked).toHaveLength(5);
});

test('a refused login or a brake stops after its group and keeps the refused answer', async () => {
  for (const code of ['access_denied', 'throttled'] as const) {
    const braked = await part(['NR-1', 'NR-2', 'NR-3', 'NR-4', 'NR-5'], 0, { 'NR-2': code });
    expect(braked.stopped).toBe(code);
    expect(braked.asked).toEqual(['NR-1', 'NR-2', 'NR-3', 'NR-4']);
    expect(braked.answers.map((entry) => entry.articleNumber)).toContain('NR-2');
  }
});

test('a refused login outranks a brake earlier in its group', async () => {
  const both = await part(['NR-1', 'NR-2', 'NR-3'], 0, { 'NR-1': 'throttled', 'NR-2': 'access_denied' });
  expect(both.stopped).toBe('access_denied');
});
