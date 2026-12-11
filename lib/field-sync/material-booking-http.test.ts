import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test("the phone takes, uses and returns material on a job's line through the web's core, also on a line id it made for an unplanned article; a resend books once, other content under its id is an idempotency conflict, an unassigned job, a project's own line, a foreign line or organization and a revoked membership are refused, and a removed line, a changed unit or more than was taken or is in stock is a conflict that leaves the server as it was", async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/field-sync-material-booking-http.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
