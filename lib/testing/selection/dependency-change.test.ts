// A dependency change runs what the packages it moves can break: every group for the app's, the
// browser's or the stack's, a sample for a development tool, Lint and the static gates for lint and types.
// check:changed scans **/*.{ts,tsx,mjs,js,cjs} package.json
import { expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  LINT_AND_TYPE_PACKAGES,
  lockfileChange,
  packageJsonChange,
  workspaceLockChange,
} from './dependency-change';
import { PHONE_WORKSPACE } from './device-selection';
import { z } from '@/lib/zod';

const root = resolve(import.meta.dir, '../../..');

// bun.lock is JSON with trailing commas. eslint nests its own `debug`; the app's `debug` is react's.
const lock = (packages: Record<string, string>, devDependencies: Record<string, string> = {}): string => `{
  "lockfileVersion": 1,
  "workspaces": {
    "": {
      "name": "app",
      "dependencies": { "react": "19.0.0", },
      "devDependencies": ${JSON.stringify({ eslint: '^9', supertool: '^6', '@playwright/test': '^1', '@scope/tool': '^1', ...devDependencies })},
    },
  },
  "packages": {
${Object.entries({
  react: 'react@19.0.0", "", { "dependencies": { "debug": "^4" } }',
  debug: 'debug@4.0.0", "", {}',
  eslint: 'eslint@9.0.0", "", { "dependencies": { "debug": "^3", "minimatch": "^9" } }',
  'eslint/debug': 'debug@3.0.0", "", {}',
  minimatch: 'minimatch@9.0.0", "", {}',
  supertool: 'supertool@6.0.0", "", {}',
  '@playwright/test': '@playwright/test@1.62.0", "", { "dependencies": { "playwright": "1.62.0" } }',
  playwright: 'playwright@1.62.0", "", { "dependencies": { "playwright-core": "1.62.0" } }',
  'playwright-core': 'playwright-core@1.62.0", "", {}',
  '@scope/tool': '@scope/tool@1.0.0", "", { "dependencies": { "@scope/helper": "^1" } }',
  '@scope/tool/@scope/helper': '@scope/helper@1.1.0", "", {}',
  '@scope/helper': '@scope/helper@1.0.0", "", {}',
  orphan: 'orphan@1.0.0", "", {}',
  ...packages,
})
  .map(([key, entry]) => `    "${key}": ["${entry}, "sha512-x"],`)
  .join('\n')}
  },
}
`;
const BASE = lock({});
const moved = (key: string, entry: string) => lockfileChange(BASE, lock({ [key]: entry }));

test('a moved package counts by the strongest root package that installs it, nested versions included', () => {
  expect(
    moved('eslint', 'eslint@9.1.0", "", { "dependencies": { "debug": "^3", "minimatch": "^9" } }'),
  ).toEqual({
    effect: 'lint-type',
    reason: 'bun.lock: eslint through lint or type package eslint',
  });
  // eslint's nested debug is eslint's alone; the top-level one is react's.
  expect(moved('eslint/debug', 'debug@3.1.0", "", {}').effect).toBe('lint-type');
  expect(moved('debug', 'debug@4.1.0", "", {}')).toEqual({
    effect: 'every-group',
    reason: 'bun.lock: debug through runtime dependency react',
    integrationDependency: 'bun.lock: debug through runtime dependency react',
  });
  expect(moved('playwright-core', 'playwright-core@1.63.0", "", {}').effect).toBe('every-group');
  expect(moved('supertool', 'supertool@6.1.0", "", {}')).toEqual({
    effect: 'tooling',
    reason: 'bun.lock: supertool through development tool supertool',
  });
  // A peer no root lists counts through the package that declares it; one the root lists, by that entry.
  const peerOnly = lock({
    react: 'react@19.0.0", "", { "peerDependencies": { "peer-only": "^1" } }',
    'peer-only': 'peer-only@1.0.0", "", {}',
  });
  expect(lockfileChange(peerOnly, peerOnly.replace('peer-only@1.0.0', 'peer-only@1.1.0')).effect).toBe(
    'every-group',
  );
  // A runtime package's peer counts through it even when the root lists the peer as a lint package,
  // and so does what that peer installs.
  const peerEslint = lock({ react: 'react@19.0.0", "", { "peerDependencies": { "eslint": "^9" } }' });
  for (const [from, to] of [
    ['eslint@9.0.0', 'eslint@9.1.0'],
    ['minimatch@9.0.0', 'minimatch@9.0.1'],
  ] as const)
    expect(lockfileChange(peerEslint, peerEslint.replace(from, to)).effect).toBe('every-group');
  // The parser's unloaded eslint peer is exempt by the package it resolves to, never by its key:
  // another runtime package installed as `@typescript-eslint/parser` loads its eslint peer.
  const aliasedParser = lock({
    '@typescript-eslint/parser': 'runtime-lib@1.0.0", "", { "peerDependencies": { "eslint": "^9" } }',
  }).replace(
    '"dependencies": { "react": "19.0.0", }',
    '"dependencies": { "react": "19.0.0", "@typescript-eslint/parser": "npm:runtime-lib@1.0.0", }',
  );
  expect(lockfileChange(aliasedParser, aliasedParser.replace('eslint@9.0.0', 'eslint@9.1.0')).effect).toBe(
    'every-group',
  );
  // A Playwright package counts by its own name and resolved name, whoever installs it.
  const browserTool = lockfileChange(
    BASE,
    lock({
      '@scope/tool':
        '@scope/tool@1.0.0", "", { "dependencies": { "@scope/helper": "^1", "playwright-chromium": "^1" } }',
      'playwright-chromium': 'playwright-chromium@1.62.0", "", {}',
    }),
  );
  expect(browserTool.effect).toBe('every-group');
  expect(moved('supertool', 'playwright-core@1.63.0", "", {}').effect).toBe('every-group');
  // A scoped package's nested scoped dependency resolves to its own nesting first.
  expect(moved('@scope/tool/@scope/helper', '@scope/helper@1.2.0", "", {}').effect).toBe('tooling');
  expect(moved('@scope/helper', '@scope/helper@1.0.1", "", {}')).toEqual({
    effect: 'every-group',
    reason: 'bun.lock: @scope/helper, which no root package installs',
  });
});

test('a lock that cannot be read, a changed other workspace or an orphan package runs every group', () => {
  expect(lockfileChange(BASE, '{ "packages": ')).toEqual({
    effect: 'every-group',
    reason: 'bun.lock cannot be read',
  });
  expect(moved('orphan', 'orphan@2.0.0", "", {}').effect).toBe('every-group');
  const workspace = BASE.replace(
    '"workspaces": {',
    '"workspaces": {\n    "packages/x": { "dependencies": { "a": "1" } },',
  );
  expect(lockfileChange(BASE, workspace).effect).toBe('every-group');
  // The lock's settings resolve packages too: overrides, patches, its own versions.
  for (const setting of [
    '"overrides": { "debug": "4.2.0" },',
    '"patchedDependencies": { "react@19.0.0": "patches/r.patch" },',
  ])
    expect(lockfileChange(BASE, BASE.replace('"packages": {', `${setting}\n  "packages": {`))).toEqual({
      effect: 'every-group',
      reason: 'bun.lock: its overrides, patches or other settings changed',
    });
  expect(lockfileChange(BASE, BASE.replace('"lockfileVersion": 1', '"lockfileVersion": 2')).effect).toBe(
    'every-group',
  );
  expect(lockfileChange(BASE, BASE)).toEqual({ effect: 'lint-type', reason: 'bun.lock: no package moved' });
  // A package entry of a shape the classifier does not know could hide what it installs.
  for (const entry of [
    'eslint@9.1.0", "", null',
    'eslint@9.1.0", "", { "dependencies": null }',
    'eslint@9.1.0", "", { "dependencies": ["debug"] }',
  ])
    expect([entry, moved('eslint', entry)]).toEqual([
      entry,
      { effect: 'every-group', reason: 'bun.lock cannot be read' },
    ]);
});

type Manifests = Record<'root' | 'phone' | 'phoneDev' | 'contracts' | 'contractsDev', Record<string, string>>;
/** A lock of the web app, the phone app and a package both import, with the packages #1266 moved. */
const phoneLock = (packages: Record<string, string | undefined>, manifests: Partial<Manifests> = {}) => {
  const {
    root: web,
    phone,
    phoneDev,
    contracts,
    contractsDev,
  } = {
    root: { react: '19.3.0', '@werkflow/contracts': 'workspace:*' },
    phone: { expo: '~58.1.1', 'expo-symbols': '~58.0.5', '@werkflow/contracts': 'workspace:*' },
    phoneDev: {},
    contracts: { zod: '^4' },
    contractsDev: { 'fast-check': '4.10.2' },
    ...manifests,
  };
  const entries: Record<string, string | undefined> = {
    '@werkflow/mobile': '["@werkflow/mobile@workspace:apps/mobile"]',
    '@werkflow/contracts': '["@werkflow/contracts@workspace:packages/contracts"]',
    react: '["react@19.3.0", "", {}, "sha512-x"]',
    zod: '["zod@4.6.7", "", {}, "sha512-x"]',
    'fast-check': '["fast-check@4.10.2", "", {}, "sha512-x"]',
    debug: '["debug@4.4.3", "", {}, "sha512-x"]',
    expo: '["expo@58.1.1", "", { "dependencies": { "debug": "^4" }, "peerDependencies": { "react": "*" } }, "sha512-x"]',
    'expo-symbols':
      '["expo-symbols@58.0.5", "", { "dependencies": { "@expo-google-fonts/material-symbols": "^0.4.1" } }, "sha512-x"]',
    '@expo-google-fonts/material-symbols':
      '["@expo-google-fonts/material-symbols@0.4.56", "", {}, "sha512-x"]',
    ...packages,
  };
  return JSON.stringify({
    lockfileVersion: 1,
    workspaces: {
      '': { name: 'app', dependencies: web },
      'apps/mobile': { name: '@werkflow/mobile', dependencies: phone, devDependencies: phoneDev },
      'packages/contracts': {
        name: '@werkflow/contracts',
        dependencies: contracts,
        devDependencies: contractsDev,
      },
    },
    packages: Object.fromEntries(
      Object.entries(entries).flatMap(([key, entry]) => (entry ? [[key, JSON.parse(entry)]] : [])),
    ),
  });
};
const NAVIGATION_BAR =
  '["expo-navigation-bar@58.0.4", "", { "dependencies": { "debug": "^4.3.2" }, "peerDependencies": { "expo": "*", "react": "*" } }, "sha512-x"]';

test('a package only the phone app installs runs no web group and always the phone jobs', () => {
  const before = phoneLock({});
  // #1266: expo-navigation-bar joins, expo-symbols goes with its font.
  const swapped = phoneLock(
    {
      'expo-navigation-bar': NAVIGATION_BAR,
      'expo-symbols': undefined,
      '@expo-google-fonts/material-symbols': undefined,
    },
    { phone: { expo: '~58.1.1', 'expo-navigation-bar': '~58.0.4', '@werkflow/contracts': 'workspace:*' } },
  );
  // A bump below a phone package changes no manifest.
  const bumped = phoneLock({
    '@expo-google-fonts/material-symbols':
      '["@expo-google-fonts/material-symbols@0.4.57", "", {}, "sha512-y"]',
  });
  // The phone's own copy of a package the web has in another version.
  const own = { phone: { expo: '~58.1.1', react: '^19' } };
  const nested = (version: string) =>
    phoneLock({ '@werkflow/mobile/react': `["react@${version}", "", {}, "sha512-${version}"]` }, own);
  for (const [from, to] of [
    [before, swapped],
    [before, bumped],
    [nested('19.4.0'), nested('19.5.0')],
  ] as const) {
    expect(lockfileChange(from, to).effect).toBe('lint-type');
    expect(workspaceLockChange(from, to, PHONE_WORKSPACE)).toBeDefined();
  }
  expect(lockfileChange(before, bumped)).toEqual({
    effect: 'lint-type',
    reason: 'bun.lock: @expo-google-fonts/material-symbols, which only the phone app installs',
  });
});

test('a phone change that moves what another workspace installs, or changes more than the phone, keeps the other rules', () => {
  const before = phoneLock({});
  const phone = { expo: '~58.1.1', 'expo-navigation-bar': '~58.0.4', '@werkflow/contracts': 'workspace:*' };
  const change = (packages: Record<string, string | undefined>, manifests: Partial<Manifests> = {}) =>
    lockfileChange(
      before,
      phoneLock({ 'expo-navigation-bar': NAVIGATION_BAR, ...packages }, { phone, ...manifests }),
    );
  expect(change({ 'expo-symbols': undefined, '@expo-google-fonts/material-symbols': undefined }).effect).toBe(
    'lint-type',
  );
  // The hoisted version the web installs too, by the root, by a package it imports, or for its tests.
  expect(change({ react: '["react@19.4.0", "", {}, "sha512-y"]' })).toMatchObject({
    effect: 'every-group',
    reason: 'bun.lock: react through runtime dependency react',
  });
  expect(change({ zod: '["zod@4.7.0", "", {}, "sha512-y"]' }).effect).toBe('every-group');
  expect(change({ 'fast-check': '["fast-check@4.11.0", "", {}, "sha512-y"]' }).effect).toBe('every-group');
  const shared = { contractsDev: { 'fast-check': '4.10.2', debug: '^4' } };
  const debug = { debug: '["debug@4.5.0", "", {}, "sha512-y"]' };
  expect(lockfileChange(before, phoneLock(debug)).effect).toBe('lint-type');
  expect(lockfileChange(phoneLock({}, shared), phoneLock(debug, shared)).effect).toBe('every-group');
  // A package that leaves the web, or joins it, counts as the web's.
  const web = { root: { react: '19.3.0', '@werkflow/contracts': 'workspace:*', debug: '^4' } };
  expect(lockfileChange(phoneLock({}, web), phoneLock(debug)).effect).toBe('every-group');
  expect(lockfileChange(before, phoneLock(debug, web)).effect).toBe('every-group');
  // Nobody installs it, or another workspace changed.
  expect(change({ orphan: '["orphan@1.0.0", "", {}, "sha512-x"]' })).toEqual({
    effect: 'every-group',
    reason: 'bun.lock: orphan, which no root package installs',
  });
  expect(change({}, { contracts: { zod: '^4.6' } })).toEqual({
    effect: 'every-group',
    reason: "bun.lock: a workspace other than the root changed, or the phone app's development packages",
  });
  // workspaceLockChange leaves the phone's development packages out, so they keep every group.
  const types = { '@types/node': '["@types/node@20.0.0", "", {}, "sha512-x"]' };
  expect(change(types, { phoneDev: { '@types/node': '^20' } }).effect).toBe('every-group');
  // CI reads the hoisted playwright-core by its path, even when only the phone installs that copy.
  const browser = (key: string, version: string) =>
    phoneLock(
      { [key]: `["playwright-core@${version}", "", {}, "sha512-${version}"]` },
      { phone: { expo: '~58.1.1', 'playwright-core': '^1' } },
    );
  for (const [key, effect] of [
    ['playwright-core', 'every-group'],
    ['@werkflow/mobile/playwright-core', 'lint-type'],
  ] as const)
    expect(lockfileChange(browser(key, '1.60.0'), browser(key, '1.61.0')).effect).toBe(effect);
  // Only the workspace in apps/mobile is the phone app, whatever another one is called.
  const elsewhere = (text: string) => text.replaceAll('apps/mobile', 'packages/other');
  const bump = phoneLock({ expo: '["expo@58.1.2", "", {}, "sha512-y"]' });
  expect(lockfileChange(before, bump).effect).toBe('lint-type');
  expect(lockfileChange(elsewhere(before), elsewhere(bump)).effect).toBe('every-group');
  expect(lockfileChange(before, elsewhere(before)).effect).toBe('every-group');
  const settings = phoneLock({}, { phone }).replace(
    '"packages":',
    '"overrides":{"debug":"4.2.0"},"packages":',
  );
  expect(lockfileChange(before, settings).effect).toBe('every-group');
  expect(lockfileChange(before, '{ "packages": ').effect).toBe('every-group');
});

test("a root package's range counts by its section, and a package moved into the runtime dependencies runs every group", () => {
  expect(lockfileChange(BASE, lock({}, { eslint: '^9.1' })).effect).toBe('lint-type');
  const manifest = (
    sections: Record<string, Record<string, string>>,
    extra: Record<string, unknown> = {},
  ): string =>
    JSON.stringify({ name: 'app', scripts: { lint: 'bun scripts/lint.ts' }, ...sections, ...extra }, null, 2);
  const before = manifest({
    dependencies: { react: '19.0.0' },
    devDependencies: { eslint: '^9', supertool: '^6' },
  });
  const change = (sections: Record<string, Record<string, string>>, extra?: Record<string, unknown>) =>
    packageJsonChange(before, manifest(sections, extra));
  expect(
    change({ dependencies: { react: '19.0.0' }, devDependencies: { eslint: '^9.1', supertool: '^6' } })
      .effect,
  ).toBe('lint-type');
  expect(
    change({ dependencies: { react: '19.0.0' }, devDependencies: { eslint: '^9', supertool: '^6.1' } })
      .effect,
  ).toBe('tooling');
  // Every `playwright-` package loads in the browser groups, however many hyphens its name has.
  expect(
    change({
      dependencies: { react: '19.0.0' },
      devDependencies: { eslint: '^9', supertool: '^6', 'playwright-aws-lambda': '^0.11' },
    }).effect,
  ).toBe('every-group');
  // An alias counts by its target too.
  expect(
    change({
      dependencies: { react: '19.0.0' },
      devDependencies: { eslint: '^9', supertool: '^6', pw: 'npm:playwright@1.62.0' },
    }).effect,
  ).toBe('every-group');
  expect(
    change({ dependencies: { react: '19.0.0', eslint: '^9' }, devDependencies: { supertool: '^6' } }),
  ).toEqual({
    effect: 'every-group',
    reason: 'package.json: runtime dependency eslint',
    integrationDependency: 'package.json: runtime dependency eslint',
  });
  // A runtime dependency counts by its key, whatever its range says.
  expect(
    change({
      dependencies: { react: '19.0.0', 'left-pad': '' },
      devDependencies: { eslint: '^9', supertool: '^6' },
    }),
  ).toEqual({
    effect: 'every-group',
    reason: 'package.json: runtime dependency left-pad',
    integrationDependency: 'package.json: runtime dependency left-pad',
  });
  const scripts = packageJsonChange(
    before,
    before.replace('bun scripts/lint.ts', 'bun scripts/lint.ts --fix'),
  );
  expect(scripts).toEqual({ effect: 'tooling', reason: 'package.json: package scripts' });
  for (const key of ['overrides', 'patchedDependencies', 'imports', 'browserslist'])
    expect(
      change(
        { dependencies: { react: '19.0.0' }, devDependencies: { eslint: '^9', supertool: '^6' } },
        { [key]: {} },
      ),
    ).toEqual({ effect: 'every-group', reason: `package.json: package.json key ${key}` });
  expect(packageJsonChange(before, '{')).toEqual({
    effect: 'every-group',
    reason: 'package.json cannot be read',
  });
  expect(packageJsonChange(before, JSON.stringify(JSON.parse(before)))).toEqual({
    effect: 'lint-type',
    reason: 'package.json: no package moved',
  });
});

test("the repository's own lock classifies a moved package by its real installers", () => {
  const real = readFileSync(join(root, 'bun.lock'), 'utf8');
  const bump = (name: string): string => {
    const line = new RegExp(
      `^    "${name.replace('/', '\\/')}": \\["${name.replace('/', '\\/')}@([^"]+)"`,
      'm',
    );
    expect(real).toMatch(line);
    return real.replace(line, (match, version: string) => match.replace(`@${version}"`, `@${version}-next"`));
  };
  expect(lockfileChange(real, bump('eslint-plugin-jsx-a11y')).effect).toBe('lint-type');
  expect(lockfileChange(real, bump('knip')).effect).toBe('lint-type');
  // Runtime packages declare it as a peer, yet a declaration package loads nowhere.
  expect(lockfileChange(real, bump('@types/react'))).toEqual({
    effect: 'lint-type',
    reason: 'bun.lock: @types/react, type declarations only',
  });
  // The quarantine report's parser declares eslint as a peer it never loads (UNLOADED_PEERS).
  const loads = spawnSync(
    'grep',
    ['-rlE', `(require\\(|from )['"]eslint['"/]`, join(root, 'node_modules/@typescript-eslint/parser/dist')],
    { encoding: 'utf8' },
  );
  expect([loads.status, loads.stdout]).toEqual([1, '']);
  expect(lockfileChange(real, bump('eslint')).effect).toBe('lint-type');
  // A package only a runtime dependency installs runs every group.
  expect(lockfileChange(real, bump('@radix-ui/react-primitive')).effect).toBe('every-group');
  expect(lockfileChange(real, bump('next')).effect).toBe('every-group');
  expect(lockfileChange(real, bump('playwright-core')).effect).toBe('every-group');
  expect(lockfileChange(real, bump('tailwindcss')).effect).toBe('every-group');
  expect(lockfileChange(real, bump('fake-indexeddb')).effect).toBe('tooling');
  // Only the phone app installs these; it shares React with the web.
  expect(lockfileChange(real, bump('expo')).effect).toBe('lint-type');
  expect(lockfileChange(real, bump('react-native')).effect).toBe('lint-type');
  expect(lockfileChange(real, bump('react')).effect).toBe('every-group');
  // Any change to an entry's metadata moves its package, not only its version or dependency maps.
  const bin = '"bin": { "next": "./dist/bin/next" }';
  expect(real).toContain(bin);
  expect(lockfileChange(real, real.replace(bin, '"bin": { "next": "./dist/bin/next-moved" }'))).toEqual({
    effect: 'every-group',
    reason: 'bun.lock: next through runtime dependency next',
    integrationDependency: 'bun.lock: next through runtime dependency next',
  });
});

