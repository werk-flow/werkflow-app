// Rule test: a unit test that lists repository files its `// check:changed scans` globs do not cover fails.
// check:changed scans lib/validation/uuid.ts packages/contracts/{package.json,src/uuid.ts}
import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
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
  [
    'ls-tree -r, whose first word names the tree',
    ['ls-tree', '-r', '--name-only', 'HEAD', 'lib'],
    ['/r/lib'],
  ],
  ['grep without pathspecs', ['grep', '-l', 'createClient'], ['/r']],
  ['grep with pathspecs after --', ['grep', '-l', 'x', '--', 'docs'], ['/r/docs']],
  ['other pathspec magic, read as the whole folder', ['ls-files', ':(glob)lib/**'], ['/r']],
  ['ls-tree with -r bundled', ['ls-tree', '-rz', 'HEAD', 'lib'], ['/r/lib']],
  ['a command that lists nothing', ['status', '--short'], []],
])('git lists the paths of %s, and the folders below them', (_, args, paths) => {
  expect(gitListedPaths(args, '/r', '/r')).toEqual(
    paths.map((path) => ({ path, recursive: true, excluded: [] })),
  );
});

test('ls-tree without -r lists only the first level', () => {
  expect(gitListedPaths(['ls-tree', '--name-only', 'HEAD', 'lib'], '/r', '/r')).toEqual([
    { path: '/r/lib', recursive: false, excluded: [] },
  ]);
});

test('pathspecs with top magic start at the repository top, not the folder git runs in', () => {
  expect(gitListedPaths(['ls-files', '--', ':/lib', ':(top,glob)docs/*.md'], '/r/sub', '/r')).toEqual([
    { path: '/r/lib', recursive: true, excluded: [] },
    { path: '/r/docs', recursive: true, excluded: [] },
  ]);
});

test('exclusions leave their folders out of the other pathspecs, and alone list the rest', () => {
  expect(
    gitListedPaths(['ls-files', '--', 'lib', ':!lib/ai', ':^lib/x', ':(exclude,top)lib/y'], '/r/sub', '/r'),
  ).toEqual([
    { path: '/r/sub/lib', recursive: true, excluded: ['/r/sub/lib/ai', '/r/sub/lib/x', '/r/lib/y'] },
  ]);
  expect(gitListedPaths(['ls-files', ':(exclude)docs'], '/r', '/r')).toEqual([
    { path: '/r', recursive: true, excluded: ['/r/docs'] },
  ]);
});

test.each([
  ['a shell script', ['sh', '-c', 'git ls-files lib | wc -l'], ['/r/lib']],
  [
    'a shell script after other options',
    ['bash', '-e', '-o', 'pipefail', '-c', 'git ls-files lib'],
    ['/r/lib'],
  ],
  ['a git found by its path', ['/usr/bin/git', 'ls-files'], ['/r']],
  ['a git env runs', ['env', '-i', '-u', 'HOME', 'LC_ALL=C', 'git', 'ls-files', 'docs'], ['/r/docs']],
  ['a git env runs in another folder', ['env', '--chdir', 'sub', 'git', 'ls-files', 'docs'], ['/r/sub/docs']],
  ['a git env runs inside a shell script', ['sh', '-c', 'env -u HOME git ls-files lib'], ['/r/lib']],
  ['an echo of git', ['echo', 'git ls-files'], []],
  ['a shell running a file', ['bash', 'script.sh', '-c'], []],
])('%s lists like git itself', (_, words, paths) => {
  expect(commandListings(words, '/r', '/r')).toEqual(
    paths.map((path) => ({ path, recursive: true, excluded: [] })),
  );
});

// Under an AI agent (CLAUDECODE, REPL_ID or AGENT set), Bun leaves out the `(pass)` lines, so the
// probes run without those variables.
const agentVariables = new Set(['CLAUDECODE', 'REPL_ID', 'AGENT']);
const probeEnvironment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !agentVariables.has(name)),
);

/** Runs probe test files through the unit runner, which loads the preload and its guard. */
async function runProbes(...probes: string[]): Promise<{ code: number; output: string }> {
  return runProbesWith({}, ...probes);
}

