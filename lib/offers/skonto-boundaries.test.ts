import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The handlers need module mocks for identity, cookies and the database, which
// would leak into other test files; the fixture runs them in its own process.
test('only Admin and Büro save an offer’s Skonto tiers and read a work’s Skonto terms, in their own organization, never a guessed or malformed tier', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/offer-skonto-boundaries.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
