import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('contract details refuse employees and foreign numbers and expose a failed read', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/maintenance-contract-boundaries.ts')],
    {
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
