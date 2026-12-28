import { resolve } from 'node:path';
import { expect, test } from 'bun:test';

test('only the office can open an invoice and its original in the active company', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/incoming-record-access.ts')],
    {
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );
  const [code, errors] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  expect(code, errors).toBe(0);
});
