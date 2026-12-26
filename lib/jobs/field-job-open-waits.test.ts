import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// Only a React server render shares the page's reads, so the fixture renders in its own process
// under React's server condition; its module mocks would leak into other test files too.
test('opening a job in the field waits four times after the identity, five with recorded time and a dispatch, and refused or failed reads show no recorded time', async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      '--conditions=react-server',
      resolve(import.meta.dir, '../testing/fixtures/field-job-open-waits.ts'),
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
