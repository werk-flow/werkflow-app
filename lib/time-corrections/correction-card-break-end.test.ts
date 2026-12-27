import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

for (const [scenario, rule] of [
  ['edit', 'the approval card ends recorded and edited work where the week starts the break'],
  ['split', 'only the final split piece ends at the break'],
  ['moved', 'both sides of the card follow an approved change to the break start'],
  ['overnight', 'a start corrected before midnight ends at the next day’s break in both columns'],
  ['running', "a colleague's break ends their work and leaves running work open"],
  ['refresh', 'recorded time refreshes approvals during a read or when a committed card needs it'],
  ['failure', 'an unreadable source or recorded day fails the approvals list for retry'],
] as const) {
  test(rule, () => {
    const fixture = resolve(import.meta.dir, '../testing/fixtures/correction-card-break-end.ts');
    const child = Bun.spawnSync([process.execPath, fixture, scenario]);
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
}
