import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// An upload whose registration's answer got lost is registered on the retry
// and never lost (werk-flow/werkflow-planning#1213). The library's own
// fixtures run in lib/documents/upload-finalize-race.test.ts. Each fixture
// sets synthetic storage configuration and replaces the S3 client's transport
// and the database, so each runs in its own process.
async function runFixture(name: string): Promise<void> {
  const child = Bun.spawn([process.execPath, resolve(import.meta.dir, `../testing/fixtures/${name}.ts`)], {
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

test('a protected personnel upload stays for the retry; a settled one keeps no staged upload', async () => {
  await runFixture('personnel-upload-lost-answer');
});

test('the browser repeats an unsettled personnel finalize once, without sending the file again', async () => {
  await runFixture('personnel-upload-client-lost-answer');
});

test('a problem report file stays for the retry; a settled one keeps no staged upload', async () => {
  await runFixture('problem-report-file-lost-answer');
});
