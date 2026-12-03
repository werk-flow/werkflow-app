import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The handlers need module mocks for identity, cookies and the database, which
// would leak into other test files; the fixture runs them in its own process.
test('only Admin and Büro draft an invoice from their own organization’s billing step, with its free billable positions at their frozen values; the billed reader lists issued invoices only', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/invoice-from-step-boundaries.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
