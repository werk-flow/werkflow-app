import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('the own time route answers only the caller own entries and Zeitkonto, for every role, as the Verlauf and Zeitkonto pages read them, with pending corrections marked on a bearer request, closed days marked closed, a bounded range, the caller own employee record, the jobs the Verlauf names, a correction request it can build, and no read failure as an empty list', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/field-sync-own-time-http.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
