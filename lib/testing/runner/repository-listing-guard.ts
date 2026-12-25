import * as fs from 'node:fs';
import * as fsPromises from 'node:fs/promises';
import { basename, isAbsolute, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeImportedFiles, importedFiles } from '../../conventions/module-specifier';
import { PRODUCT_ROOTS, type ProductRoot, productSourceRoot } from '../../conventions/product-source-root';
import { SCRIPT_FLAG, SHELLS, program, readShell } from '../../security/shell-words';

// The repository listing guard (Tier 2): `check:changed` selects a unit test that lists repository
// files only by the globs it declares (`// check:changed scans <globs>`), so a test that lists a
// folder its globs do not reach would be skipped for the very changes it checks. The unit preload
// (scripts/unit-test-preload.ts) registers this guard once per process. It watches every directory
// read, Glob scan and git listing the running test file makes, directly or through any module, and
// fails the file when one lists a repository path that neither the file's globs nor those of a
// module it imports reach. A recursive listing (a recursive read or copy, a git listing, a `**`
// scan) needs a glob that reaches each folder below its path, and each file a Glob scan returns
// needs a glob that matches it. A read of one file (`readFile`, `readFileSync`, `createReadStream`,
// a Bun.file reader) needs a glob that matches it too, unless selection picks the test for that
// file another way (checkRead). A path outside the repository, such as a temporary folder, or one
// .gitignore ignores is no tracked file and needs no declaration.
//
// Its limits: a listing or read in a child process that does not load the preload goes unseen, and
// one a test leaves running after its file ends counts against the next file. A read when a module
// loads happens once per process, against the first test file that loads it, so the module that
// reads declares it, and each importer inherits that. `fs.glob`, the Bun shell's `run()`, `open`
// with `read` and `Bun.write` of a Bun.file go unwatched. Existence and stat checks are no reads.

/** A declaration of the repository files a file lists. */
const DECLARATION = /^\/\/ check:changed scans (.+)$/gm;
const GLOB_CHARACTER = /[*?[{]/;
/** The characters a glob reads as a pattern, escaped to name a path literally. */
const GLOB_SPECIAL = /[*?[\]{}!\\]/g;
/** Git commands that list repository files. */
const GIT_LISTINGS = new Set(['ls-files', 'ls-tree', 'grep']);
/** Git's own options that take the next word as their value. */
const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env']);
/** A pathspec that leaves files out instead of listing them: `:!lib/ai`, `:^x`, `:(exclude)x`. */
const EXCLUDE = /^:(?:!|\^|\([^)]*\bexclude\b)/;
/** The magic of a pathspec that starts at the repository's top folder: `:/x`, `:(top)x`. */
const TOP_MAGIC = /^:(?:\/|\([^)]*\btop\b[^)]*\))/;
/** A bundled short option set holding `-r`, such as `-r` or `-rz`. */
const RECURSE = /^-[a-z]*r[a-z]*$/;
/** Shell options that take the next word as their value. */
const SHELL_VALUE_OPTIONS = new Set(['-o', '+o', '-O', '+O']);
/** `env` options that take the next word as their value. */
const ENV_VALUE_OPTIONS = new Set(['-u', '--unset', '-C', '--chdir']);
/** `ls-files` and `ls-tree` options that take the next word as their value, not a pathspec. */
const LISTING_VALUE_OPTIONS = new Set(['-x', '-X', '--exclude', '--exclude-from', '--with-tree', '--format']);
/**
 * The one product source walker: check:changed selects its callers by the roots they pass
 * (lib/testing/runner/convention-test-inputs.ts), so its listings need no declaration.
 */
const SELECTED_BY_ROOTS = 'lib/conventions/product-sources.ts';
/** The frames of a stack trace that name a source file. */
const FRAME_FILE = /(\/[^\s():]+\.(?:ts|tsx|mts|mjs|js)):\d+:\d+/g;

/** The globs a file's `// check:changed scans <globs>` lines declare. */
export function declaredGlobs(text: string): string[] {
  return [...text.matchAll(DECLARATION)].flatMap((match) =>
    (match[1] ?? '').trim().split(/\s+/).filter(Boolean),
  );
}

/**
 * Whether a test's source names `file`, a file outside lib/, or a folder of it two levels deep or
 * more, as a string literal: check:changed selects the test when that file changes, so reading it
 * needs no declaration.
 */
