import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

for (const [scenario, description] of Object.entries({
  removed: 'removes an unused signature once and confirms a repeat from its audit event',
  used: 'keeps a signature in use',
  retained: 'stops retries for filed or retained signatures and preserves the web refusal',
  forbidden: 'refuses unknown, foreign, unassigned and ordinary uploads alike',
  retry: 'retries failed reads and uncertain deletes without guessing',
})) {
  test(`signature discard: ${description}`, async () => {
    const child = Bun.spawn(
      [
        process.execPath,
        resolve(import.meta.dir, '../testing/fixtures/field-sync-signature-discard-http.ts'),
        scenario,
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
}
