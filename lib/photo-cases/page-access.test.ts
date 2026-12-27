import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The page needs module mocks for identity, cookies, navigation and the
// database, which would leak into other test files; the fixture runs it in its own process.
test('the page answers only Admin and Büro of a released organization, and shows one without the release nothing', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/automationen-page-access.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
