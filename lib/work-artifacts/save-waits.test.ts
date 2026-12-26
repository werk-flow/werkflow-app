import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The fixture needs module mocks for identity, cookies and the database, which
// would leak into other test files; it runs in its own process.
test('a saved Arbeitsnachweis waits at most five times after the identity check and is authorized before and after the write', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/work-artifact-save-waits.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
