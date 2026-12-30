// Rule test: a check refuses node_modules installed from another bun.lock, names the install command, and passes once the install stamped the current lockfile.
// check:changed scans package.json scripts/require-installed-dependencies.ts
import { expect, test } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { dependencyStampProblem, writeDependencyStamp } from './dependency-stamp';
import { temporaryDirectory } from '../temporary-directory';

const INSTALL = '`bun scripts/install-with-room.ts`';
const PIN = join('lib', 'inventory', 'wholesaler-reader-pin.json');

function checkout(): string {
  const root = temporaryDirectory('werkflow-dependency-stamp-');
  mkdirSync(join(root, 'node_modules'));
  writeFileSync(join(root, 'bun.lock'), '{ "lockfileVersion": 1, "packages": {} }\n');
  mkdirSync(join(root, 'lib', 'inventory'), { recursive: true });
  writeFileSync(join(root, PIN), `{ "commit": "${'a'.repeat(40)}" }\n`);
  writeFileSync(join(root, 'bunfig.toml'), '[install]\nlinker = "hoisted"\n');
  return root;
}

test('a changed install section of bunfig.toml stops the check with the command, and the install clears it', () => {
  const root = checkout();
  writeDependencyStamp(root);
  // The linker decides the layout node_modules was installed in.
  writeFileSync(join(root, 'bunfig.toml'), '[install]\nlinker = "isolated"\n');
  expect(dependencyStampProblem(root)).toContain(INSTALL);
  writeDependencyStamp(root);
  expect(dependencyStampProblem(root)).toBeUndefined();
});

test('a lockfile that changed after the install stops the check with the command, and the install clears it', () => {
  const root = checkout();
  writeDependencyStamp(root);
  expect(dependencyStampProblem(root)).toBeUndefined();
  // A merge of main brings a lockfile with a dependency this node_modules lacks.
  writeFileSync(join(root, 'bun.lock'), '{ "lockfileVersion": 1, "packages": { "fake-indexeddb": [] } }\n');
  expect(dependencyStampProblem(root)).toContain(INSTALL);
  writeDependencyStamp(root);
  expect(dependencyStampProblem(root)).toBeUndefined();
});

test('a moved wholesaler-reader pin stops the check with the command, and the install clears it', () => {
  const root = checkout();
  writeDependencyStamp(root);
  // A merge of main moves the reader to another commit that vendor/ does not hold yet.
  writeFileSync(join(root, PIN), `{ "commit": "${'b'.repeat(40)}" }\n`);
  expect(dependencyStampProblem(root)).toContain(INSTALL);
  writeDependencyStamp(root);
  expect(dependencyStampProblem(root)).toBeUndefined();
});

test('node_modules without a stamp stops the check with the command', () => {
  const root = checkout();
  expect(dependencyStampProblem(root)).toContain('no install stamp');
  expect(dependencyStampProblem(root)).toContain(INSTALL);
});

test('every install fetches the reader, then stamps, and the checks load the stamp test before any package', () => {
  const scripts = z
    .object({ scripts: z.record(z.string(), z.string()) })
    .parse(JSON.parse(readFileSync(resolve(import.meta.dir, '../../../package.json'), 'utf8'))).scripts;
  // The stamp comes last, so a failed reader install leaves no stamp and the checks refuse.
  expect(scripts.postinstall).toBe(
    'bun scripts/fetch-wholesaler-reader.ts && bun scripts/stamp-dependencies.ts',
  );
  for (const name of ['check:changed', 'test:verify', 'test:plan'])
    expect(scripts[name], name).toStartWith('bun --preload ./scripts/require-installed-dependencies.ts ');
  const preload = readFileSync(
    resolve(import.meta.dir, '../../../scripts/require-installed-dependencies.ts'),
    'utf8',
  );
  const stamp = readFileSync(resolve(import.meta.dir, 'dependency-stamp.ts'), 'utf8');
  // A package import would fail to resolve before the stamp test runs, which is the case it exists for.
  for (const source of [preload, stamp])
    for (const [, specifier] of source.matchAll(/from '([^']+)'/g))
      expect(specifier?.startsWith('node:') || specifier?.startsWith('.')).toBe(true);
});
