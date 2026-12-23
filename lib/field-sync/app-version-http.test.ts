// check:changed scans app/api/field-sync/v1/**/route.{ts,tsx,js,jsx,mjs}
import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('every field sync v1 handler answers an app below the minimum with 426 update_required before anything else, and lets an equal, a newer, an unreadable and an unnamed version through', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/field-sync-app-version-http.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
