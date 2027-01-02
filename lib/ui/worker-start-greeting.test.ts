import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('the worker start page renders on the hour only when the greeting or Berlin date changes', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/worker-start-greeting.tsx')],
    {
      stderr: 'pipe',
    },
  );
  const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  expect(code, stderr).toBe(0);
});
