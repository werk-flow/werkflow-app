import { expect, test } from 'bun:test';

test('only office members repair their own customers and close the exact supported preview, including a replay without an open month', async () => {
  const child = Bun.spawn([process.execPath, 'lib/testing/fixtures/accounting-month-page.ts'], {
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
