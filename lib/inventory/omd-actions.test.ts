import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('the OMD price fetch refuses a field worker and another organization’s ids, and a refused answer changes nothing', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/omd-boundaries.ts')],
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