test('a lint or type package is loaded only by the lint configuration, its rules, the knip configuration, the static gate scripts and unit tests', () => {
  const allowed = (file: string): boolean =>
    file === 'eslint.config.mjs' ||
    file === 'knip.ts' ||
    file === 'scripts/lint.ts' ||
    file === 'scripts/check-changed.ts' ||
    file.startsWith('eslint-rules/') ||
    /\.test\.[cm]?[jt]sx?$/.test(file);
  const files = execFileSync('git', ['ls-files', '*.ts', '*.tsx', '*.mjs', '*.js', '*.cjs'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((file) => file && !allowed(file));
  const packageOf = (specifier: string): string =>
    specifier
      .split('/')
      .slice(0, specifier.startsWith('@') ? 2 : 1)
      .join('/');
  const loads = files.flatMap((file) => {
    const source = readFileSync(join(root, file), 'utf8');
    const specifiers = [
      ...source.matchAll(
        /(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|^import\s+)['"]([^'"./][^'"]*)['"]/gm,
      ),
      ...source.matchAll(/node_modules\/(?:\.bin\/)?((?:@[\w.-]+\/)?[\w.-]+)/g),
    ].map((match) => packageOf(match[1] ?? ''));
    return specifiers.filter((name) => LINT_AND_TYPE_PACKAGES.test(name)).map((name) => `${file}: ${name}`);
  });
  expect(loads).toEqual([]);
  // A package script that runs one is a static gate.
  const scripts = z
    .object({ scripts: z.record(z.string(), z.string()) })
    .parse(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))).scripts;
  const runners = Object.entries(scripts)
    .filter(([, command]) => /\b(eslint|knip|typescript7)\b/.test(command))
    .map(([name]) => name);
  expect(runners.sort()).toEqual(['typecheck', 'unused:check', 'unused:production']);
});