export function namesFileOutsideLib(source: string, file: string): boolean {
  if (file.startsWith('lib/')) return false;
  const segments = file.split('/');
  const paths = [file, ...segments.slice(2).map((_, index) => segments.slice(0, index + 2).join('/'))];
  return paths.some((path) =>
    ["'", '"', '`'].some(
      (quote) => source.includes(`${quote}${path}${quote}`) || source.includes(`${quote}${path}/`),
    ),
  );
}

/** Every pattern a glob's braces spell out: `{app,lib}/**` is `app/**` and `lib/**`. */
export function expandedBraces(glob: string): string[] {
  const open = glob.indexOf('{');
  if (open < 0) return [glob];
  const commas: number[] = [];
  let depth = 0;
  for (let at = open; at < glob.length; at++) {
    const character = glob[at];
    if (character === '{') depth++;
    if (character === ',' && depth === 1) commas.push(at);
    if (character !== '}' || --depth > 0) continue;
    const starts = [open, ...commas];
    const ends = [...commas, at];
    return starts.flatMap((start, index) =>
      expandedBraces(glob.slice(0, open) + glob.slice(start + 1, ends[index]) + glob.slice(at + 1)),
    );
  }
  return [glob];
}

/**
 * A folder or file a command lists, whether it lists the folders below the path too, and the
 * folders its exclusions leave out.
 */
interface Listing {
  path: string;
  recursive: boolean;
  excluded: string[];
}

/** Bun's own Glob, before the guard watches it, so its own matching is never counted as a scan. */
const RealGlob = Bun.Glob;
const compiled = new Map<string, Bun.Glob>();

/** Whether a glob matches `text`, compiling each glob once. */
function matches(glob: string, text: string): boolean {
  const known = compiled.get(glob) ?? new RealGlob(glob);
  compiled.set(glob, known);
  return known.match(text);
}

/** Whether a brace-free glob matches a path under `path` ('' is the repository root), or `path` itself when it may name a file. */
function reaches(glob: string, path: string, namesFile: boolean): boolean {
  if (namesFile && path !== '' && matches(glob, path)) return true;
  const segments = glob.split('/');
  const parts = path === '' ? [] : path.split('/');
  for (const [index, part] of parts.entries()) {
    const segment = segments[index];
    if (segment === undefined) return false;
    if (segment === '**') return true;
    if (!matches(segment, part)) return false;
  }
  return segments.length > parts.length;
}

/**
 * Whether one of `globs` can match a file under the repository path `path`, or `path` itself when
 * it may name a file, as a git pathspec does; a directory read lists a folder.
 */
export function covers(globs: readonly string[], path: string, namesFile = false): boolean {
  return globs.some((glob) => expandedBraces(glob).some((pattern) => reaches(pattern, path, namesFile)));
}

/** The part of a path pattern before its first glob segment: `lib/**\/*.ts` lists `lib`. */
function fixedPart(pattern: string): string {
  const segments = pattern.split('/');
  const glob = segments.findIndex((segment) => GLOB_CHARACTER.test(segment));
  return (glob < 0 ? segments : segments.slice(0, glob)).join('/');
}

/**
 * The folders or files a git command lists, given the words after `git`, the folder it runs in
 * and the repository's top folder: the fixed parts of its pathspecs, or the folder itself. Nothing
 * when it lists nothing. Only `ls-tree` without `-r` stops at the first level.
 */
export function gitListedPaths(args: readonly string[], cwd: string, top: string): Listing[] {
  let folder = cwd;
  let at = 0;
  for (; at < args.length && (args[at] ?? '').startsWith('-'); at++) {
    const option = args[at] ?? '';
    if (option === '-C') folder = resolve(folder, args[at + 1] ?? '.');
    if (GIT_VALUE_OPTIONS.has(option)) at++;
  }
  const command = args[at];
  if (command === undefined || !GIT_LISTINGS.has(command)) return [];
  const rest = args.slice(at + 1);
  const separator = rest.indexOf('--');
  const positional: string[] = [];
  for (let index = 0; separator < 0 && command !== 'grep' && index < rest.length; index++) {
    const word = rest[index] ?? '';
    if (LISTING_VALUE_OPTIONS.has(word)) index++;
    else if (!word.startsWith('-')) positional.push(word);
  }
  // `ls-tree <tree-ish> <path>…` names the tree first; `grep` takes pathspecs only after `--`.
  const pathspecs =
    separator >= 0 ? rest.slice(separator + 1) : command === 'ls-tree' ? positional.slice(1) : positional;
  const recursive = command !== 'ls-tree' || rest.some((word) => RECURSE.test(word));
  // An exclusion narrows what the other pathspecs list; alone, it lists the rest of the folder.
  const listed = pathspecs.filter((spec) => !EXCLUDE.test(spec));
  const excluded = pathspecs
    .filter((spec) => EXCLUDE.test(spec))
    .map((spec) => pathspecFolder(includedSpec(spec), folder, top));
  const paths = listed.length === 0 ? [folder] : listed.map((spec) => pathspecFolder(spec, folder, top));
  return paths.map((path) => ({ path, recursive, excluded }));
}

