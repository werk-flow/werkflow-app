import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The page fixture replaces identity and database modules in its own process.
test('only the active office sees undated jobs, in list order, and a failed preview leaves the calendar usable', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/calendar-undated.tsx')],
    {
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
