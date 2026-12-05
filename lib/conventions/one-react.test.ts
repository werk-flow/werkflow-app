// check:changed scans package.json bun.lock {apps,packages}/*/package.json
import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { z } from '@/lib/zod';
import { repositoryRoot } from './product-sources';

// Tier 2 for "One React" (decision 0013, "Monorepo"): the Expo SDK pins React,
// the web app follows that version, and every workspace resolves one copy. A
// second copy breaks the phone app at start with an invalid hook call, and no
// type check sees it. Bun's hoisted linker (bunfig.toml) puts a second version
// into the folder of the package that asked for it.

const MOBILE = join(repositoryRoot, 'apps/mobile');
const versionSchema = z.object({ version: z.string() });
const manifestSchema = z.object({ dependencies: z.record(z.string(), z.string()) });
const sdkPinsSchema = z.object({ react: z.string(), 'react-dom': z.string() });

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const dependenciesOf = (folder: string): Record<string, string> =>
  manifestSchema.parse(readJson(join(folder, 'package.json'))).dependencies;
/** The React package folder `require('react')` loads from `folder`. */
const reactFolderFrom = (folder: string): string =>
  realpathSync(join(createRequire(join(folder, 'package.json')).resolve('react/package.json'), '..'));

/** Every installed `react` folder below a node_modules folder, one or two packages deep. */
function installedReactFolders(): string[] {
  const found: string[] = [];
  const consider = (folder: string): void => {
    if (existsSync(join(folder, 'package.json'))) found.push(realpathSync(folder));
  };
  const packageFolders = (modules: string): string[] =>
    readdirSync(modules, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .flatMap((entry) =>
        entry.name.startsWith('@')
          ? readdirSync(join(modules, entry.name)).map((name) => join(modules, entry.name, name))
          : [join(modules, entry.name)],
      );
  const workspaces = ['apps', 'packages'].flatMap((root) =>
    readdirSync(join(repositoryRoot, root)).map((name) => join(repositoryRoot, root, name)),
  );
  for (const owner of [repositoryRoot, ...workspaces]) {
    const modules = join(owner, 'node_modules');
    if (!existsSync(modules)) continue;
    consider(join(modules, 'react'));
    for (const folder of packageFolders(modules)) consider(join(folder, 'node_modules/react'));
  }
  return [...new Set(found)];
}

describe('one React', () => {
  const sdkPins = sdkPinsSchema.parse(
    readJson(createRequire(join(MOBILE, 'package.json')).resolve('expo/bundledNativeModules.json')),
  );

  test('the web app and the phone app ask for the React version the Expo SDK pins', () => {
    const web = dependenciesOf(repositoryRoot);
    expect({ react: web.react, 'react-dom': web['react-dom'], mobile: dependenciesOf(MOBILE).react }).toEqual(
      {
        react: sdkPins.react,
        'react-dom': sdkPins['react-dom'],
        mobile: sdkPins.react,
      },
    );
  });

  test('one React copy is installed, and both apps load it', () => {
    const shared = reactFolderFrom(repositoryRoot);
    expect(installedReactFolders()).toEqual([shared]);
    expect(reactFolderFrom(MOBILE)).toBe(shared);
    expect(versionSchema.parse(readJson(join(shared, 'package.json'))).version).toBe(sdkPins.react);
  });
});
