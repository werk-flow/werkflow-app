import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test.each([
  ['content', 'returns only current customer content, shared evidence and the decision for that revision'],
  ['legacy', 'returns the latest decision when a revision predates the duplicate guard'],
  ['visibility', 'hides internal drafts and reports voiding only for visible revisions'],
  ['scope', 'refuses foreign, missing, wrong-job and project records identically'],
  ['access', 'rechecks identity, membership and assignment for every role on every call'],
  ['failure', 'retries an incomplete comparison instead of returning partial evidence'],
])('field artifact %s: %s', async (scenario) => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/field-artifact-http.ts'), scenario],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
