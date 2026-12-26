import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The fixture sets synthetic storage configuration and replaces the S3
// client's transport and the database, so it runs in its own process.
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

test('a copied document or folder whose answer got lost keeps its files; a refused copy leaves none', async () => {
  await runFixture('document-copy-lost-answer');
});
