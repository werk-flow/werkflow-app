import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The handlers need module mocks for identity, cookies, the database and storage, which would
// leak into other test files; the fixture runs them in its own process.
test('only Admin and Büro attach a signed copy to an Annahme of their own organization’s offer, the server registers its own copy of their upload, and a field worker on the customer’s job gets no signed URL for it', async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      resolve(import.meta.dir, '../testing/fixtures/offer-acceptance-document-boundaries.ts'),
    ],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
