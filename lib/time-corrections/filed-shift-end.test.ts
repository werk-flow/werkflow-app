import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// werk-flow/werkflow-planning#1170: the real submission, phone operation and approval, in a process
// of their own.
test('filed on the web and on the phone, and approved, a deletion ends a shift where its last break began or is refused', async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      resolve(import.meta.dir, '../testing/fixtures/time-correction-closed-shift-reopened.ts'),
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