/** The pathspec an exclusion leaves out: `lib/ai` for `:!lib/ai`, `:/docs` for `:(exclude,top)docs`. */
function includedSpec(exclusion: string): string {
  const magic = /^:\(([^)]*)\)/.exec(exclusion);
  if (!magic) return exclusion.slice(2);
  return (/\btop\b/.test(magic[1] ?? '') ? ':/' : '') + exclusion.slice(magic[0].length);
}

/**
 * The folder a pathspec lists: `:/x` and `:(top)x` start at the repository's top folder, other
 * magic counts as the whole folder.
 */
function pathspecFolder(spec: string, folder: string, top: string): string {
  if (!spec.startsWith(':')) return resolve(folder, fixedPart(spec));
  const magic = TOP_MAGIC.exec(spec);
  return magic ? resolve(top, fixedPart(spec.slice(magic[0].length))) : folder;
}

/** The words of a command a process launcher runs, and the folder it runs in. */
function launchedCommand(args: readonly unknown[]): { words: string[]; cwd: string } | undefined {
  const [first, second] = args;
  const options = Array.isArray(first) ? second : first;
  const command: unknown = Array.isArray(first) ? first : isRecord(options) ? options.cmd : undefined;
  if (!Array.isArray(command)) return undefined;
  const cwd = isRecord(options) && typeof options.cwd === 'string' ? options.cwd : process.cwd();
  return { words: command.filter((word): word is string => typeof word === 'string'), cwd };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * The words of a command without the `env` that may run it and the variables `env` sets, and the
 * folder it runs in, which `env -C` may change.
 */
function withoutEnv(words: readonly string[], cwd: string): { words: readonly string[]; cwd: string } {
  if (basename(words[0] ?? '') !== 'env') return { words, cwd };
  let at = 1;
  let folder = cwd;
  for (let word = words[at] ?? ''; word.startsWith('-') || word.includes('='); word = words[at] ?? '') {
    if (word === '-C' || word === '--chdir') folder = resolve(folder, words[at + 1] ?? '.');
    at += ENV_VALUE_OPTIONS.has(word) ? 2 : 1;
  }
  return { words: words.slice(at), cwd: folder };
}

/** What a command lists, given the folder it runs in and the repository's top folder: a git listing, also one a shell script runs. */
export function commandListings(command: readonly string[], folder: string, top: string): Listing[] {
  const { words, cwd } = withoutEnv(command, folder);
  const [name = '', ...args] = words;
  if (basename(name) === 'git') return gitListedPaths(args, cwd, top);
  if (!SHELLS.has(basename(name))) return [];
  // The script follows the `-c` flag, which may come after other options: `bash -e -o pipefail -c '…'`.
  let at = 0;
  for (let word = args[at] ?? ''; /^[-+]/.test(word) && !SCRIPT_FLAG.test(word); word = args[at] ?? '')
    at += SHELL_VALUE_OPTIONS.has(word) ? 2 : 1;
  const script = SCRIPT_FLAG.test(args[at] ?? '') ? args[at + 1] : undefined;
  return script === undefined ? [] : scriptListings(script, cwd, top);
}

function scriptListings(script: string, cwd: string, top: string): Listing[] {
  return (readShell(script)?.commands ?? []).flatMap((command) => {
    const run = program(command);
    return run ? commandListings([run.name, ...run.args.map((word) => word.text)], cwd, top) : [];
  });
}

function pathText(path: unknown): string | undefined {
  if (typeof path === 'string') return path;
  if (path instanceof URL) return localPath(path);
  return Buffer.isBuffer(path) ? path.toString() : undefined;
}

function localPath(url: URL): string | undefined {
  try {
    return fileURLToPath(url);
  } catch {
    // -- A URL that names no local file reads nothing here; the real reader reports it as it would.
    return undefined;
  }
}

/**
 * How a listing reads its path: in which folder, whether the path may name a file, as a git
 * pathspec can, whether it lists the folders below too, and the glob that limits which.
 */
interface Reading {
  cwd?: string;
  namesFile?: boolean;
  recursive?: boolean;
  within?: string;
  excluded?: readonly string[];
}
/** Checks one listing. */
type Check = (target: unknown, how: string, reading?: Reading) => void;
/** A Glob scan: its method, the folder it scans and its pattern. */
interface Scan {
  how: string;
  cwd: string;
  pattern: string;
}
/** Checks one path a Glob scan returned. */
type CheckScanned = (path: string, scan: Scan) => void;
/** Checks one read of a single file. */
type CheckRead = (target: unknown, how: string) => void;
type MockModule = (name: string, factory: () => Record<string, unknown>) => unknown;

const realFs = { ...fs };
const realPromises = { ...fsPromises };
const realSpawnSync = Bun.spawnSync;

/** A file's text, or nothing when it is gone. */
function sourceText(file: string): string {
  try {
    return realFs.readFileSync(file, 'utf8');
  } catch {
    // -- An unreadable file declares and imports nothing, so a listing needs another declaration.
    return '';
  }
}

/** The listings of the running test files, measured against what they and their imports declare. */
class Listings {
  private readonly failures = new Map<string, string[]>();
  private readonly declarations = new Map<string, string[]>();
  private readonly imports = new Map<string, string[]>();
  private readonly inherited = new Map<string, string[]>();
  private readonly ignored = new Map<string, boolean>();
  private readonly allowed = new Set<string>();
  private readonly closures = new Map<string, Set<string>>();
  private readonly codeImports = new Map<string, string[]>();
  private readonly codeClosures = new Map<string, Set<string>>();
  /** The product roots the walker listed for each test file, which selection picks it by. */
  private readonly walkedRoots = new Map<string, Set<ProductRoot>>();
  /** The (test file, path) pairs whose reads were checked. */
  private readonly read = new Set<string>();
  private listed: { files: Set<string>; folders: string[] } | undefined;

  constructor(private readonly repositoryRoot: string) {}

  check: Check = (
    target,
    how,
    { cwd = process.cwd(), namesFile = false, recursive = false, within, excluded = [] } = {},
  ) => {
    const text = pathText(target);
    if (text === undefined) return;
    const path = this.repositoryPath(resolve(cwd, text));
    if (path === undefined) return;
    const file = Bun.main;
    const walked = PRODUCT_ROOTS.find((root) => root === path);
    if (walked !== undefined && this.productWalkerOnStack())
      this.walkedRoots.set(file, (this.walkedRoots.get(file) ?? new Set()).add(walked));
    // One failure names the file; the rest of an undeclared walk adds nothing to it.
    if (this.failures.has(file)) return;
    const below = recursive ? this.foldersUnder(path, within, excluded) : [];
    const missed = this.missed(file, path, namesFile, below);
    if (missed === undefined || this.productWalkerOnStack()) return;
    // Last, because git answers for each folder in a process of its own.
    if (missed !== '' && this.isIgnored(missed)) return;
    const shown = path === '' ? '.' : path;
    const where = missed === path ? '' : ` at ${missed}`;
    const glob = path === '' ? '**' : `${path}/**`;
    this.failures.set(file, [
      `[unit-listings] ${file} lists ${shown}${recursive ? ' and the folders below it' : ''} (${how}), which no // check:changed scans glob covers${where}. Declare it, narrowed to what the test reads: // check:changed scans ${glob}`,
    ]);
  };

  /**
   * A file a Glob scan returned needs a glob that matches it, as selection matches a changed file
   * (convention-test-inputs.ts); reaching its folder is not enough.
   */
  checkScanned: CheckScanned = (scanned, { how, cwd, pattern }) => {
    const absolute = resolve(cwd, scanned);
    const path = this.repositoryPath(absolute);
    const file = Bun.main;
    if (path === undefined || this.failures.has(file)) return;
    if (this.inheritedGlobs(file).some((glob) => matches(glob, path))) return;
    if (this.isIgnored(path)) return;
    const glob = posix.join(this.repositoryPath(resolve(cwd)) ?? '', pattern);
    this.failures.set(file, [
      `[unit-listings] ${file} lists ${path} (${how}), which no // check:changed scans glob matches. Declare it, narrowed to what the test reads: // check:changed scans ${glob}`,
    ]);
  };

  /**
   * A read of one tracked or unignored file needs what selects the test when that file changes: a
   * glob that matches it, a module the file's code imports, a product root the file walked, or its
   * path spelled in the test's source (namesFileOutsideLib). Each (test file, path) is checked once.
   */
  checkRead: CheckRead = (target, how) => {
    const text = pathText(target);
    if (text === undefined) return;
    const absolute = resolve(text);
    const file = Bun.main;
    const key = `${file}\0${absolute}`;
    if (this.read.has(key)) return;
    if (this.failures.has(file)) return;
    const path = this.repositoryPath(absolute);
    const files = path === undefined ? undefined : this.repositoryFiles().files;
    this.read.add(key);
    if (path === undefined || !files?.has(path)) return;
    const root = productSourceRoot(path);
    if (root !== undefined && this.walkedRoots.get(file)?.has(root)) return;
    if (this.inheritedGlobs(file).some((glob) => matches(glob, path))) return;
    if (this.codeClosureOf(file).has(absolute)) return;
    if (namesFileOutsideLib(sourceText(file), path)) return;
    this.failures.set(file, [
      `[unit-reads] ${file} reads ${path} (${how}), which no // check:changed scans glob matches. Declare it, narrowed to what the test reads: // check:changed scans ${path.replace(GLOB_SPECIAL, '\\$&')}`,
    ]);
  };

  /** A path relative to the repository, or nothing when it lies outside. */
  private repositoryPath(absolute: string): string | undefined {
    const path = relative(this.repositoryRoot, absolute).split(sep).join('/');
    return path === '..' || path.startsWith('../') || isAbsolute(path) ? undefined : path;
  }

  /**
   * The listed path no glob of `file` reaches, if any: a recursive listing of a folder lists each
   * folder below it, one of a file lists just the file.
   */
  private missed(file: string, path: string, namesFile: boolean, below: string[]): string | undefined {
    if (below.length > 0) return below.find((folder) => !this.covered(file, folder, false));
    return this.covered(file, path, namesFile) ? undefined : path;
  }

  /** Whether the globs `file` declares or inherits reach `path`; only that answer is kept. */
  private covered(file: string, path: string, namesFile: boolean): boolean {
    const key = `${file}\0${path}\0${namesFile}`;
    if (this.allowed.has(key)) return true;
    if (!covers(this.inheritedGlobs(file), path, namesFile)) return false;
    this.allowed.add(key);
    return true;
  }

  /**
   * The folders of tracked and untracked unignored files at or below `path`: those `within`
   * (relative to `path`) can reach when it is given, and none at or below an excluded one.
   */
  private foldersUnder(path: string, within: string | undefined, excluded: readonly string[]): string[] {
    const prefix = path === '' ? '' : `${path}/`;
    const left = excluded.flatMap((absolute) => this.repositoryPath(absolute) ?? []);
    return this.repositoryFiles().folders.filter(
      (folder) =>
        (folder === path || folder.startsWith(prefix)) &&
        (within === undefined || reaches(within, folder.slice(prefix.length), false)) &&
        !left.some((out) => out === '' || folder === out || folder.startsWith(`${out}/`)),
    );
  }

  /** The tracked and untracked unignored files, and the folders that hold them, listed once. */
  private repositoryFiles(): { files: Set<string>; folders: string[] } {
    if (this.listed) return this.listed;
    const run = realSpawnSync(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      cwd: this.repositoryRoot,
    });
    // Without the list every repository read would pass unchecked.
    if (run.exitCode !== 0)
      throw new Error(
        `[unit-listings] git ls-files failed in ${this.repositoryRoot}: ${run.stderr.toString().trim()}`,
      );
    const files = new Set(run.stdout.toString().split('\0').filter(Boolean));
    const folders = new Set(['']);
    for (const listed of files) {
      const parts = listed.split('/');
      for (let length = 1; length < parts.length; length++) folders.add(parts.slice(0, length).join('/'));
    }
    this.listed = { files, folders: [...folders] };
    return this.listed;
  }

  /** The failures of a test file, which reading empties. */
  failuresOf = (file: string): string[] => {
    const found = this.failures.get(file) ?? [];
    this.failures.delete(file);
    return found;
  };

  private globsOf = (file: string): string[] => {
    const known = this.declarations.get(file) ?? declaredGlobs(sourceText(file));
    this.declarations.set(file, known);
    return known;
  };

  /** The modules `file` may import, as selection reads them, as absolute paths of files on disk. */
  private importsOf(file: string): string[] {
    const known = this.imports.get(file) ?? this.onDisk(importedFiles(file, sourceText(file)));
    this.imports.set(file, known);
    return known;
  }

  /** The modules the code of `file` imports, as absolute paths of files on disk. */
  private codeImportsOf(file: string): string[] {
    const known =
      this.codeImports.get(file) ??
      this.onDisk(codeImportedFiles(file, sourceText(file), this.repositoryRoot));
    this.codeImports.set(file, known);
    return known;
  }

  private onDisk(paths: readonly string[]): string[] {
    return paths
      .map((path) => (isAbsolute(path) ? path : resolve(this.repositoryRoot, path)))
      .filter(realFs.existsSync);
  }

  /**
   * The globs a test file inherits from the modules it imports, directly or through others: what
   * check:changed selects it by (convention-test-inputs.ts).
   */
  private inheritedGlobs(file: string): string[] {
    const known = this.inherited.get(file);
    if (known) return known;
    // Unexpanded, as selection matches them: `covers` spells out braces for folder reach only.
    const globs = [...this.closureOf(file)].flatMap(this.globsOf);
    this.inherited.set(file, globs);
    return globs;
  }

  /** `file` and the modules it may import, directly or through others, as selection inherits globs. */
  private closureOf(file: string): Set<string> {
    return closure(file, this.closures, (source) => this.importsOf(source));
  }

  /**
   * `file` and the modules its code imports, directly or through others: an import a fixture string
   * only spells is no dependency, so reading that module needs a declaration.
   */
  private codeClosureOf(file: string): Set<string> {
    return closure(file, this.codeClosures, (source) => this.codeImportsOf(source));
  }

  /**
   * Whether the product source walker lists for the current caller: check:changed selects its
   * callers by the roots they pass. Its reads sit inside a loop, never in the tail position where a
   * strict-mode call leaves no frame behind.
   */
  private productWalkerOnStack(): boolean {
    return [...(new Error('listing').stack ?? '').matchAll(FRAME_FILE)].some(
      ([, file]) =>
        relative(this.repositoryRoot, file ?? '')
          .split(sep)
          .join('/') === SELECTED_BY_ROOTS,
    );
  }

  /** Whether git ignores `path` or a folder it lies in. */
  private isIgnored(path: string): boolean {
    const parts = path.split('/');
    for (let length = 1; length <= parts.length; length++) {
      const folder = parts.slice(0, length).join('/');
      if (!this.ignored.has(folder)) {
        const run = realSpawnSync(['git', 'check-ignore', '-q', '--', folder], { cwd: this.repositoryRoot });
        this.ignored.set(folder, run.exitCode === 0);
      }
      if (this.ignored.get(folder)) return true;
    }
    return false;
  }
}

