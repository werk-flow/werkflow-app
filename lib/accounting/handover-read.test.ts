import { expect, test } from 'bun:test';

test('only office members see their own saved batch and can record its handover and answer', async () => {
  const child = Bun.spawn([process.execPath, 'lib/testing/fixtures/accounting-handover-page.ts'], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [code, out, error] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, out + error).toBe(0);
});
