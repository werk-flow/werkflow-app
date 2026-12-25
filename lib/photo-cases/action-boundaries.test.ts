import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

for (const [rule, fixture] of [
  [
    'photo links answer only Admin and Büro of a released organization, for its own cases, and are stored as hashes',
    '../testing/fixtures/photo-case-boundaries.ts',
  ],
  [
    "the customer's page gives one answer to every link that opens nothing, and takes the organization from the link alone",
    '../testing/fixtures/photo-customer-boundaries.ts',
  ],
] as const)
  test(rule, async () => {
    const child = Bun.spawn([process.execPath, resolve(import.meta.dir, fixture)], {
      cwd: resolve(import.meta.dir, '../..'),
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(code, `${stdout}\n${stderr}`).toBe(0);
  });
