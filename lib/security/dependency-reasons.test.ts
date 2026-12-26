// check:changed scans package.json {apps,packages}/*/package.json bun.lock bunfig.toml lib/security/dependency-reasons.json
// Rule test: a new direct dependency names its reason, and Bun refuses a freshly published version.
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { dependencyReasonProblems, type Manifests } from '../testing/publication/new-dependencies';
import { committedFileText, publicationBase } from '../testing/publication/shrink-only-lists';
import { temporaryDirectory } from '../testing/temporary-directory';

const repositoryRoot = resolve(import.meta.dir, '../..');
const read = (file: string): string => readFileSync(join(repositoryRoot, file), 'utf8');

/** Every workspace's manifest at a commit, a workspace that has gone since included. */
function committedManifests(commit: string): Manifests {
  const workspaces = execFileSync('git', ['ls-tree', '--name-only', commit, 'apps/', 'packages/'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
  });
  const paths = workspaces.split('\n').flatMap((folder) => (folder ? [`${folder}/package.json`] : []));
  return new Map(
    ['package.json', ...paths].map((path) => [path, committedFileText(repositoryRoot, commit, path) ?? '{}']),
  );
}

test('every direct dependency added since the merge base with main names its reason', () => {
  // The two folders this file reads: a new workspace root fails here until it is read too.
  expect(JSON.parse(read('package.json'))).toMatchObject({ workspaces: ['packages/*', 'apps/*'] });
  const paths = ['package.json', ...new Bun.Glob('{apps,packages}/*/package.json').scanSync(repositoryRoot)];
  expect(
    dependencyReasonProblems({
      base: committedManifests(publicationBase(repositoryRoot)),
      current: new Map(paths.map((path) => [path, read(path)])),
      bunfig: read('bunfig.toml'),
      lockfile: read('bun.lock'),
      reasons: read('lib/security/dependency-reasons.json'),
    }),
  ).toEqual([]);
});

type Section = Readonly<Record<string, string>>;
const SENTENCE = 'Reads the wholesaler basket as a stream; no parser we have does.';

/** The first words of each problem of a planted change to a repository that has `kept` and a phone app. */
function planted(change: {
  root?: { dependencies?: Section; trustedDependencies?: readonly string[] };
  app?: { devDependencies?: Section };
  excludes?: readonly string[];
  reasons?: { packages?: Section; trustedDependencies?: Section; ageExceptions?: Section };
}): string[] {
  const base = { dependencies: { kept: '1.0.0', '@werkflow/copy': 'workspace:*' } };
  return dependencyReasonProblems({
    base: new Map([
      ['package.json', JSON.stringify(base)],
      ['apps/mobile/package.json', '{}'],
    ]),
    current: new Map([
      ['package.json', JSON.stringify({ ...base, ...change.root })],
      ['apps/mobile/package.json', JSON.stringify(change.app ?? {})],
    ]),
    bunfig: `[install]\nminimumReleaseAgeExcludes = ${JSON.stringify(change.excludes ?? [])}\n`,
    lockfile: '{ "packages": { "fixed": ["fixed@1.2.3", "", {}, "sha512-AAAA"] } }',
    reasons: JSON.stringify({ packages: {}, trustedDependencies: {}, ageExceptions: {}, ...change.reasons }),
  }).map((problem) => problem.split('. ')[0] ?? problem);
}

test('a new package of any workspace needs a reason; a version, a workspace link or a second user does not', () => {
  const added = { app: { devDependencies: { saxes: '6.0.0' } } };
  expect(planted(added)).toEqual(['saxes is a new direct dependency (apps/mobile/package.json)']);
  expect(planted({ ...added, reasons: { packages: { saxes: SENTENCE } } })).toEqual([]);
  expect(planted({ root: { dependencies: { kept: '2.0.0' } } })).toEqual([]);
  expect(
    planted({ app: { devDependencies: { kept: '^1.0.0', '@werkflow/domain': 'workspace:*' } } }),
  ).toEqual([]);
});

test('a known name that fetches another package or leaves the npm registry is new', () => {
  expect(planted({ root: { dependencies: { kept: 'npm:@other/kept@1.0.0' } } })).toEqual([
    '@other/kept is a new direct dependency (package.json)',
  ]);
  for (const source of [
    'github:other/kept',
    'other/kept',
    'https://example.com/kept.tgz',
    'vendor.tgz',
    'vendor.tar.gz',
  ])
    expect(planted({ root: { dependencies: { kept: source } } })).toEqual([
      `kept@${source} is a new direct dependency (package.json)`,
    ]);
});

