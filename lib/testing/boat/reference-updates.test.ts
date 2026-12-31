// Rule test: the references a Boat update rewrote enter the working tree only as .png or .txt files
// in an audit snapshot folder; any other path, an absolute path, a ".." segment, a link or a linked
// destination refuses the whole set, and a refused set writes nothing. A reference changed in the
// checkout while the run went keeps its local version, and each version a placement replaced stays
// as recovery data. A failed update run's references come back marked.
import { expect, test } from 'bun:test';
import { linkSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { applyReferenceUpdates, referenceHashes, referencePathProblem } from './reference-updates';
import { temporaryDirectory } from '../temporary-directory';

const SNAPSHOTS = 'tests/audit/visual/references.spec.ts-snapshots';

function write(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

test('only a .png or .txt file directly in an audit snapshot folder is a reference', () => {
  expect(
    referencePathProblem(`${SNAPSHOTS}/zeiterfassung-einstellungen-desktop-dark-linux.png`),
  ).toBeUndefined();
  expect(
    referencePathProblem(`${SNAPSHOTS}/zeiterfassung-einstellungen-desktop-dark-linux.txt`),
  ).toBeUndefined();
  expect(referencePathProblem(`/repo/${SNAPSHOTS}/a.png`)).toContain('absolute');
  expect(referencePathProblem(`${SNAPSHOTS}/../../../../lib/a.png`)).toContain('".."');
  expect(referencePathProblem(`${SNAPSHOTS}/./a.png`)).toContain('".."');
  expect(referencePathProblem(`${SNAPSHOTS}//a.png`)).toContain('empty');
  for (const other of [
    `${SNAPSHOTS}/a.ts`,
    `${SNAPSHOTS}/a.png.sh`,
    `${SNAPSHOTS}/sub/a.png`,
    `${SNAPSHOTS}/.hidden.png`,
    'tests/golden/gg-00.spec.ts-snapshots/a.png',
    'tests/audit/visual/references.spec.ts',
    'lib/a.png',
    'a.png',
  ])
    expect(referencePathProblem(other)).toContain('no .png or .txt file in an audit snapshot folder');
});

test('rewritten references are placed in the checkout, and any bad entry refuses the whole set', () => {
  const placed = (build: (update: string, repository: string) => void) => {
    const repository = temporaryDirectory('reference-apply-');
    const update = temporaryDirectory('reference-update-');
    write(repository, `${SNAPSHOTS}/kept.png`, 'old');
    write(update, `${SNAPSHOTS}/kept.png`, 'new');
    build(update, repository);
    try {
      return {
        files: applyReferenceUpdates(repository, update, {
          before: referenceHashes(repository),
          recovery: 'replaced',
        }).placed,
        repository,
      };
    } catch (error) {
      // Nothing was written: the existing reference keeps its bytes.
      expect(readFileSync(join(repository, SNAPSHOTS, 'kept.png'), 'utf8')).toBe('old');
      return { error: error instanceof Error ? error.message : String(error), repository };
    }
  };

  const good = placed((update) => write(update, `${SNAPSHOTS}/new.txt`, 'text'));
  expect(good.files).toEqual([`${SNAPSHOTS}/kept.png`, `${SNAPSHOTS}/new.txt`]);
  expect(readFileSync(join(good.repository, SNAPSHOTS, 'kept.png'), 'utf8')).toBe('new');

  expect(placed((update) => write(update, 'lib/planted.ts', 'x')).error).toContain('"lib/planted.ts" is no');
  expect(placed((update) => write(update, `${SNAPSHOTS}/run.sh`, 'x')).error).toContain('is no .png');
  expect(
    placed((update) => symlinkSync('/etc/hostname', join(update, SNAPSHOTS, 'link.png'))).error,
  ).toContain('is not a regular file');
  expect(
    placed((update) => linkSync(join(update, SNAPSHOTS, 'kept.png'), join(update, SNAPSHOTS, 'twin.png')))
      .error,
  ).toContain('hard link');
  // A destination reached through a symbolic link in the checkout is never written through.
  expect(
    placed((update, repository) => {
      const outside = temporaryDirectory('reference-outside-');
      mkdirSync(join(repository, 'tests/audit/layout'), { recursive: true });
      symlinkSync(outside, join(repository, 'tests/audit/layout/linked.spec.ts-snapshots'));
      write(update, 'tests/audit/layout/linked.spec.ts-snapshots/a.png', 'x');
    }).error,
  ).toContain('symbolic link');
  // An existing destination that is a hard link or no regular file is never replaced.
  expect(
    placed((_update, repository) =>
      linkSync(join(repository, SNAPSHOTS, 'kept.png'), join(repository, SNAPSHOTS, 'twin-of-kept.png')),
    ).error,
  ).toContain('hard link in the checkout');
  expect(
    placed((update, repository) => {
      mkdirSync(join(repository, SNAPSHOTS, 'folder.png'));
      write(update, `${SNAPSHOTS}/folder.png`, 'x');
    }).error,
  ).toContain('is not a regular file');
});

test('a reference written here during the run is never overwritten', () => {
  const repository = temporaryDirectory('reference-apply-');
  const update = temporaryDirectory('reference-update-');
  const path = `${SNAPSHOTS}/created.png`;
  write(repository, path, 'local');
  write(update, path, 'boat');
  expect(applyReferenceUpdates(repository, update, { before: new Map(), recovery: 'replaced' })).toEqual({
    placed: [],
    kept: [path],
  });
  expect(readFileSync(join(repository, path), 'utf8')).toBe('local');
});

test('a recovery folder reached through a symbolic link refuses the set before anything moves', () => {
  const repository = temporaryDirectory('reference-apply-');
  const update = temporaryDirectory('reference-update-');
  const outside = temporaryDirectory('reference-outside-');
  write(repository, `${SNAPSHOTS}/a.png`, 'old');
  write(update, `${SNAPSHOTS}/a.png`, 'boat');
  mkdirSync(join(repository, '.agent-logs'));
  symlinkSync(outside, join(repository, '.agent-logs/replaced'));
  const before = referenceHashes(repository);
  expect(() =>
    applyReferenceUpdates(repository, update, { before, recovery: '.agent-logs/replaced/run' }),
  ).toThrow('were refused');
  expect(readFileSync(join(repository, SNAPSHOTS, 'a.png'), 'utf8')).toBe('old');
  expect(readdirSync(outside)).toEqual([]);
});
