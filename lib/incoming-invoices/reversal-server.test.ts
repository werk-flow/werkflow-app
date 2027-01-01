import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('only the active office reads and takes back an entry of its own document', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/invoice-reversal-access.ts')],
    { stderr: 'pipe' },
  );
  expect(await child.exited, await new Response(child.stderr).text()).toBe(0);
});
