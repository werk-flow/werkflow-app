import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('only active office members compare and link invoices to orders of their own supplier', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/invoice-comparison-access.ts')],
    { stderr: 'pipe' },
  );
  expect(await child.exited, await new Response(child.stderr).text()).toBe(0);
});
