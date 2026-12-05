// Rule test: only lib/testing/boat/boat-api.ts names Boat's API, so every Boat request goes through
// the client that asks the budget before a machine starts (owner decision 2026-12-04, "Cap at $20 a
// month"; lib/testing/boat/boat-api.test.ts).
// check:changed scans **/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,sh,py,yml,yaml}
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { repositoryRoot } from './product-sources';

const SOURCE = /\.(?:[cm]?[jt]sx?|sh|py|ya?ml)$/;

test("only boat-api.ts names Boat's API", () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    // A tracked file deleted in the working tree names nothing.
    .filter(
      (file) =>
        SOURCE.test(file) && !/\.test\.[cm]?[jt]sx?$/.test(file) && existsSync(join(repositoryRoot, file)),
    );
  const naming = files.filter((file) =>
    readFileSync(join(repositoryRoot, file), 'utf8').includes('boat.dev/api'),
  );
  expect(naming).toEqual(['lib/testing/boat/boat-api.ts']);
});
