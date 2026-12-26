import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The fixture mocks identity, cookies and the database for the whole module
// graph, so it runs in its own process.
test('a new job, a converted request and a changed team check people and capacity side by side and keep every refusal in its order', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/job-save-waits.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