/** `file` and what `importsOf` reaches from it, directly or through others, kept in `known`. */
function closure(
  file: string,
  known: Map<string, Set<string>>,
  importsOf: (source: string) => readonly string[],
): Set<string> {
  const cached = known.get(file);
  if (cached) return cached;
  const reached = new Set([file]);
  // A Set visits what it gains while it is iterated.
  for (const source of reached) for (const imported of importsOf(source)) reached.add(imported);
  known.set(file, reached);
  return reached;
}

function isFolder(path: string): boolean {
  try {
    return realFs.statSync(path).isDirectory();
  } catch {
    // -- A source the guard cannot read lists nothing here; the copy itself reports the error.
    return false;
  }
}

/** Whether a read's options ask for the folders below too. */
function recursiveOption(options: unknown): boolean {
  return isRecord(options) && options.recursive === true;
}

/**
 * Directory reads, recursive copies of folders and file reads, through every import of `fs` and
 * `fs/promises`.
 */
function watchFileSystem(check: Check, checkRead: CheckRead, mockModule: MockModule): void {
  const watched =
    (how: string, real: (...args: never[]) => unknown) =>
    (...args: unknown[]): unknown => {
      check(args[0], how, { recursive: recursiveOption(args[1]) });
      return Reflect.apply(real, undefined, args);
    };
  // A copy of a folder lists it; one of a file reads it by its path.
  const copied =
    (how: string, real: (...args: never[]) => unknown) =>
    (...args: unknown[]): unknown => {
      const source = pathText(args[0]);
      if (source !== undefined && isFolder(source))
        check(source, how, { recursive: recursiveOption(args[2]) });
      return Reflect.apply(real, undefined, args);
    };
  const reading =
    (how: string, real: (...args: never[]) => unknown) =>
    (...args: unknown[]): unknown => {
      checkRead(args[0], how);
      return Reflect.apply(real, undefined, args);
    };
  const promises = {
    ...realPromises,
    readFile: reading('readFile', realPromises.readFile),
    readdir: watched('readdir', realPromises.readdir),
    opendir: watched('opendir', realPromises.opendir),
    cp: copied('cp', realPromises.cp),
  };
  const fileSystem = {
    ...realFs,
    readFile: reading('readFile', realFs.readFile),
    readFileSync: reading('readFileSync', realFs.readFileSync),
    createReadStream: reading('createReadStream', realFs.createReadStream),
    readdir: watched('readdir', realFs.readdir),
    readdirSync: watched('readdirSync', realFs.readdirSync),
    opendir: watched('opendir', realFs.opendir),
    opendirSync: watched('opendirSync', realFs.opendirSync),
    cp: copied('cp', realFs.cp),
    cpSync: copied('cpSync', realFs.cpSync),
    promises,
  };
  for (const name of ['node:fs', 'fs']) mockModule(name, () => ({ ...fileSystem, default: fileSystem }));
  for (const name of ['node:fs/promises', 'fs/promises'])
    mockModule(name, () => ({ ...promises, default: promises }));
}

