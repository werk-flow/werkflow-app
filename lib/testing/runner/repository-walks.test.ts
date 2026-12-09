// Rule test: a unit test that lists repository files is told apart from one that lists a folder it created.
// check:changed scans lib/testing/runner/tracked-files.ts
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { NO_LISTING, repositoryListing, type Listing } from './repository-walks';

const parsed = (text: string): ts.SourceFile =>
  ts.createSourceFile('lib/a/walker.test.ts', text, ts.ScriptTarget.Latest, true);
/** A helper module `./walk` whose `walk` lists the repository and whose `list` lists its first argument. */
const helper: Listing = {
  repository: true,
  module: false,
  functions: new Set(['walk']),
  parameters: new Map([
    ['list', new Set(['0'])],
    ['run', new Set(['0.root'])],
  ]),
};
const trackedFiles = repositoryListing(
  parsed(readFileSync(join(import.meta.dir, 'tracked-files.ts'), 'utf8')),
  () => NO_LISTING,
);
/** A helper module `./loads` that lists when it loads. */
const loads: Listing = { ...NO_LISTING, repository: true, module: true };
/** A helper module `./default-walk` whose default export lists the repository. */
const defaultWalk: Listing = { ...NO_LISTING, repository: true, functions: new Set(['default']) };
const helpers = new Map([
  ['./walk', helper],
  ['./default-walk', defaultWalk],
  ['./loads', loads],
  ['./tracked-files', trackedFiles],
]);
const listingOf = (text: string): Listing =>
  repositoryListing(parsed(text), (specifier) => helpers.get(specifier) ?? NO_LISTING);
const lists = (text: string): boolean => listingOf(text).repository;

