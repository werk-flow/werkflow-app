import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('the own clock route answers only the caller own clock, for every role, as the web clock reads it: idle, running, on a break, with an approved correction of start or job, after a lost assignment, in recovery and from before live capture, and no caller or failed read gets one', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/field-sync-own-clock-http.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
