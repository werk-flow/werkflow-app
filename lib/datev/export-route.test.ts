import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The handler needs module mocks for identity, cookies and the database, which would leak into other
// test files; the fixture runs it in its own process.
test('only Admin and Büro download the files of a batch of their own organization, the same bytes each time', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/accounting-export-route.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
