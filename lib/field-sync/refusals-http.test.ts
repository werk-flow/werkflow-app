import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('a refused or conflicted phone operation reaches the refusal record once under the caller, a retry, another organization and an actor mismatch never, and a failed record changes no answer', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/field-sync-refusals-http.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
