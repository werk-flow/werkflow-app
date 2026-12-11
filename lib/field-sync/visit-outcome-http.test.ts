import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('the phone reports a visit of an assigned job as teilweise, nicht möglich or erledigt through the lifecycle core; a resend reports once, other content under its id is an idempotency conflict, an erledigt with failing gates names them and changes nothing, an unassigned or foreign job, a job closed before the report, a teilweise without what is left and a revoked membership are refused, and a job the office closed after the report is office_changed', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/field-sync-visit-outcome-http.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
