import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

for (const role of ['buero', 'employee']) {
  test(`${role} sees parked jobs with or without a work state, except cancelled jobs`, () => {
    const fixture = resolve(import.meta.dir, '../testing/fixtures/parked-job-reads.ts');
    const child = Bun.spawnSync([process.execPath, fixture, role]);
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
}
