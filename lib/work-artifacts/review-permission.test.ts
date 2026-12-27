import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('the detail offers and Aufgaben lists the review of an Arbeitsnachweis exactly for whom the review action accepts, and an Admin sees the one no holder may review', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/work-artifact-review-permission.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