/** The readers of a file Bun.file opens by its path. */
const FILE_READERS = ['text', 'json', 'arrayBuffer', 'bytes', 'stream'];

/**
 * Reads through Bun.file. A BunFile is a Blob whose name is the path it opened; a File's name is no
 * path, and a Blob or a descriptor's BunFile has none.
 */
function watchBunFiles(checkRead: CheckRead): void {
  for (const reader of FILE_READERS) {
    const real: unknown = Reflect.get(Blob.prototype, reader);
    if (typeof real !== 'function') continue;
    Object.defineProperty(Blob.prototype, reader, {
      value: function (this: Blob, ...args: unknown[]): unknown {
        const name: unknown = Reflect.get(this, 'name');
        if (typeof name === 'string' && !(this instanceof File)) checkRead(name, `Bun.file().${reader}`);
        return Reflect.apply(real, this, args);
      },
    });
  }
}

/** Git listings a process runs: every child_process launcher runs through Bun.spawn or Bun.spawnSync. */
function watchLaunchers(check: Check, top: string): void {
  const launchers: ('spawn' | 'spawnSync')[] = ['spawn', 'spawnSync'];
  for (const name of launchers) {
    const real = Bun[name];
    Object.defineProperty(Bun, name, {
      value: (...args: unknown[]): unknown => {
        const command = launchedCommand(args);
        if (command)
          checkListings(check, commandListings(command.words, command.cwd, top), {
            how: `git: ${command.words.join(' ')}`,
            cwd: command.cwd,
          });
        return Reflect.apply(real, Bun, args);
      },
    });
  }
}