test.each([
  [
    'a recursive readdirSync from a root resolved from import.meta.dir',
    `const repositoryRoot = resolve(import.meta.dir, '../..');
function visit(relative) {
  for (const entry of readdirSync(resolve(repositoryRoot, relative), { withFileTypes: true }))
    if (entry.isDirectory()) visit(join(relative, entry.name));
}
for (const folder of ['app', 'lib']) visit(folder);`,
  ],
  ['a promise readdir under process.cwd()', `const names = await readdir(join(process.cwd(), 'app'));`],
  ['opendirSync on a relative path, which resolves against the repository', `opendirSync('supabase/tests');`],
  ['a promise opendir through the fs namespace', `const folder = await fs.opendir(__dirname);`],
  ['a reader imported under another name', `import { readdirSync as list } from 'node:fs'; list(root);`],
  ['a folder an imported constant names', `import { SNAPSHOTS } from './visual'; readdirSync(SNAPSHOTS);`],
  [
    'a walk whose path comes from a test table, which the file cannot follow',
    `test.each(['app'])('%s', (folder) => { readdirSync(folder); });`,
  ],
  [
    'a walk that also reads the repository besides a temporary folder',
    `function walk(root) { return readdirSync(root); }
walk(temporaryDirectory('x'));
walk(resolve(import.meta.dir, '../..'));`,
  ],
  [
    'running git ls-files in the repository',
    `execFileSync('git', ['ls-files', '-z'], { cwd: repositoryRoot, encoding: 'utf8' });`,
  ],
  ['running git ls-files as one command', `execSync('git ls-files -z');`],
  ['running git grep', `Bun.spawnSync(['git', 'grep', '-l', 'createClient']);`],
  ['running git ls-tree through a template', 'execSync(`git ls-tree -r --name-only ${revision}`);'],
  [
    'running git with -C, whose folder the call options do not name',
    `const repository = temporaryDirectory('x'); execFileSync('git', ['-C', folder, 'ls-files'], { cwd: repository });`,
  ],
  [
    'a local git wrapper whose launcher runs in the repository',
    `export function count(cwd) { const git = (args) => spawnSync('git', args, { cwd }); return git(['ls-files']); }
count(resolve(import.meta.dir, '../..'));`,
  ],
  [
    'a git wrapper run in the repository',
    `import { git } from './git'; git(repositoryRoot, ['ls-tree', '-r', 'HEAD']);`,
  ],
  [
    'a repository root handed to an imported helper in an object',
    `import { run } from './walk'; run({ root: process.cwd(), folder: temporaryDirectory('x') });`,
  ],
  [
    'a git subcommand an argument list holds before it runs',
    `const args = ['ls-files', '-z']; execFileSync('git', args, { cwd: temporaryDirectory('x') });`,
  ],
  ['a folder a destructuring assignment sets', `let folder; ({ folder } = load()); readdirSync(folder);`],
  ['a default export imported by its own name', `import walk from './default-walk'; walk();`],
  ['a lister a dynamic import binds', `const { walk } = await import('./walk'); walk();`],
  [
    'a lister through a dynamically imported module',
    `const helpers = await import('./walk'); helpers.walk();`,
  ],
  ['a lister handed to an array method', `import { walk } from './walk'; [0].flatMap(walk);`],
  ['a lister held in an object', `import { walk } from './walk'; const steps = { routes: walk };`],
  [
    'a folder lister called through a constant',
    `import { list } from './walk'; const read = list; read('app');`,
  ],
  [
    'a folder lister called through an object property',
    `import { list } from './walk'; const onDisk = { listUnder: list }; onDisk.listUnder('app');`,
  ],
  [
    'a folder lister called through a shorthand property',
    `import { list } from './walk'; const onDisk = { list }; onDisk.list('app');`,
  ],
  [
    'a folder lister destructured from a namespace',
    `import * as helpers from './walk'; const { list } = helpers; list('app');`,
  ],
  [
    'git grep with an argument list built away from its call',
    `const args = ['grep', '-l', 'x']; execFileSync('git', args);`,
  ],
  ['a lister held in an array', `import { walk } from './walk'; const steps = [walk];`],
  ['a lister a function returns', `import { walk } from './walk'; function pick() { return walk; }`],
  ['git ls-files in the Bun shell through Bun.$', 'await Bun.$`git ls-files -z`;'],
  [
    'git -C in the Bun shell, whatever folder the shell runs in',
    "await $`git -C ../other ls-files`.cwd(temporaryDirectory('x'));",
  ],
  [
    'a folder lister an array method hands repository folders',
    `import { list } from './walk'; ['app', 'lib'].map(list);`,
  ],
  ['a lister held under another name', `import { walk } from './walk'; const routes = walk; routes();`],
  ['a reader an array method hands repository folders', `['app', 'lib'].map(fs.readdirSync);`],
  ['git ls-files in the Bun shell', 'await $`git ls-files -z`;'],
  [
    'a launcher imported under another name',
    `import { execSync as sh } from 'node:child_process'; sh('git ls-files');`,
  ],
  ['a promisified launcher', `const run = promisify(exec); await run('git ls-files');`],
  [
    'git grep through a git wrapper',
    `import { git } from './git'; git(repositoryRoot, ['grep', '-l', 'x']);`,
  ],
  ['git grep beside a constant naming git', `execFileSync(GIT, ['grep', '-l', 'x']);`],
  [
    'a git command with options before its subcommand',
    `execSync('git --no-pager -c core.quotepath=off ls-files');`,
  ],
  ['a concatenated path that climbs', `const t = mkdtempSync('x'); readdirSync(t + '/../..');`],
  ['a reader held under another name', `const list = fs.readdirSync; const again = list; again(root);`],
  ['a path that climbs out of a temporary folder', `readdirSync(join(temporaryDirectory('x'), '..', '..'));`],
  ['an absolute path that climbs', `readdirSync('/home/../repo');`],
  ['an absolute template that climbs after its first part', 'readdirSync(`/home/${user}/../../repo`);'],
  [
    'a folder a compound assignment can set',
    `let folder = temporaryDirectory('x'); folder ||= process.cwd(); readdirSync(folder);`,
  ],
  [
    'a folder assigned through a property',
    `const options = { folder: temporaryDirectory('x') }; options.folder = 'app'; readdirSync(options.folder);`,
  ],
  [
    'a method whose receiver is the repository',
    `const root = new URL('../..', import.meta.url); readdirSync(root.toString());`,
  ],
  ['a function an imported helper says lists the repository', `import { walk } from './walk'; walk();`],
  ['a module that lists when it loads, imported for its effect', `import './loads';`],
  ['a lister called through a namespace import', `import * as helpers from './walk'; helpers.walk();`],
  [
    'the shared trackedFiles on the repository, as its own listing says',
    `import { trackedFiles } from './tracked-files'; trackedFiles(resolve(import.meta.dir, '../..'), 'lib');`,
  ],
  [
    'a repository path handed to an imported helper that lists it',
    `import { list } from './walk'; list('app');`,
  ],
  [
    'an argument a rest parameter takes',
    `function read(...folders) { return folders.map((folder) => readdirSync(folder)); } read(temporaryDirectory('x'));`,
  ],
  [
    'a path an imported helper derives from a folder the file cannot follow',
    `import { stateDirectory } from './state'; readdirSync(stateDirectory(root));`,
  ],
])('%s lists repository files', (_, text) => {
  expect(lists(text)).toBe(true);
});

