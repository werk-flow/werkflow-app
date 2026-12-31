// PR-only images never live in this public repository: no branch holds them
// (.github/scripts/pr-asset-branches.sh, weekly) and no commit adds one (the tracked-image rule
// below). A PR embeds them from its `pr-screenshots-<digit>` prerelease (the file-pr skill).
// check:changed scans **/*.{[pP][nN][gG],[jJ][pP][gG],[jJ][pP][eE][gG],[gG][iI][fF],[wW][eE][bB][pP],[aA][vV][iI][fF]}
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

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
