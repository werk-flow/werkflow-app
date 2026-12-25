import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test("a job photo's ticket renews its one key without replacing the bytes, another person's id, a foreign job and a revoked membership get no ticket or state, a revoked or suspended membership registers nothing, a registration before the upload writes nothing, the staged bytes wait out an unknown outcome, and a document id registers once and then answers replayed, also after a deletion", async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/field-sync-photo-upload-http.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