test.each([
  ['a folder from mkdtempSync', `readdirSync(mkdtempSync(prefix));`],
  [
    'a folder lister held in an options object the file calls on temporary folders',
    `import { list } from './walk'; const onDisk = { listUnder: list }; onDisk.listUnder(temporaryDirectory('x'));`,
  ],
  [
    'a folder lister an array method hands temporary folders',
    `import { list } from './walk'; [temporaryDirectory('x')].map(list);`,
  ],
  [
    'a folder from temporaryDirectory, through a constant',
    `const root = temporaryDirectory('x'); readdirSync(join(root, 'out'));`,
  ],
  [
    'a folder assigned in a hook to a placeholder',
    `let folder = '';
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'x-')); });
test('t', () => { readdirSync(folder); });`,
  ],
  [
    'a folder a local function creates and returns in an object',
    `const pinIn = () => ({ url: 'https://example.com/jar', path: join(temporaryDirectory('x'), 'cache/jar') });
readdirSync(dirname(pinIn().path));`,
  ],
  [
    'a folder an async function returns under a shorthand property',
    `const run = async () => { const records = temporaryDirectory('x'); return { outcome: 1, records }; };
const { records } = await run();
const evicted = await run();
readdirSync(records);
readdirSync(evicted.records);`,
  ],
  [
    'a path an imported helper derives from a temporary folder',
    `import { privateCopy } from './jar'; const copy = privateCopy(join(temporaryDirectory('x'), 'jar')); readdirSync(dirname(copy));`,
  ],
  [
    'a folder from a promise mkdtemp, through a template',
    'const root = await mkdtemp(prefix); await readdir(`${root}/out`);',
  ],
  ['the system temporary folder', `readdirSync(resolve(tmpdir(), 'cache'));`],
  [
    'folders a for-of loop and an array callback take from temporary folders',
    `const folders = [temporaryDirectory('a'), realpathSync(temporaryDirectory('b'))];
for (const folder of folders) readdirSync(folder);
folders.forEach((folder) => readdirSync(folder));`,
  ],
  [
    'a recursive walk the file calls only on a temporary folder',
    `function visit(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true }))
    if (entry.isDirectory()) visit(join(directory, entry.name));
}
visit(temporaryDirectory('x'));`,
  ],
  [
    'a named function an array method hands temporary folders',
    `const read = (folder) => readdirSync(folder); [temporaryDirectory('a')].forEach(read);`,
  ],
  ['an absolute path outside the repository', `readdirSync('/proc/self/fd');`],
  [
    'running git ls-files in a temporary repository',
    `const repository = temporaryDirectory('x'); execFileSync('git', ['ls-files'], { cwd: repository });`,
  ],
  ['code that only names a reader in a string', `const message = 'readdirSync failed';`],
  [
    'a folder whose other property an assignment sets',
    `const options = { folder: temporaryDirectory('x'), other: temporaryDirectory('y') };
options.other = 'app';
readdirSync(options.folder);`,
  ],
  [
    'a temporary folder handed to an imported helper in an object',
    `import { run } from './walk'; run({ root: temporaryDirectory('x'), folder: process.cwd() });`,
  ],
  [
    'a folder under one .gitignore ignores',
    `const REPORTS = '.agent-logs/verification';
readdirSync(join(repositoryRoot, '.agent-logs', 'verification'));
readdirSync(join(process.cwd(), REPORTS));
readdirSync('node_modules/.bin');
readdirSync(resolve('test-results'));`,
  ],
  [
    'a git command a local function only inspects',
    `const name = (command) => parse(command).name; name('git grep -n "x" docs');`,
  ],
  ['a git command in an error message', 'throw new Error(`git grep failed: ${stderr}`);'],
  [
    'git commands and subcommands a test hands the test runner as fixtures',
    `import { expect, test } from 'bun:test';
test.each([['ls-files', 'git grep -n "x" docs']])('%s', (name, command) => expect(refusal(command)).toBe(name));
expect(refusal('git ls-files')).toBe(undefined);`,
  ],
  [
    'a git command a fixture list holds',
    `for (const command of ['git grep -n "supabase migration up" docs']) check(command);`,
  ],
  ['a concatenated path under a temporary folder', `const t = mkdtempSync('x'); readdirSync(t + '/sub');`],
  [
    'git ls-files with the working directory in an options constant',
    `const options = { cwd: mkdtempSync('x') }; execFileSync('git', ['ls-files'], options);`,
  ],
  [
    'git ls-files in the Bun shell in a temporary folder',
    "await Bun.$`git ls-files`.cwd(temporaryDirectory('x'));",
  ],
  ['a reader an array method hands temporary folders', `[temporaryDirectory('x')].map(fs.readdirSync);`],
  [
    'a reader a constant holds, called on a temporary folder',
    `const list = fs.readdirSync; list(temporaryDirectory('x'));`,
  ],
  ['a grep that is not git', `execFileSync('grep', ['-r', 'x', 'app']);`],
  [
    'the shared trackedFiles on a temporary repository',
    `import { trackedFiles } from './tracked-files'; trackedFiles(temporaryDirectory('x'), 'lib');`,
  ],
  [
    'a path a module function derives from a temporary folder',
    `readdirSync(path.normalize(temporaryDirectory('x')));`,
  ],
  [
    'a git wrapper run in a temporary repository',
    `const git = (folder, args) => execFileSync('git', args, { cwd: folder }); git(temporaryDirectory('x'), ['ls-files']);`,
  ],
  [
    'a temporary folder handed to an imported helper that lists its argument',
    `import { list } from './walk'; list(temporaryDirectory('x'));`,
  ],
  ['a function an imported helper says lists nothing', `import { other } from './walk'; other('app');`],
  [
    'a method on a temporary folder',
    `const root = temporaryDirectory('x'); readdirSync(root.replace('a', 'b'));`,
  ],
  [
    'a folder an object takes from one it spreads',
    `const base = { folder: temporaryDirectory('x') }; const options = { ...base }; readdirSync(options.folder);`,
  ],
  [
    'a git subcommand in a table the test runner takes',
    `import { test } from 'bun:test';
test.each\`name
\${'ls-files'}\`('%s', () => {});`,
  ],
  ['a type-only import of a module that lists when it loads', `import type { Row } from './loads';`],
])('%s does not list repository files', (_, text) => {
  expect(lists(text)).toBe(false);
});

