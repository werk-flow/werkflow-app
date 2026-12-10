import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test.each([
  ['recent', 'recent material contains only the caller’s active articles in the window and reports overflow'],
  ['precision', 'recent material keeps the newer article when bookings share the last millisecond'],
  ['search', 'material search pages through every active match of the caller’s organization'],
  [
    'permissions',
    'material reads omit purchasePriceCents, salePriceCents and cost fields and reject foreign or revoked access',
  ],
])('%s: %s', async (scenario) => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/field-material-http.ts'), scenario],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
