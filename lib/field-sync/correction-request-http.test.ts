import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test("the phone files a Zeitkorrektur of the caller's own time only, through the web's core: another person's time, a reassignment, a foreign organization, a revoked membership and a closed period are refused, a resend files nothing twice and other content under its id is an idempotency conflict", async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/field-sync-correction-request-http.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
