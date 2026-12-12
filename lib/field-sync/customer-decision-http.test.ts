import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test("the phone records the customer's decision and signature once, on the exact revision the customer saw: a later revision, a voided Arbeitsnachweis and an earlier decision are conflicts; another organization, work the caller is not on, another person's draft or signature upload, a revision of another Arbeitsnachweis and a revoked membership are refused; a resend is replayed and other content under its id an idempotency conflict", async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/field-sync-customer-decision-http.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
