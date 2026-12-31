// Runs the Browser job's own disk step with a stand-in `df` and `sudo`. A full disk crashed Chromium
// in the middle of a shard (2026-10-31), so a runner that is short of space must still be cleared.
// check:changed scans .github/workflows/ci.yml
import { expect, test } from 'bun:test';
import { chmodSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readWorkflow } from '../ci-workflow';
import { temporaryDirectory } from '../temporary-directory';

/** Whether the step removes the toolchains when `df --output=avail` answers with `answer`. */
function cleansUp(answer: string): boolean {
  const folder = temporaryDirectory('browser-disk-');
  const command = (name: string, script: string) => {
    writeFileSync(join(folder, name), `#!/bin/bash\n${script}\n`);
    chmodSync(join(folder, name), 0o755);
  };
  command('df', `case "$1" in --output=avail) ${answer} ;; *) echo 'Filesystem Size' ;; esac`);
  command('sudo', `echo "$*" > '${join(folder, 'removed')}'`);
  const run = readWorkflow('ci.yml').runStep('browser', "Free the runner's disk", {
    env: { PATH: `${folder}:${process.env.PATH ?? ''}` },
  });
  expect(run).toMatchObject({ passed: true });
  return existsSync(join(folder, 'removed'));
}

test('a runner short of disk space loses its unused toolchains before the shard starts', () => {
  expect(cleansUp(`printf 'Avail\\n   59G\\n'`)).toBe(true);
  expect(cleansUp(`printf 'Avail\\n    0G\\n'`)).toBe(true);
});

test('a runner whose free space cannot be read counts as short of it', () => {
  expect(cleansUp('exit 1')).toBe(true);
  expect(cleansUp('true')).toBe(true);
});

test('a runner with room keeps them and starts at once', () => {
  expect(cleansUp(`printf 'Avail\\n   60G\\n'`)).toBe(false);
  expect(cleansUp(`printf 'Avail\\n   85G\\n'`)).toBe(false);
});
