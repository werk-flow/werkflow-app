// check:changed scans app/api/ki/threads/\[threadId\]/turns/route.ts
// check:changed scans app/api/fotos/foto-pruefen/route.ts
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { AI_PHOTO_CHECK_LIMITS, AI_TURN_LIMITS } from '@/lib/ai/limits';

const route = readFileSync(
  resolve(import.meta.dir, '../../app/api/ki/threads/[threadId]/turns/route.ts'),
  'utf8',
);

test('the turn route lives long enough to save the answer and settle after the turn time is up', () => {
  // The turn's total time, then the last attempt's cost write, the partial save in flight, the final save,
  // the settlement, and the live send in flight with the answer's end, each at its limit.
  const { totalTimeoutMs, costWriteTimeoutMs, answerSaveTimeoutMs, settleTimeoutMs, liveSendTimeoutMs } =
    AI_TURN_LIMITS.chat;
  const longestRunMs =
    totalTimeoutMs + costWriteTimeoutMs + 2 * answerSaveTimeoutMs + settleTimeoutMs + 2 * liveSendTimeoutMs;
  // Next reads `maxDuration` as a literal, so it cannot import the limits.
  const maxDuration = /export const maxDuration = (\d+);/.exec(route)?.[1];
  expect(maxDuration, 'the turn route must declare its maxDuration').toBeDefined();
  expect(longestRunMs).toBeLessThanOrEqual(Number(maxDuration) * 1000);
});

test('the photo check route lives long enough to ledger a check whose time is up', () => {
  const checkRoute = readFileSync(
    resolve(import.meta.dir, '../../app/api/fotos/foto-pruefen/route.ts'),
    'utf8',
  );
  const { totalTimeoutMs, ledgerTimeoutMs } = AI_PHOTO_CHECK_LIMITS;
  // The rest is for the limits before the check, its reservation (3 seconds for the lock) and the save.
  const longestCheckMs = totalTimeoutMs + 2 * ledgerTimeoutMs + 10_000;
  const maxDuration = /export const maxDuration = (\d+);/.exec(checkRoute)?.[1];
  expect(maxDuration, 'the photo check route must declare its maxDuration').toBeDefined();
  expect(longestCheckMs).toBeLessThanOrEqual(Number(maxDuration) * 1000);
});
