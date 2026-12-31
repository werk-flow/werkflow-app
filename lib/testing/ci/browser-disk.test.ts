// Runs the Browser job's own disk step with a stand-in `df` and `sudo`. A full disk crashed Chromium
// in the middle of a shard (2026-10-31), so a runner that is short of space must still be cleared.
// check:changed scans .github/workflows/ci.yml
import { expect, test } from 'bun:test';
import { chmodSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readWorkflow } from '../ci-workflow';
import { temporaryDirectory } from '../temporary-directory';

const GIB = 1024 ** 3;
const freeSpace = (bytes: number) => `printf 'Avail\\n${String(bytes)}\\n'`;

/** Whether the step removes the toolchains when each call of `df` runs the script `df`. */
function cleansUp(df: string): boolean {
  const folder = temporaryDirectory('browser-disk-');
  const command = (name: string, script: string) => {
    writeFileSync(join(folder, name), `#!/bin/bash\n${script}\n`);
    chmodSync(join(folder, name), 0o755);
  };
  command('df', df);
  command('sudo', `echo "$*" > '${join(folder, 'removed')}'`);
  const run = readWorkflow('ci.yml').runStep('browser', "Free the runner's disk", {
    env: { PATH: `${folder}:${process.env.PATH ?? ''}` },
  });
  expect(run).toMatchObject({ passed: true });
  return existsSync(join(folder, 'removed'));
}

test('a runner short of disk space loses its unused toolchains before the shard starts', () => {
  expect(cleansUp(freeSpace(60 * GIB - 1))).toBe(true);
  expect(cleansUp(freeSpace(0))).toBe(true);
});

test('a runner whose free space cannot be read counts as short of it', () => {
  expect(cleansUp('exit 1')).toBe(true);
  expect(cleansUp('true')).toBe(true);
  expect(cleansUp(`${freeSpace(85 * GIB)}; exit 1`)).toBe(true);
});

test('a runner with room keeps them and starts at once', () => {
  expect(cleansUp(freeSpace(60 * GIB))).toBe(false);
  expect(cleansUp(freeSpace(85 * GIB))).toBe(false);
});
