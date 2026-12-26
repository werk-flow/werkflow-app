import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

async function passes(fixture: string): Promise<void> {
  const child = Bun.spawn([process.execPath, resolve(import.meta.dir, '../testing/fixtures', fixture)], {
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
}

test('on the server, a renewal Auth did not decide keeps the session cookie; a rejection and a sign-out delete it', () =>
  passes('session-through-outage.ts'));

test('in the browser, a renewal Auth did not decide keeps the session and is asked no more often than in an outage', () =>
  passes('browser-session-through-outage.ts'));
