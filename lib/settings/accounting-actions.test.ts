import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The action needs module mocks for identity, cookies and the database, which would leak into other
// test files; the fixture runs it in its own process.
test('only Admin and Büro save their own customer numbers and accounting settings with the loaded version and hidden accounts', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/accounting-settings.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
