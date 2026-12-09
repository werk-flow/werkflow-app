// Rule test: a unit test that lists repository files its `// check:changed scans` globs do not cover fails.
import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';
import {
  commandListings,
  covers,
  declaredGlobs,
  expandedBraces,
  gitListedPaths,
} from './repository-listing-guard';

const repositoryRoot = resolve(import.meta.dir, '../../..');

test('a file declares the globs of each of its scan lines', () => {
  expect(
    declaredGlobs('// check:changed scans app/** lib/*.ts\nx;\n// check:changed scans docs/*.md\n'),
  ).toEqual(['app/**', 'lib/*.ts', 'docs/*.md']);
});

test('braces spell out every pattern, also nested and across folders', () => {
  expect(expandedBraces('{app,lib}/**/*.{ts,tsx}')).toEqual([
    'app/**/*.ts',
    'app/**/*.tsx',
    'lib/**/*.ts',
    'lib/**/*.tsx',
  ]);
  expect(expandedBraces('a{,b{c,d}}')).toEqual(['a', 'abc', 'abd']);
});

test.each([
  ['the folder its files lie in', 'supabase/migrations/*', 'supabase/migrations'],
  ['a folder above them', 'supabase/migrations/*', 'supabase'],
  ['the repository root', 'supabase/migrations/*', ''],
  ['a folder under a ** segment', '{app,components}/**', 'app/(app)/auftraege'],
  ['a folder a segment pattern matches', 'tests/*/support/*.ts', 'tests/golden/support'],
  ['the folder a single file lies in', 'lib/testing/runner/tracked-files.ts', 'lib/testing/runner'],
])('a glob covers a listing of %s', (_, glob, folder) => {
  expect(covers([glob], folder)).toBe(true);
});

test.each([
  ['a sibling folder', 'supabase/migrations/*', 'supabase/tests'],
  ['a folder below the depth it matches', 'supabase/migrations/*', 'supabase/migrations/archive'],
  ['a folder outside its braces', '{app,components}/**', 'lib'],
  [
    'a file it names, read as a folder',
    'lib/testing/runner/tracked-files.ts',
    'lib/testing/runner/tracked-files.ts',
  ],
])('a glob does not cover a listing of %s', (_, glob, folder) => {
  expect(covers([glob], folder)).toBe(false);
});

test('a git pathspec may name a file the glob matches', () => {
  expect(covers(['lib/testing/runner/tracked-files.ts'], 'lib/testing/runner/tracked-files.ts', true)).toBe(
    true,
  );
  expect(covers(['lib/testing/runner/tracked-files.ts'], 'lib/testing/runner/other.ts', true)).toBe(false);
});

test.each([
  ['ls-files with pathspecs after --', ['ls-files', '-z', '--', 'lib', 'app/*.ts'], ['/r/lib', '/r/app']],
  ['ls-files with plain pathspecs and an option value', ['ls-files', '-x', '*.md', 'docs'], ['/r/docs']],
  ['ls-files in the folder -C names', ['-C', 'sub', '--no-pager', 'ls-files'], ['/r/sub']],
  ['ls-tree, whose first word names the tree', ['ls-tree', '-r', '--name-only', 'HEAD', 'lib'], ['/r/lib']],
  ['grep without pathspecs', ['grep', '-l', 'createClient'], ['/r']],
  ['grep with pathspecs after --', ['grep', '-l', 'x', '--', 'docs'], ['/r/docs']],
  ['a pathspec with magic', ['ls-files', ':(exclude)docs'], ['/r']],
  ['a command that lists nothing', ['status', '--short'], []],
])('git lists the paths of %s', (_, args, paths) => {
  expect(gitListedPaths(args, '/r')).toEqual(paths);
});

test('a shell script and a git found by its path list like git itself', () => {
  expect(commandListings(['sh', '-c', 'git ls-files lib | wc -l'], '/r')).toEqual(['/r/lib']);
  expect(commandListings(['/usr/bin/git', 'ls-files'], '/r')).toEqual(['/r']);
  expect(commandListings(['echo', 'git ls-files'], '/r')).toEqual([]);
});

// Under an AI agent (CLAUDECODE, REPL_ID or AGENT set), Bun leaves out the `(pass)` lines, so the
// probes run without those variables.
const agentVariables = new Set(['CLAUDECODE', 'REPL_ID', 'AGENT']);
const probeEnvironment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !agentVariables.has(name)),
);