test('a new trustedDependencies entry needs its own reason', () => {
  const root = { trustedDependencies: ['kept'] };
  expect(planted({ root, reasons: {} })).toEqual(['kept may now run its install scripts (package.json)']);
  expect(planted({ root, reasons: { trustedDependencies: { kept: SENTENCE } } })).toEqual([]);
});

test('an age exception names one exact locked version and its reason', () => {
  const reasons = (entry: string) => ({ ageExceptions: { [entry]: SENTENCE } });
  expect(planted({ excludes: ['fixed@1.2.3'], reasons: reasons('fixed@1.2.3') })).toEqual([]);
  expect(planted({ excludes: ['fixed@1.2.3'] })).toEqual([
    'bunfig.toml exempts fixed@1.2.3 from the release age',
  ]);
  for (const loose of ['fixed', '@scope/fixed', 'fixed@^1.2.3', 'fixed@1.2.3 || 1.2.4'])
    expect(planted({ excludes: [loose], reasons: reasons(loose) })).toEqual([
      `bunfig.toml exempts "${loose}" from the release age`,
    ]);
  expect(planted({ excludes: ['fixed@1.2.2'], reasons: reasons('fixed@1.2.2') })).toEqual([
    'bunfig.toml exempts fixed@1.2.2 from the release age, but bun.lock does not hold it',
  ]);
});

test('a reason leaves with its dependency, and an empty one is refused', () => {
  const gone = { packages: { left: SENTENCE }, trustedDependencies: { left: SENTENCE } };
  expect(planted({ reasons: { ...gone, ageExceptions: { 'left@1.0.0': SENTENCE } } })).toEqual([
    'lib/security/dependency-reasons.json explains left, which is gone',
    'lib/security/dependency-reasons.json explains left, which is gone',
    'lib/security/dependency-reasons.json explains left@1.0.0, which is gone',
  ]);
  expect(() => planted({ reasons: { packages: { kept: 'needed' } } })).toThrow();
});

test("Bun, under the repository's bunfig.toml, never resolves a freshly published version", async () => {
  expect(Bun.TOML.parse(read('bunfig.toml'))).toMatchObject({
    install: { minimumReleaseAge: 3 * 24 * 60 * 60 },
  });
  const version = (number: string) => ({
    name: 'tool',
    version: number,
    dist: { tarball: 'http://127.0.0.1/' },
  });
  const registry = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: () =>
      Response.json({
        name: 'tool',
        'dist-tags': { latest: '1.1.0' },
        versions: { '1.0.0': version('1.0.0'), '1.1.0': version('1.1.0') },
        // Fixed instants: a future release is fresh on every day the test runs.
        time: { '1.0.0': '2020-01-01T00:00:00.000Z', '1.1.0': '2999-01-01T00:00:00.000Z' },
      }),
  });
  const install = async (range: string) => {
    const root = temporaryDirectory('bun-release-age-');
    copyFileSync(join(repositoryRoot, 'bunfig.toml'), join(root, 'bunfig.toml'));
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ name: 'fixture', dependencies: { tool: range } }),
    );
    // --lockfile-only downloads no package, and the fixture folder holds the cache of the metadata.
    const child = Bun.spawn([process.execPath, 'install', '--lockfile-only'], {
      cwd: root,
      env: {
        NODE_ENV: 'test',
        PATH: process.env.PATH,
        HOME: root,
        TMPDIR: root,
        BUN_INSTALL_CACHE_DIR: join(root, 'cache'),
        npm_config_registry: registry.url.href,
      },
      stdout: 'ignore',
      stderr: 'pipe',
    });
    const [output, exitCode] = await Promise.all([new Response(child.stderr).text(), child.exited]);
    const lock = join(root, 'bun.lock');
    return { exitCode, output, locked: existsSync(lock) ? readFileSync(lock, 'utf8') : '' };
  };
  try {
    const [range, exact] = await Promise.all([install('^1.0.0'), install('1.1.0')]);
    expect(range.exitCode, range.output).toBe(0);
    expect(range.locked).toContain('"tool@1.0.0"');
    expect(exact.exitCode, exact.output).toBe(1);
    expect(exact.output).toContain('blocked by minimum-release-age');
  } finally {
    await registry.stop(true);
  }
});
