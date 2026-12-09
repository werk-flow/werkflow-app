import * as fs from 'node:fs';
import * as fsPromises from 'node:fs/promises';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importedFiles } from '../../conventions/module-specifier';
import { SCRIPT_FLAG, SHELLS, program, readShell } from '../../security/shell-words';

// The repository listing guard (Tier 2): `check:changed` selects a unit test that lists repository
// files only by the globs it declares (`// check:changed scans <globs>`), so a test that lists a
// folder its globs do not reach would be skipped for the very changes it checks. The unit preload
// (scripts/unit-test-preload.ts) registers this guard once per process. It watches every directory
// read, Glob scan and git listing the running test file makes, directly or through any module, and
// fails the file when one lists a repository path that neither the file's globs nor those of a
// module it imports reach. A path outside the repository, such as a temporary folder, or
// one .gitignore ignores is no tracked file and needs no declaration.

/** A declaration of the repository files a file lists. */
const DECLARATION = /^\/\/ check:changed scans (.+)$/gm;
const GLOB_CHARACTER = /[*?[{]/;
/** Git commands that list repository files. */
const GIT_LISTINGS = new Set(['ls-files', 'ls-tree', 'grep']);
/** Git's own options that take the next word as their value. */
const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env']);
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

/** Whether a brace-free glob matches a path under `path` ('' is the repository root), or `path` itself when it may name a file. */
function reaches(glob: string, path: string, namesFile: boolean): boolean {
  if (namesFile && path !== '' && new Bun.Glob(glob).match(path)) return true;
  const segments = glob.split('/');
  const parts = path === '' ? [] : path.split('/');
  for (const [index, part] of parts.entries()) {
    const segment = segments[index];
    if (segment === undefined) return false;
    if (segment === '**') return true;
    if (!new Bun.Glob(segment).match(part)) return false;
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
 * The folders or files a git command lists, given the words after `git` and the folder it runs
 * in: the fixed parts of its pathspecs, or the folder itself. Nothing when it lists nothing.
 */
export function gitListedPaths(args: readonly string[], cwd: string): string[] {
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
  if (pathspecs.length === 0) return [folder];
  return pathspecs.map((spec) => (spec.startsWith(':') ? folder : resolve(folder, fixedPart(spec))));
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

/** The paths a command lists: a git listing, also one a shell script runs. */
export function commandListings(words: readonly string[], cwd: string): string[] {
  const [name = '', flag = '', script] = words;
  if (basename(name) === 'git') return gitListedPaths(words.slice(1), cwd);
  if (SHELLS.has(basename(name)) && SCRIPT_FLAG.test(flag) && script !== undefined)
    return scriptListings(script, cwd);
  return [];
}

function scriptListings(script: string, cwd: string): string[] {
  return (readShell(script)?.commands ?? []).flatMap((command) => {
    const run = program(command);
    return run?.name === 'git'
      ? gitListedPaths(
          run.args.map((word) => word.text),
          cwd,
        )
      : [];
  });
}

function pathText(path: unknown): string | undefined {
  if (typeof path === 'string') return path;
  if (path instanceof URL) return fileURLToPath(path);
  return Buffer.isBuffer(path) ? path.toString() : undefined;
}

/** Checks one listing: `namesFile` when the path may be a file, as a git pathspec can be. */
type Check = (target: unknown, how: string, cwd?: string, namesFile?: boolean) => void;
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

  constructor(private readonly repositoryRoot: string) {}

  check: Check = (target, how, cwd = process.cwd(), namesFile = false) => {
    const text = pathText(target);
    if (text === undefined) return;
    const path = relative(this.repositoryRoot, resolve(cwd, text)).split(sep).join('/');
    if (path === '..' || path.startsWith('../') || isAbsolute(path)) return;
    const file = Bun.main;
    const key = `${file}\0${path}`;
    // One failure names the file; the rest of an undeclared walk adds nothing to it.
    if (this.allowed.has(key) || this.failures.has(file) || covers(this.globsOf(file), path, namesFile))
      return;
    this.allowed.add(key);
    if (covers(this.inheritedGlobs(file), path, namesFile) || this.productWalkerOnStack()) return;
    if (path !== '' && this.isIgnored(path)) return;
    const shown = path === '' ? '.' : path;
    const glob = path === '' ? '**' : `${path}/**`;
    this.failures.set(file, [
      `[unit-listings] ${file} lists ${shown} (${how}), which no // check:changed scans glob covers. Declare it, narrowed to what the test reads: // check:changed scans ${glob}`,
    ]);
  };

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

  /** The modules `file` imports, as absolute paths of files on disk. */
  private importsOf(file: string): string[] {
    const known =
      this.imports.get(file) ??
      importedFiles(file, sourceText(file))
        .map((path) => (isAbsolute(path) ? path : resolve(this.repositoryRoot, path)))
        .filter(realFs.existsSync);
    this.imports.set(file, known);
    return known;
  }

  /**
   * The globs a test file inherits from the modules it imports, directly or through others: what
   * check:changed selects it by (convention-test-inputs.ts).
   */
  private inheritedGlobs(file: string): string[] {
    const known = this.inherited.get(file);
    if (known) return known;
    const reached = new Set([file]);
    // A Set visits what it gains while it is iterated.
    for (const source of reached) for (const imported of this.importsOf(source)) reached.add(imported);
    const globs = [...reached].flatMap(this.globsOf);
    this.inherited.set(file, globs);
    return globs;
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

/** Directory reads and file system globs, through every import of `fs` and `fs/promises`. */
function watchFileSystem(check: Check, mockModule: MockModule): void {
  const watched =
    (how: string, real: (...args: never[]) => unknown) =>
    (...args: unknown[]): unknown => {
      check(args[0], how);
      return Reflect.apply(real, undefined, args);
    };
  const globbed =
    (how: string, real: (...args: never[]) => unknown) =>
    (...args: unknown[]): unknown => {
      const [patterns, options] = args;
      const cwd = isRecord(options) && typeof options.cwd === 'string' ? options.cwd : process.cwd();
      for (const pattern of [patterns].flat())
        if (typeof pattern === 'string') check(fixedPart(pattern), how, cwd);
      return Reflect.apply(real, undefined, args);
    };
  const promises = {
    ...realPromises,
    readdir: watched('readdir', realPromises.readdir),
    opendir: watched('opendir', realPromises.opendir),
    ...(realPromises.glob ? { glob: globbed('glob', realPromises.glob) } : {}),
  };
  const fileSystem = {
    ...realFs,
    readdir: watched('readdir', realFs.readdir),
    readdirSync: watched('readdirSync', realFs.readdirSync),
    opendir: watched('opendir', realFs.opendir),
    opendirSync: watched('opendirSync', realFs.opendirSync),
    ...(realFs.glob ? { glob: globbed('glob', realFs.glob) } : {}),
    ...(realFs.globSync ? { globSync: globbed('globSync', realFs.globSync) } : {}),
    promises,
  };
  for (const name of ['node:fs', 'fs']) mockModule(name, () => ({ ...fileSystem, default: fileSystem }));
  for (const name of ['node:fs/promises', 'fs/promises'])
    mockModule(name, () => ({ ...promises, default: promises }));
}

/** Git listings a process runs: every child_process launcher runs through Bun.spawn or Bun.spawnSync. */
function watchLaunchers(check: Check): void {
  const launchers: ('spawn' | 'spawnSync')[] = ['spawn', 'spawnSync'];
  for (const name of launchers) {
    const real = Bun[name];
    Object.defineProperty(Bun, name, {
      value: (...args: unknown[]): unknown => {
        const command = launchedCommand(args);
        if (command)
          // A pathspec naming nothing on disk, such as a fixture's text, lists nothing.
          for (const path of commandListings(command.words, command.cwd).filter(realFs.existsSync))
            check(path, `git: ${command.words.join(' ')}`, command.cwd, true);
        return Reflect.apply(real, Bun, args);
      },
    });
  }
}

/** Glob scans: one lists the fixed part of its pattern under the folder it scans. */
function watchGlobs(check: Check): void {
  const patterns = new WeakMap<Bun.Glob, string>();
  const RealGlob = Bun.Glob;
  class Glob extends RealGlob {
    constructor(pattern: string) {
      super(pattern);
      patterns.set(this, pattern);
    }
  }
  const scans: ('scan' | 'scanSync')[] = ['scan', 'scanSync'];
  for (const name of scans) {
    const real = RealGlob.prototype[name];
    Object.defineProperty(RealGlob.prototype, name, {
      value: function (this: Bun.Glob, options?: unknown): unknown {
        const cwd =
          typeof options === 'string'
            ? options
            : isRecord(options) && typeof options.cwd === 'string'
              ? options.cwd
              : process.cwd();
        check(fixedPart(patterns.get(this) ?? ''), `Glob.${name}`, cwd);
        return Reflect.apply(real, this, [options]);
      },
    });
  }
  Object.defineProperty(Bun, 'Glob', { value: Glob });
}

/** Git listings in the Bun shell, which runs in the folder `.cwd()` names before it starts. */
function watchShell(check: Check): void {
  const realShell = Bun.$;
  Object.defineProperty(Bun, '$', {
    value: new Proxy(realShell, {
      apply(target, thisArgument, args: unknown[]) {
        const shell: unknown = Reflect.apply(target, thisArgument, args);
        const [strings, ...values] = args;
        const parts = Array.isArray(strings) ? strings.filter((part) => typeof part === 'string') : [];
        const script = parts
          .map((part, index) => part + (index < values.length ? [values[index]].flat().join(' ') : ''))
          .join('');
        let cwd = process.cwd();
        const setCwd = isRecord(shell) ? shell.cwd : undefined;
        if (isRecord(shell) && typeof setCwd === 'function')
          Object.defineProperty(shell, 'cwd', {
            value: (folder: unknown): unknown => {
              if (typeof folder === 'string') cwd = folder;
              return Reflect.apply(setCwd, shell, [folder]);
            },
          });
        queueMicrotask(() => {
          for (const path of scriptListings(script, cwd)) check(path, `$\`${script}\``, cwd, true);
        });
        return shell;
      },
    }),
  });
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
  watchFileSystem(listings.check, mockModule);
  watchLaunchers(listings.check);
  watchGlobs(listings.check);
  watchShell(listings.check);
  return listings.failuresOf;
}
