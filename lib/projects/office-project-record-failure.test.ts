import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('a failed office project read keeps a safe record frame and retries without changing access or partial results', async () => {
  // Isolate the page's router, identity and database doubles.
  const fixture = resolve(import.meta.dir, '../testing/fixtures/office-project-record-failure.ts');
  const child = Bun.spawn([process.execPath, fixture], { stdout: 'pipe', stderr: 'pipe' });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
