// Runs the Browser job's own disk step with a stand-in `df` and `sudo`. A full disk crashed Chromium
// in the middle of a shard (2026-10-31), so a runner that is short of space must still be cleared.
// check:changed scans .github/workflows/ci.yml
import { expect, test } from 'bun:test';
import { chmodSync, existsSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readWorkflow } from '../ci-workflow';
import { temporaryDirectory } from '../temporary-directory';

const GIB = 1024 ** 3;
/** Answers in bytes only when the step asks for bytes, as the real `df` does. */
const freeSpace = (bytes: number) =>
  `case " $* " in *' --block-size=1 '*) free=${String(bytes)} ;; *) free=${String(Math.ceil(bytes / GIB))}G ;; esac; printf 'Avail\\n%s\\n' "$free"`;

/** Whether the step removes the toolchains when each call of `df` runs the script `df`. */
function cleansUp(df: string): boolean {
  const folder = temporaryDirectory('browser-disk-');
  const command = (name: string, script: string) => {
    writeFileSync(join(folder, name), `#!/bin/bash\n${script}\n`);
    chmodSync(join(folder, name), 0o755);
  };
  command('df', df);
  command('sudo', `echo "$*" > '${join(folder, 'removed')}'`);
  // Nothing else is on the PATH, so a missing stand-in can never reach the machine's own sudo.
  for (const tool of ['bash', 'tail', 'tr']) {
    symlinkSync(Bun.which(tool) ?? tool, join(folder, tool));
  }
  const run = readWorkflow('ci.yml').runStep('browser', "Free the runner's disk", {
    env: { PATH: folder },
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
