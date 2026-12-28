import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

const scenarios = {
  work: "Mitarbeiter refreshes open work and Monday's target once across Berlin midnight",
  break: "Mitarbeiter refreshes open break and Monday's target once across Berlin midnight",
  team: 'After a team addition the next start follows Berlin midnight and another team keeps its typed start',
  job: 'An open job reads the overnight worker’s new start once at 00:01 Berlin',
  attention: 'Tasks, attention counts and own teams read once at 00:01 Berlin',
};
for (const [scenario, title] of Object.entries(scenarios)) {
  test(title, async () => {
    const child = Bun.spawn(
      [process.execPath, resolve(import.meta.dir, '../testing/fixtures/member-midnight.tsx'), scenario],
      { stderr: 'pipe' },
    );
    const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect(code, stderr).toBe(0);
  });
}