/** Runs probe test files through the unit runner, which loads the preload and its guard. */
async function runProbes(...probes: string[]): Promise<{ code: number; output: string }> {
  const child = Bun.spawn([process.execPath, 'scripts/run-unit-tests.ts', ...probes], {
    cwd: repositoryRoot,
    env: probeEnvironment,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [code, output] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  return { code, output };
}

function probe(folder: string, name: string, text: string): string {
  const path = join(folder, name);
  writeFileSync(path, `${text}\nconst root = ${JSON.stringify(repositoryRoot)};\n`);
  return path;
}

test('a listing its own or a helper’s globs cover passes, as does one of a temporary or ignored folder', async () => {
  const folder = temporaryDirectory('listing-guard-pass-');
  writeFileSync(
    join(folder, 'helper.ts'),
    `// check:changed scans docs/technical/*.md
import { readdirSync } from 'node:fs';
export const documents = (root: string) => readdirSync(root + '/docs/technical');`,
  );
  const probes = [
    probe(
      folder,
      'declared.test.ts',
      `// check:changed scans supabase/migrations/*
import { test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
test('lists its migrations', () => {
  readdirSync(root + '/supabase/migrations');
  execFileSync('git', ['ls-files', '--', 'supabase/migrations'], { cwd: root });
  [...new Bun.Glob('*.sql').scanSync({ cwd: root + '/supabase/migrations' })];
});`,
    ),
    probe(
      folder,
      'temporary.test.ts',
      `import { test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { listProductSources } from ${JSON.stringify(join(repositoryRoot, 'lib/conventions/product-sources'))};
import { documents } from './helper';
test('lists a temporary and an ignored folder, through a declaring helper and the product walker, and no missing path', async () => {
  readdirSync(tmpdir());
  await readdir(root + '/node_modules/.bin');
  documents(root);
  listProductSources(['hooks']);
  execFileSync('git', ['ls-files', '--', 'no/such/folder'], { cwd: root });
});`,
    ),
  ];
  const run = await runProbes(...probes);
  expect(run.output).not.toContain('[unit-listings]');
  expect(run.code, run.output).toBe(0);
});

test('an undeclared directory read, git listing, Glob scan and shell listing fail, naming the file, the path and a glob', async () => {
  const folder = temporaryDirectory('listing-guard-fail-');
  const reading = probe(
    folder,
    'reading.test.ts',
    `import { test } from 'bun:test';
import { readdirSync } from 'node:fs';
test('walks', () => { readdirSync(root + '/supabase/migrations'); });`,
  );
  const listing = probe(
    folder,
    'listing.test.ts',
    `// check:changed scans docs/**
import { test } from 'bun:test';
import { spawnSync } from 'node:child_process';
test('lists', () => { spawnSync('git', ['ls-files', '-z', 'supabase/tests'], { cwd: root }); });`,
  );
  const scanning = probe(
    folder,
    'scanning.test.ts',
    `import { test } from 'bun:test';
import { Glob } from 'bun';
test('scans', () => { [...new Glob('*.ts').scanSync({ cwd: root + '/hooks' })]; });`,
  );
  const awaiting = probe(
    folder,
    'awaiting.test.ts',
    `import { test } from 'bun:test';
import { readdir } from 'node:fs/promises';
test('walks', async () => { await readdir(root + '/public'); });`,
  );
  const shell = probe(
    folder,
    'shell.test.ts',
    `import { test } from 'bun:test';
import { $ } from 'bun';
test('lists', async () => { await $\`git ls-files supabase/functions\`.cwd(root).quiet(); });`,
  );
  const run = await runProbes(reading, listing, scanning, awaiting, shell);
  expect(run.code, run.output).toBe(1);
  expect(run.output).toContain(`[unit-listings] ${scanning} lists hooks (Glob.scanSync)`);
  expect(run.output).toContain(`[unit-listings] ${awaiting} lists public (readdir)`);
  expect(run.output).toContain(
    `[unit-listings] ${shell} lists supabase/functions ($\`git ls-files supabase/functions\`)`,
  );
  expect(run.output).toContain(
    `[unit-listings] ${reading} lists supabase/migrations (readdirSync), which no // check:changed scans glob covers. Declare it, narrowed to what the test reads: // check:changed scans supabase/migrations/**`,
  );
  expect(run.output).toContain(
    `[unit-listings] ${listing} lists supabase/tests (git: git ls-files -z supabase/tests)`,
  );
});
