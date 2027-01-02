import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

async function expectFixturePasses(fixture: string): Promise<void> {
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
}

test('photo links answer only Admin and Büro of a released organization, for its own cases, and are stored as hashes', () =>
  expectFixturePasses('../testing/fixtures/photo-case-boundaries.ts'));

test('a case shows its content only after it was sent, through the document access and to its own organization', () =>
  expectFixturePasses('../testing/fixtures/photo-case-page-boundaries.ts'));

test("the customer's page gives one answer to every link that opens nothing, and takes the organization from the link alone", () =>
  expectFixturePasses('../testing/fixtures/photo-customer-boundaries.ts'));

test("only a clean photo is stored, under a key of the link's own case, and a broken upload registers nothing", () =>
  expectFixturePasses('../testing/fixtures/photo-upload-boundaries.ts'));

test('a photo stays whatever its check does, only an answer of the schema sets a result, and the provider gets nothing of the case', () =>
  expectFixturePasses('../testing/fixtures/photo-check-boundaries.ts'));

test('only the released office can print its own sent case and a failed read gives no partial PDF', () =>
  expectFixturePasses('../testing/fixtures/photo-case-pdf-boundaries.ts'));

test('the released office sends the finished photo message once and keeps its link for every outcome', () =>
  expectFixturePasses('../testing/fixtures/photo-message-boundaries.ts'));
