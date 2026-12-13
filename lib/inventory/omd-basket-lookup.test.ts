import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('the basket lookup refuses a field worker, another organization’s and a closed basket, and asks only for the stored lines nothing matches', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/ids-basket-omd-boundaries.ts')],
    {
      cwd: resolve(import.meta.dir, '../..'),
      // The OMD client reaches the loopback stand-in only under NODE_ENV=test.
      env: { ...process.env, NODE_ENV: 'test' },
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
