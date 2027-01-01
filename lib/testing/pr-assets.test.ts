// PR-only images never live in this public repository: no branch holds them
// (.github/scripts/pr-asset-branches.sh, weekly) and no commit adds one (the tracked-image rule
// below). A PR embeds them from its `pr-screenshots-<digit>` prerelease (the file-pr skill).
// check:changed scans **/*.{[pP][nN][gG],[jJ][pP][gG],[jJ][pP][eE][gG],[gG][iI][fF],[wW][eE][bB][pP],[aA][vV][iI][fF]}
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from './temporary-directory';

const repositoryRoot = resolve(import.meta.dir, '../..');

// The roots whose images the repository uses: accepted visual references, public assets, the
// pictures built into the phone app and the photos its flows choose from the phone's library.
const IMAGE_ROOTS = [
  'tests/audit/visual/references.spec.ts-snapshots/',
  'public/',
  'apps/mobile/assets/',
  'apps/mobile/e2e/media/',
];

test('a committed raster image lives only under a root that uses it, never as a PR-only image', () => {
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: repositoryRoot, encoding: 'utf8' });
  expect(listed.status).toBe(0);
  const stray = listed.stdout
    .split('\0')
    .filter((path) => /\.(png|jpe?g|gif|webp|avif)$/i.test(path))
    .filter((path) => !IMAGE_ROOTS.some((root) => path.startsWith(root)));
  expect(stray).toEqual([]);
});

// Answers like gh, and only the listing of the pr-assets/ branches: `--jq` runs through real jq over the
// refs in $STUB/refs.json, which a failed listing lacks.
const GH_STUB = `#!/usr/bin/env bash
test "$1 $2" = 'api repos/owner/repo/git/matching-refs/heads/pr-assets/' || { echo "unexpected: gh $*" >&2; exit 1; }
test -f "$STUB/refs.json" || { echo 'HTTP 502' >&2; exit 1; }
jq -r "\${!#}" "$STUB/refs.json"
`;

/** Runs the weekly branch check against a `gh` that lists `branches`, or that fails without them. */
function checkBranches(branches?: string[]) {
  const stub = temporaryDirectory('pr-asset-branches-');
  writeFileSync(join(stub, 'gh'), GH_STUB);
  chmodSync(join(stub, 'gh'), 0o755);
  if (branches)
    writeFileSync(
      join(stub, 'refs.json'),
      JSON.stringify(branches.map((branch) => ({ ref: `refs/heads/${branch}` }))),
    );
  const result = spawnSync('bash', [join(repositoryRoot, '.github/scripts/pr-asset-branches.sh')], {
    encoding: 'utf8',
    env: {
      NODE_ENV: 'test',
      PATH: `${stub}:${process.env.PATH}`,
      STUB: stub,
      GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_OUTPUT: join(stub, 'output'),
    },
  });
  return { status: result.status, printed: `${result.stdout}${result.stderr}` };
}

test('the weekly check fails and names every pr-assets branch', () => {
  expect(checkBranches([])).toMatchObject({ status: 0 });
  const found = checkBranches(['pr-assets/e7-c2-app-shell', 'pr-assets/e6-c3-screenshot-redraw']);
  expect(found.printed).toContain('Delete: pr-assets/e7-c2-app-shell pr-assets/e6-c3-screenshot-redraw');
  expect(found.status).toBe(1);
});

test('the weekly check fails when GitHub cannot list the branches', () => {
  expect(checkBranches()).toMatchObject({ status: 1 });
});
