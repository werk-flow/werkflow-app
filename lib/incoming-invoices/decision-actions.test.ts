import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('only the active office can decide an invoice or change its Skonto day, even for project leads', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/incoming-decision-access.ts')],
    { stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, errors] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  expect(code, errors).toBe(0);
});
