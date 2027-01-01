import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('office job failures retain a safe identity and a route retry while refused jobs and field workers keep their own paths', async () => {
  // Isolate the page world's identity, database and router doubles.
  const fixture = resolve(import.meta.dir, '../testing/fixtures/office-job-record-failure.ts');
  const child = Bun.spawn([process.execPath, fixture], { stdout: 'pipe', stderr: 'pipe' });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