test('an exported function that lists a proven repository path is a lister for its importers', () => {
  const listing = listingOf(`function files() { return readdirSync(join(import.meta.dir, 'app')); }
export function routes() { return files(); }
export function unrelated() { return 1; }`);
  expect([...listing.functions]).toEqual(['routes']);
  expect(listing.module).toBe(false);
});

test('a listing that runs when the module loads makes every importer a lister', () => {
  expect(
    listingOf(`const names = readdirSync('supabase/migrations'); export const count = names.length;`).module,
  ).toBe(true);
});

test('an exported function lists the parameter its caller fills', () => {
  const listing = listingOf(`export function walk(base, folder) { return readdirSync(join(folder, 'x')); }`);
  expect(listing.parameters).toEqual(new Map([['walk', new Set(['1'])]]));
  expect(listing.repository).toBe(false);
});

test.each([
  ['process.cwd()', 'process.cwd()'],
  ['an undeclared repositoryRoot', 'repositoryRoot'],
  ['import.meta.dir', 'import.meta.dir'],
  ['__dirname', '__dirname'],
])('a walk of %s is the repository for importers too', (_, root) => {
  expect([...listingOf(`export function names() { return readdirSync(${root}); }`).functions]).toEqual([
    'names',
  ]);
});

test('a path the file cannot follow counts for the file but not for its importers', () => {
  const listing = listingOf(
    `import { stateDirectory } from './state'; export function runs() { return readdirSync(stateDirectory(root)); }`,
  );
  expect(listing.repository).toBe(true);
  expect(listing.functions.size).toBe(0);
});

test('git subcommands a file only names, outside any call, list nothing for its importers', () => {
  const listing = listingOf(`export const LISTINGS = new Set(['ls-files', 'ls-tree']);`);
  expect(listing.module).toBe(false);
  expect(listing.functions.size).toBe(0);
});

