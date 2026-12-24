import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The fixture mocks identity, cookies and the database for the whole module
// graph, so it runs in its own process.
test('the calendar reads ask for the memberships once, run their chains side by side and fail with any failed read', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/calendar-read-waits.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
