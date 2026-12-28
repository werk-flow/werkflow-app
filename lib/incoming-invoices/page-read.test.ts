import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The page needs module mocks for identity, cookies and the database,
// which would leak into other test files; the fixture runs it in its own process.
test('the incoming page checks the office role and ignores foreign organization ids', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/incoming-page-access.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