test('a repositoryRoot the file declares as a parameter is left to the caller', () => {
  const listing = listingOf(
    `export function migrations(repositoryRoot) { return readdirSync(join(repositoryRoot, 'supabase/migrations')); }`,
  );
  expect(listing.parameters).toEqual(new Map([['migrations', new Set(['0'])]]));
  expect(listing.functions.size).toBe(0);
});

test('an exported default is left to the caller, who may leave the argument out', () => {
  const listing = listingOf(`export function read(folder = 'app') { return readdirSync(folder); }`);
  expect(listing.functions.size).toBe(0);
  expect(listing.parameters).toEqual(new Map([['read', new Set(['0'])]]));
  expect(repositoryListing(parsed(`import { read } from './read'; read();`), () => listing).repository).toBe(
    true,
  );
});

test('an exported function lists the property of the argument it reads', () => {
  const listing = listingOf(`export function run(input) { return readdirSync(join(input.root, 'x')); }`);
  expect(listing.parameters).toEqual(new Map([['run', new Set(['0.root'])]]));
});

test('a path an imported helper derives from the repository is one the file cannot follow', () => {
  const listing = listingOf(
    `import { stateDirectory } from './state'; export function runs() { return readdirSync(stateDirectory(process.cwd())); }`,
  );
  expect(listing.repository).toBe(true);
  expect(listing.functions.size).toBe(0);
});

test('a default an in-file call relies on is the repository for importers too', () => {
  const listing = listingOf(`function read(folder = 'app') { return readdirSync(folder); }
export function list() { return read(); }`);
  expect([...listing.functions]).toEqual(['list']);
});

test('a local git wrapper leaves the folder its launcher runs in to the caller', () => {
  const listing = listingOf(
    `export function count(cwd) { const git = (args) => spawnSync('git', args, { cwd }); return git(['ls-files']); }`,
  );
  expect(listing.parameters).toEqual(new Map([['count', new Set(['0'])]]));
});

test('a git listing handed to an imported wrapper, which names no folder, stays with the file', () => {
  const listing = listingOf(
    `import { git } from './git'; export function files() { return git(['ls-files']); }`,
  );
  expect(listing.repository).toBe(true);
  expect(listing.functions.size).toBe(0);
});

test.each([
  ['an export list', `function walk() { return readdirSync('app'); } export { walk as routes };`, 'routes'],
  ['a default export', `export default function walk() { return readdirSync('app'); }`, 'default'],
  [
    'a default export of a name',
    `function walk() { return readdirSync('app'); } export default walk;`,
    'default',
  ],
  ['a re-export', `export { walk as routes } from './walk';`, 'routes'],
  ['a re-export of everything', `export * from './walk';`, 'walk'],
])('a lister exported through %s reaches its importers', (_, text, name) => {
  expect([...listingOf(text).functions]).toEqual([name]);
});

test.each([
  ['a constant', `export const ROUTES = routes();`],
  ['a statement', `routes();`],
  ['a constructor argument', `export const ROUTES = new Promise(routes);`],
])('a local lister %s calls when the module loads makes every importer a lister', (_, load) => {
  expect(listingOf(`function routes() { return readdirSync('app'); } ${load}`).module).toBe(true);
});

test('a local lister the module only exports lists nothing when it loads', () => {
  const listing = listingOf(`function routes() { return readdirSync('app'); } export { routes };`);
  expect(listing.module).toBe(false);
  expect([...listing.functions]).toEqual(['routes']);
});

test.each([
  ['an export list', `import { list } from './walk'; export { list as read };`, 'read'],
  ['a constant', `import { list } from './walk'; export const read = list;`, 'read'],
  ['a default export', `import { list } from './walk'; export default list;`, 'default'],
])('an imported folder lister exported through %s passes on its arguments', (_, text, name) => {
  expect(listingOf(text).parameters).toEqual(new Map([[name, new Set(['0'])]]));
});

test('an imported lister a module exports under its own name lists for importers', () => {
  expect([...listingOf(`import { walk } from './walk'; export { walk };`).functions]).toEqual(['walk']);
});

test('a re-export of a module that lists when it loads lists when it loads too', () => {
  expect(listingOf(`export * from './loads';`).module).toBe(true);
});

test('a re-export passes on the arguments the module lists', () => {
  expect(listingOf(`export { list } from './walk';`).parameters).toEqual(new Map([['list', new Set(['0'])]]));
});
