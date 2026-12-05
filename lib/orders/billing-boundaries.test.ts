import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The handlers need module mocks for identity, cookies and the database, which
// would leak into other test files; each fixture runs them in its own process.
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

test('only Admin and Büro save a billing step and read the review of their own organization’s work; the reader for invoice drafts carries no cost', async () => {
  await runFixture('billing-boundaries');
});

test('only Admin and Büro bill approved time of their own organization’s work, at the hours and time revision the server read; the reader for invoice drafts names no person', async () => {
  await runFixture('billing-time-boundaries');
});

test('only Admin and Büro bill their own organization’s work by its Abrechnungsgrundlage: the newest Festpreis by parts, time and material at the frozen rates; the reader for invoice drafts carries no cost', async () => {
  await runFixture('billing-charging-basis-boundaries');
});

test('only Admin and Büro create an invoice from a work: one step of everything that remains, kept when its draft fails, and the same press opens it again', async () => {
  await runFixture('invoice-from-work-boundaries');
});
