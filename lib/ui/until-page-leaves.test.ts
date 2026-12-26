import { expect, test } from 'bun:test';
import { untilPageLeaves } from '../../hooks/use-server-action';

// A task that leaves the page ends with `return untilPageLeaves()`, so the
// owner hook keeps its pending count and the control cannot be used a second
// time while the next page loads. Its end, once a kept page is shown again, needs
// a rendered page: tests/ui-contracts/wait-line.spec.ts, "a page shown again".
test('untilPageLeaves does not settle while the page leaves, so the owner hook stays pending', async () => {
  const outcome = await Promise.race([
    untilPageLeaves().then(
      () => 'resolved',
      () => 'rejected',
    ),
    new Promise<string>((resolve) => setImmediate(() => resolve('still pending'))),
  ]);
  expect(outcome).toBe('still pending');
});
