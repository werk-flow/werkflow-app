import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

for (const activity of ['work', 'break']) {
  test(`Mitarbeiter refreshes open ${activity} and Monday's target once across Berlin midnight`, async () => {
    const child = Bun.spawn(
      [process.execPath, resolve(import.meta.dir, '../testing/fixtures/member-midnight.tsx'), activity],
      { stderr: 'pipe' },
    );
    const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect(code, stderr).toBe(0);
  });
}
