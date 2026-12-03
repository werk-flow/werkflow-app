import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';

test('the format command checks the requested file and propagates a formatting failure', () => {
  const command = resolve(import.meta.dir, '../../../scripts/check-format.ts');
  const folder = temporaryDirectory('format-script-');
  const good = join(folder, 'good.ts');
  const bad = join(folder, 'bad.ts');
  writeFileSync(good, 'export const value = 1;\n');
  writeFileSync(bad, 'export const value=1\n');

  expect(Bun.spawnSync([process.execPath, command, good], { cwd: folder }).exitCode).toBe(0);
  const result = Bun.spawnSync([process.execPath, command, bad], { cwd: folder });
  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString()).toContain('bad.ts');
});
