import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('the work pack route permits its assignee, refuses foreign jobs, unassigned workers, revoked memberships and an assignment lost during the read, withholds prices, costs and coworker drafts, keeps own bookings apart from the job material totals and names the Lager of each line, reports overflow, and expires at midnight or the own open session bound, also through a break', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/field-work-pack-http.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
