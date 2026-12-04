import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The handlers need module mocks for identity, cookies and the database, which
// would leak into other test files; the fixture runs them in its own process.
test('only Admin and Büro record and read the Abrechnungsgrundlage of their own organization’s work; the assigned field worker never reaches the database', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/charging-basis-boundaries.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
