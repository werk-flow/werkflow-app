// Rule test: a unit test that lists repository files is told apart from one that lists a folder it created.
import { expect, test } from 'bun:test';
import ts from 'typescript';
import { listsRepositoryFiles } from './repository-walks';

const lists = (text: string): boolean =>
  listsRepositoryFiles(ts.createSourceFile('lib/a/walker.test.ts', text, ts.ScriptTarget.Latest, true));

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
  [
    'a walk the file exports and starts only from itself',
    `export function visit(directory) { readdirSync(directory); visit(join(directory, 'x')); }`,
  ],
  ['the shared trackedFiles', `import { trackedFiles } from './tracked-files'; trackedFiles(root, 'lib');`],
])('%s lists repository files', (_, text) => {
  expect(lists(text)).toBe(true);
});

test.each([
  ['a folder from mkdtempSync', `readdirSync(mkdtempSync(prefix));`],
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
])('%s does not list repository files', (_, text) => {
  expect(lists(text)).toBe(false);
});
