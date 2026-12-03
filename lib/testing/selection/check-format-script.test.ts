import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';

test('the format command checks the requested file and propagates a formatting failure', () => {
  const command = resolve(import.meta.dir, '../../../scripts/check-format.ts');
  const folder = temporaryDirectory('format-script-');
  const requested = join(folder, 'requested.ts');
  writeFileSync(requested, 'export const value=1\n');
  writeFileSync(join(folder, 'unrequested.ts'), 'export const value=2\n');

  const result = Bun.spawnSync([process.execPath, command, 'requested.ts'], {
    cwd: folder,
    env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: '1' },
  });
  expect(result.exitCode, result.stderr.toString()).toBe(1);
  expect(result.stderr.toString()).toContain('requested.ts');
  expect(result.stderr.toString()).not.toContain('unrequested.ts');
});