async function runProbesWith(
  environment: Record<string, string>,
  ...probes: string[]
): Promise<{ code: number; output: string }> {
  const child = Bun.spawn([process.execPath, 'scripts/run-unit-tests.ts', ...probes], {
    cwd: repositoryRoot,
    env: { ...probeEnvironment, ...environment },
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
      `// check:changed scans supabase/migrations/* supabase/{functions,templates}/** tests/*/support/*.ts package.json
import { test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { $ } from 'bun';
test('lists its migrations', async () => {
  readdirSync(root + '/supabase/migrations');
  readdirSync(root + '/supabase/migrations', { recursive: true });
  readdirSync(root + '/supabase/functions', { recursive: true });
  [...new Bun.Glob('tests/*/support/*.ts').scanSync({ cwd: root })];
  [...new Bun.Glob('package.json').scanSync({ cwd: root })];
  execFileSync('git', ['ls-files', '--', 'supabase', ':!supabase/tests'], { cwd: root });
  execFileSync('git', ['ls-files', '--', 'supabase/functions', ':!supabase/functions/_shared'], { cwd: root });
  execFileSync('git', ['ls-files', '--', 'supabase/migrations'], { cwd: root });
  [...new Bun.Glob('*.sql').scanSync({ cwd: root + '/supabase/migrations' })];
  [...new Bun.Glob('{supabase/migrations/**/*.sql,node_modules/**}').scanSync({ cwd: root })];
  $.cwd(root);
  await $\`git ls-files supabase/migrations\`.quiet();
  $.cwd(undefined);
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
import { $ } from 'bun';
import { listProductSources } from ${JSON.stringify(join(repositoryRoot, 'lib/conventions/product-sources'))};
import { documents } from './helper';
test('lists a temporary and an ignored folder, through a declaring helper and the product walker, and no missing path or unstarted shell', async () => {
  readdirSync(tmpdir());
  void $\`git ls-files supabase/tests\`.cwd(root);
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
test('lists', () => { spawnSync('git', ['ls-files', '-z', 'tests'], { cwd: root + '/supabase' }); });`,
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
test('lists', async () => {
  await $\`git grep -l -E \${'serve|Deno'} -- functions\`.cwd(root + '/supabase').nothrow().quiet();
});`,
  );
  const walking = probe(
    folder,
    'walking.test.ts',
    `import { test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { listProductSources } from ${JSON.stringify(join(repositoryRoot, 'lib/conventions/product-sources'))};
test('walks after the product walker', () => { listProductSources(['hooks']); readdirSync(root + '/hooks'); });`,
  );
  const recursive = probe(
    folder,
    'recursive.test.ts',
    `// check:changed scans supabase/migrations/*
import { test } from 'bun:test';
import { readdirSync } from 'node:fs';
test('walks', () => { readdirSync(root + '/supabase', { recursive: true }); });`,
  );
  const copying = probe(
    folder,
    'copying.test.ts',
    `import { test } from 'bun:test';
import { cpSync } from 'node:fs';
import { join } from 'node:path';
test('copies', () => { cpSync(root + '/supabase/tests', join(${JSON.stringify(folder)}, 'copy'), { recursive: true }); });`,
  );
  const deep = probe(
    folder,
    'deep.test.ts',
    `// check:changed scans supabase/migrations/* hooks/**
import { test } from 'bun:test';
test('scans', () => { [...new Bun.Glob('{hooks,supabase}/**/*.sql').scanSync({ cwd: root })]; });`,
  );
  const defaulting = probe(
    folder,
    'defaulting.test.ts',
    `import { test } from 'bun:test';
import { $ } from 'bun';
test('lists', async () => {
  const shell = $.cwd(root + '/supabase');
  await shell\`git ls-files tests\`.quiet();
  $.cwd(undefined);
});`,
  );
  const raw = probe(
    folder,
    'raw.test.ts',
    `import { test } from 'bun:test';
import { $ } from 'bun';
test('lists', async () => { await $\`git ls-files \${{ raw: 'supabase/templates' }}\`.cwd(root).quiet(); });`,
  );
  const segments = probe(
    folder,
    'segments.test.ts',
    `// check:changed scans tests/golden/support/*.ts
import { test } from 'bun:test';
test('scans', () => { [...new Bun.Glob('tests/*/support/*.ts').scanSync({ cwd: root })]; });`,
  );
  const matching = probe(
    folder,
    'matching.test.ts',
    `// check:changed scans tests/**/*.ts
import { test } from 'bun:test';
test('scans', () => { [...new Bun.Glob('tests/**/*.json').scanSync({ cwd: root })]; });`,
  );
  const matchingAsync = probe(
    folder,
    'matching-async.test.ts',
    `// check:changed scans tests/golden/*.ts
import { test } from 'bun:test';
test('scans', async () => { await Array.fromAsync(new Bun.Glob('golden/*.json').scan(root + '/tests')); });`,
  );
  const negated = probe(
    folder,
    'negated.test.ts',
    `// check:changed scans {!hooks,foo}/**
import { test } from 'bun:test';
test('scans', () => { [...new Bun.Glob('tests/**/*.json').scanSync({ cwd: root })]; });`,
  );
  const run = await runProbes(
    negated,
    matching,
    matchingAsync,
    reading,
    listing,
    scanning,
    awaiting,
    shell,
    walking,
    recursive,
    copying,
    deep,
    defaulting,
    segments,
    raw,
  );
  expect(run.output).toContain(`[unit-listings] ${raw} lists supabase/templates and the folders below it`);
  expect(run.output).toContain(
    `[unit-listings] ${defaulting} lists supabase/tests and the folders below it ($\`git ls-files tests\`)`,
  );
  expect(run.output).toContain(
    `[unit-listings] ${segments} lists tests and the folders below it (Glob.scanSync), which no // check:changed scans glob covers at tests/`,
  );
  expect(run.code, run.output).toBe(1);
  expect(run.output).toContain(
    `[unit-listings] ${matching} lists tests/golden/route-renders.json (Glob.scanSync), which no // check:changed scans glob matches. Declare it, narrowed to what the test reads: // check:changed scans tests/**/*.json`,
  );
  expect(run.output).toContain(
    `[unit-listings] ${negated} lists tests/golden/route-renders.json (Glob.scanSync), which no // check:changed scans glob matches. Declare it, narrowed to what the test reads: // check:changed scans tests/**/*.json`,
  );
  expect(run.output).toContain(
    `[unit-listings] ${matchingAsync} lists tests/golden/route-renders.json (Glob.scan), which no // check:changed scans glob matches. Declare it, narrowed to what the test reads: // check:changed scans tests/golden/*.json`,
  );
  expect(run.output).toContain(`[unit-listings] ${walking} lists hooks (readdirSync)`);
  expect(run.output).toContain(
    `[unit-listings] ${recursive} lists supabase and the folders below it (readdirSync), which no // check:changed scans glob covers at supabase/`,
  );
  expect(run.output).toContain(
    `[unit-listings] ${copying} lists supabase/tests and the folders below it (cpSync)`,
  );
  expect(run.output).toContain(
    `[unit-listings] ${deep} lists supabase and the folders below it (Glob.scanSync)`,
  );
  expect(run.output).toContain(`[unit-listings] ${scanning} lists hooks (Glob.scanSync)`);
  expect(run.output).toContain(`[unit-listings] ${awaiting} lists public (readdir)`);
  expect(run.output).toContain(
    `[unit-listings] ${shell} lists supabase/functions and the folders below it ($\`git grep -l -E `,
  );
  expect(run.output).toContain(
    `[unit-listings] ${reading} lists supabase/migrations (readdirSync), which no // check:changed scans glob covers. Declare it, narrowed to what the test reads: // check:changed scans supabase/migrations/**`,
  );
  expect(run.output).toContain(
    `[unit-listings] ${listing} lists supabase/tests and the folders below it (git: git ls-files -z tests)`,
  );
});

test('a read its globs, imports, walked roots or spelled path select passes, as does one of a temporary or ignored file', async () => {
  const folder = temporaryDirectory('read-guard-pass-');
  writeFileSync(
    join(folder, 'helper.ts'),
    `// check:changed scans CLAUDE.md
import { readFileSync } from 'node:fs';
export const instructions = (root: string) => readFileSync(root + '/CLAUDE.md', 'utf8');`,
  );
  const imported = relative(folder, join(repositoryRoot, 'lib/testing/runner/tracked-files'));
  const temporary = join(folder, 'notes.txt');
  writeFileSync(temporary, 'notes');
  const declared = probe(
    folder,
    'declared.test.ts',
    `// check:changed scans docs/README.md supabase/*.toml package.json app/api/ki/threads/\\[threadId\\]/turns/route.ts
import { test } from 'bun:test';
import { readFileSync, readFile, promises } from 'node:fs';
import { readFile as readLater } from 'node:fs/promises';
import { join } from 'node:path';
import { listProductSources } from ${JSON.stringify(join(repositoryRoot, 'lib/conventions/product-sources'))};
import { trackedFiles } from ${JSON.stringify(`./${imported}`)};
import { instructions } from './helper';
test('reads what selects it', async () => {
  readFileSync(root + '/docs/README.md', 'utf8');
  await readLater(root + '/supabase/config.toml', 'utf8');
  await promises.readFile(root + '/package.json');
  await new Promise((done) => readFile(root + '/docs/README.md', done));
  await Bun.file(root + '/package.json').json();
  await Bun.file(root + '/app/api/ki/threads/[threadId]/turns/route.ts').text();
  void trackedFiles;
  readFileSync(${JSON.stringify(join(repositoryRoot, 'lib/testing/runner/tracked-files.ts'))});
  instructions(root);
  listProductSources(['hooks']);
  readFileSync(root + '/hooks/use-active-jobs.ts');
  readFileSync(join(root, 'docs/technical/testing.md'));
  readFileSync(${JSON.stringify(temporary)});
  await Bun.file(root + '/node_modules/typescript/package.json').text();
  await promises.readFile(new URL('https://example.test/x')).catch(() => undefined);
  await promises.readFile(new URL('file:///tmp/a%2Fa')).catch(() => undefined);
  await new File(['not a path'], ['AGENTS', 'md'].join('.')).text();
});`,
  );
  const run = await runProbes(declared);
  expect(run.output).not.toContain('[unit-reads]');
  expect(run.code, run.output).toBe(0);
});

test('a read of the source of a workspace package import passes', async () => {
  const folder = temporaryDirectory('read-guard-workspace-');
  const imported = relative(folder, join(repositoryRoot, 'lib/validation/uuid'));
  const reading = probe(
    folder,
    'reading-workspace.test.ts',
    `import { test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { isUuid } from ${JSON.stringify(`./${imported}`)};
test('reads the workspace source re-exported by the app', () => {
  void isUuid;
  readFileSync(root + '/packages/contracts/src/uuid.ts');
});`,
  );
  const run = await runProbes(reading);
  expect(run.code, run.output).toBe(0);
});

test('an undeclared readFileSync, Bun.file read and promise read fail, naming the file, the path and a glob', async () => {
  const folder = temporaryDirectory('read-guard-fail-');
  const reading = probe(
    folder,
    'reading.test.ts',
    `import { test } from 'bun:test';
import { readFileSync } from 'node:fs';
test('reads', () => {
  readFileSync(root + '/docs/README.md', 'utf8');
  readFileSync(root + '/package.json', 'utf8');
});`,
  );
  const bunFile = probe(
    folder,
    'bun-file.test.ts',
    `import { test } from 'bun:test';
test('reads', async () => { await Bun.file(root + '/app/api/ki/threads/[threadId]/turns/route.ts').text(); });`,
  );
  const awaiting = probe(
    folder,
    'awaiting.test.ts',
    `// check:changed scans supabase/migrations/*
import { test } from 'bun:test';
import { readFile } from 'node:fs/promises';
test('reads', async () => { await readFile(root + '/supabase/config.toml', 'utf8'); });`,
  );
  const promised = probe(
    folder,
    'promised.test.ts',
    `import { test } from 'bun:test';
import { promises } from 'node:fs';
test('reads', async () => { await promises.readFile(root + '/package.json'); });`,
  );
  const walked = probe(
    folder,
    'walked.test.ts',
    `import { test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { listProductSources } from ${JSON.stringify(join(repositoryRoot, 'lib/conventions/product-sources'))};
test('reads outside the walked root', () => { listProductSources(['hooks']); readFileSync(root + '/components/ui/button.tsx'); });`,
  );
  const rereading = probe(
    folder,
    'rereading.test.ts',
    `import { test } from 'bun:test';
import { readFileSync } from 'node:fs';
test('reads what an earlier file read', () => { readFileSync(root + '/docs/README.md', 'utf8'); });`,
  );
  const listed = probe(
    folder,
    'listed.test.ts',
    `// check:changed scans hooks/*.tsx
import { test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
test('reads a file of a root it listed without the walker', () => {
  readdirSync(root + '/hooks');
  readFileSync(root + '/hooks/use-active-jobs.ts');
});`,
  );
  const namedInLib = probe(
    folder,
    'named-in-lib.test.ts',
    `import { test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
test('reads a lib file it spells', () => { readFileSync(join(root, 'lib/testing/runner/error-code.ts')); });`,
  );
  const streaming = probe(
    folder,
    'streaming.test.ts',
    `import { test } from 'bun:test';
import { createReadStream } from 'node:fs';
test('streams', () => { createReadStream(root + '/package.json').destroy(); });`,
  );
  const calling = probe(
    folder,
    'calling.test.ts',
    `import { test } from 'bun:test';
import { readFile } from 'node:fs';
test('reads with a callback', async () => { await new Promise((done) => readFile(root + '/package.json', done)); });`,
  );
  const errorCode = relative(folder, join(repositoryRoot, 'lib/testing/runner/error-code'));
  const spelledImport = probe(
    folder,
    'spelled-import.test.ts',
    `import { test } from 'bun:test';
import { readFileSync } from 'node:fs';
const fixture = "import { errorCode } from './${errorCode}';";
test('reads a module only a fixture string imports', () => {
  void fixture;
  readFileSync(root + '/lib/testing/runner/error-code.ts');
});`,
  );
  const run = await runProbes(
    reading,
    rereading,
    bunFile,
    awaiting,
    promised,
    walked,
    listed,
    namedInLib,
    streaming,
    calling,
    spelledImport,
  );
  expect(run.code, run.output).toBe(1);
  expect(run.output).not.toContain(`${reading} reads package.json`);
  expect(run.output).toContain(`[unit-reads] ${rereading} reads docs/README.md (readFileSync)`);
  expect(run.output).toContain(`[unit-reads] ${listed} reads hooks/use-active-jobs.ts (readFileSync)`);
  expect(run.output).toContain(
    `[unit-reads] ${namedInLib} reads lib/testing/runner/error-code.ts (readFileSync)`,
  );
  expect(run.output).toContain(
    `[unit-reads] ${spelledImport} reads lib/testing/runner/error-code.ts (readFileSync)`,
  );
  expect(run.output).toContain(`[unit-reads] ${streaming} reads package.json (createReadStream)`);
  expect(run.output).toContain(`[unit-reads] ${calling} reads package.json (readFile)`);
  expect(run.output).toContain(
    `[unit-reads] ${reading} reads docs/README.md (readFileSync), which no // check:changed scans glob matches. Declare it, narrowed to what the test reads: // check:changed scans docs/README.md`,
  );
  expect(run.output).toContain(
    `[unit-reads] ${bunFile} reads app/api/ki/threads/[threadId]/turns/route.ts (Bun.file().text), which no // check:changed scans glob matches. Declare it, narrowed to what the test reads: // check:changed scans app/api/ki/threads/\\[threadId\\]/turns/route.ts`,
  );
  expect(run.output).toContain(`[unit-reads] ${awaiting} reads supabase/config.toml (readFile)`);
  expect(run.output).toContain(`[unit-reads] ${promised} reads package.json (readFile)`);
  expect(run.output).toContain(`[unit-reads] ${walked} reads components/ui/button.tsx (readFileSync)`);
});

test('a read fails its file when git cannot list the repository files, instead of passing unchecked', async () => {
  const folder = temporaryDirectory('read-guard-git-');
  const reading = probe(
    folder,
    'reading.test.ts',
    `import { test } from 'bun:test';
import { readFileSync } from 'node:fs';
test('reads', () => { readFileSync(root + '/package.json', 'utf8'); });`,
  );
  const run = await runProbesWith({ GIT_DIR: join(folder, 'no-repository') }, reading);
  expect(run.code, run.output).toBe(1);
  expect(run.output).toContain('[unit-listings] git ls-files failed');
});

test('a failed file list leaves the same read unchecked so it still throws', async () => {
  const folder = temporaryDirectory('read-guard-git-repeat-');
  const reading = probe(
    folder,
    'reading-after-git-failure.test.ts',
    `import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
test('both reads fail when neither can list the repository files', () => {
  const read = () => readFileSync(root + '/package.json', 'utf8');
  expect(read).toThrow('[unit-listings] git ls-files failed');
  expect(read).toThrow('[unit-listings] git ls-files failed');
});`,
  );
  const run = await runProbesWith({ GIT_DIR: join(folder, 'no-repository') }, reading);
  expect(run.code, run.output).toBe(0);
});
