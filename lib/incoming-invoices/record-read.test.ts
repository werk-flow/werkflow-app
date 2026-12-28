import { resolve } from 'node:path';
import { inlineSafeDisposition } from '@/lib/documents/types';
import { expect, test } from 'bun:test';

test('only the office can open an invoice and its original in the active company', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/incoming-record-access.ts')],
    {
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );
  const [code, errors] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  expect(code, errors).toBe(0);
});

test('the invoice viewer and signer only open supported MIME types inline', () => {
  expect(inlineSafeDisposition('APPLICATION/PDF')).toBe('inline');
  for (const mime of ['application/octet-stream', 'image/heic', null])
    expect(inlineSafeDisposition(mime)).toBe('attachment');
});