/** Checks a command's listings; a pathspec naming nothing on disk, such as a fixture's text, lists nothing. */
function checkListings(check: Check, listings: Listing[], { how, cwd }: { how: string; cwd: string }): void {
  for (const { path, recursive, excluded } of listings)
    if (realFs.existsSync(path)) check(path, how, { cwd, namesFile: true, recursive, excluded });
}

/**
 * Glob scans: one lists the fixed part of each pattern its braces spell out, under the folder it
 * scans, and each path it returns.
 */
function watchGlobs(check: Check, checkScanned: CheckScanned): void {
  const patterns = new WeakMap<Bun.Glob, string>();
  class Glob extends RealGlob {
    constructor(pattern: string) {
      super(pattern);
      patterns.set(this, pattern);
    }
  }
  const listed = (glob: Bun.Glob, how: string, options?: string | Bun.GlobScanOptions): Scan => {
    const cwd = typeof options === 'string' ? options : (options?.cwd ?? process.cwd());
    const pattern = patterns.get(glob) ?? '';
    for (const part of expandedBraces(pattern)) {
      const fixed = fixedPart(part);
      const within = part.slice(fixed.length).replace(/^\//, '');
      // A pattern past one segment lists the folders below that it can reach.
      const recursive = within.includes('/') || within.includes('**');
      // A pattern without a glob names one file.
      check(fixed, how, { cwd, recursive, within, namesFile: within === '' });
    }
    return { how, cwd, pattern };
  };
  function* checked(paths: Iterable<string>, scan: Scan): Generator<string> {
    for (const path of paths) {
      checkScanned(path, scan);
      yield path;
    }
  }
  async function* checkedAsync(paths: AsyncIterable<string>, scan: Scan): AsyncGenerator<string> {
    for await (const path of paths) {
      checkScanned(path, scan);
      yield path;
    }
  }
  const realScanSync = RealGlob.prototype.scanSync;
  const realScan = RealGlob.prototype.scan;
  Object.defineProperty(RealGlob.prototype, 'scanSync', {
    value: function (this: Bun.Glob, options?: string | Bun.GlobScanOptions): IterableIterator<string> {
      return checked(realScanSync.call(this, options), listed(this, 'Glob.scanSync', options));
    },
  });
  Object.defineProperty(RealGlob.prototype, 'scan', {
    value: function (this: Bun.Glob, options?: string | Bun.GlobScanOptions): AsyncIterableIterator<string> {
      return checkedAsync(realScan.call(this, options), listed(this, 'Glob.scan', options));
    },
  });
  Object.defineProperty(Bun, 'Glob', { value: Glob });
}

/** An interpolated value as the shell receives it: each element one quoted word, `{ raw }` as written. */
function shellWords(value: unknown): string {
  return [value]
    .flat()
    .map((word) => (isRecord(word) && typeof word.raw === 'string' ? word.raw : Bun.$.escape(String(word))))
    .join(' ');
}

/**
 * Git listings in the Bun shell, which runs in the folder `.cwd()` names before it starts, or else
 * the one `$.cwd()` set for every later shell. A command starts through `then`, which awaiting it
 * and its `text()`, `json()` and other readers call; one built and never started lists nothing.
 */
function watchShell(check: Check, top: string): void {
  const realShell = Bun.$;
  let shellCwd: string | undefined;
  const realSetCwd = realShell.cwd;
  // `$.cwd()` answers the watched shell, so a shell started from its answer is seen too.
  const setDefaultCwd = (folder?: string): unknown => {
    shellCwd = folder;
    Reflect.apply(realSetCwd, realShell, [folder]);
    return watched;
  };
  const watched = new Proxy(realShell, {
    get: (target, property) => (property === 'cwd' ? setDefaultCwd : Reflect.get(target, property)),
    apply(target, thisArgument, args: unknown[]) {
      const shell: unknown = Reflect.apply(target, thisArgument, args);
      const [strings, ...values] = args;
      const parts = Array.isArray(strings) ? strings.filter((part) => typeof part === 'string') : [];
      const script = parts
        .map((part, index) => part + (index < values.length ? shellWords(values[index]) : ''))
        .join('');
      let cwd = shellCwd ?? process.cwd();
      const setCwd = isRecord(shell) ? shell.cwd : undefined;
      if (isRecord(shell) && typeof setCwd === 'function')
        Object.defineProperty(shell, 'cwd', {
          value: (folder: unknown): unknown => {
            if (typeof folder === 'string') cwd = resolve(folder);
            return Reflect.apply(setCwd, shell, [folder]);
          },
        });
      const start = isRecord(shell) ? shell.then : undefined;
      if (isRecord(shell) && typeof start === 'function')
        Object.defineProperty(shell, 'then', {
          value: (...callbacks: unknown[]): unknown => {
            checkListings(check, scriptListings(script, cwd, top), { how: `$\`${script}\``, cwd });
            return Reflect.apply(start, shell, callbacks);
          },
        });
      return shell;
    },
  });
  Object.defineProperty(Bun, '$', { value: watched });
}

/**
 * Installs the guard and returns the reader of a test file's failures, which empties them. The
 * preload reads them when the next file loads and when the run ends.
 */
export function registerRepositoryListingGuard(
  repositoryRoot: string,
  mockModule: MockModule,
): (file: string) => string[] {
  const listings = new Listings(repositoryRoot);
  watchFileSystem(listings.check, listings.checkRead, mockModule);
  watchBunFiles(listings.checkRead);
  watchLaunchers(listings.check, repositoryRoot);
  watchGlobs(listings.check, listings.checkScanned);
  watchShell(listings.check, repositoryRoot);
  return listings.failuresOf;
}
