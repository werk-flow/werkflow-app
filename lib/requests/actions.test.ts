import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The actions need module mocks for identity, cookies and the database, which
// would leak into other test files; each fixture runs them in its own process.
async function expectFixturePasses(name: string): Promise<void> {
  const child = Bun.spawn([process.execPath, resolve(import.meta.dir, '../testing/fixtures', name)], {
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

test('Anfragen actions admit only managers, never reach another organization, and reject bad input without writing', async () => {
  await expectFixturePasses('request-action-boundaries.ts');
});

test('a caller confirmed despite matches is promoted only while they are the saved caller', async () => {
  await expectFixturePasses('request-confirmed-caller-boundaries.ts');
});

test('an edit pairs only changed fields with raw opening values and reports a conflict under lock', async () => {
  await expectFixturePasses('request-edit-boundaries.ts');
});

test('a conversion repeated with the same content answers with its first work, and a changed one is refused', async () => {
  await expectFixturePasses('request-conversion-boundaries.ts');
});
