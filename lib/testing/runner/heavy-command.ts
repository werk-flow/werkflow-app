import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { type ShellWord, SCRIPT_FLAG, SHELLS, program, readShell } from '../../security/shell-words';

/**
 * The rule of the heavy command guard (.claude/hooks/refuse-heavy-commands.ts):
 * a whole-repository type check, a type-aware lint and a Next build each
 * take gigabytes, so they run inside a machine-wide heavy slot
 * (lib/testing/runner/heavy-slot.ts), on Boat, or, for a lint of a few files,
 * where the machine has room beside a heavy command. Run directly, several overlap
 * and stall the shared PC. The guard refuses the direct form and names the
 * sanctioned one.
 */

/**
 * Type-aware eslint's peak memory on the 16 GB PC (werk-flow/werkflow-planning#94):
 * 1.23 GiB for 1 file, 1.42 for 52, 1.80 for 148, 2.58 for 316, and 3.3 to 4.1
 * for the repository's 2,800 (heavy-slot.ts). The lints agents run most name a
 * few files or one feature folder (12 to 65 files). Above this many files, a
 * lint takes a heavy slot. Up to it, a lint takes one only where the machine has no
 * room for it beside a heavy command (smallLintFits, machine-room.ts).
 */
export const BROAD_LINT_FILES = 150;

/** The old-space heap, in MiB, that a whole-repository lint or build needs. */
const HEAVY_NODE_HEAP_MB = 4096;

/**
 * The old-space heap, in MiB, for `next build`. Its TypeScript step checks the whole repository
 * in Node: on 2026-12-18 that took 5.13 GB (`tsc --extendedDiagnostics`, 8,012 files) and ran out
 * of the 4,096 MiB heap on CI and locally. A build's heavy slot reserves 9 GiB (heavy-slot.ts).
 */
export const NEXT_BUILD_HEAP_MB = 6144;

/**
 * NODE_OPTIONS for a whole-repository lint or build: the caller's options plus a fixed heap.
 * Node's default heap scales with the machine's memory (about 2 GiB in a 6 GiB container), so
 * without it the same tree passes on a large runner and runs out of memory on a small one.
 */
export function withHeavyNodeHeap(nodeOptions: string | undefined, heapMb = HEAVY_NODE_HEAP_MB): string {
  return `${nodeOptions ?? ''} --max-old-space-size=${heapMb}`.trim();
}
const LINTED = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** Runners that start their first operand as the program: `bunx tsc`, `node .../tsc`, `timeout 600 tsc`. */
const LAUNCHERS = new Set([
  'bunx',
  'npx',
  'node',
  'env',
  'nice',
  'ionice',
  'nohup',
  'timeout',
  'exec',
  'command',
  'time',
  'xargs',
]);
/** Launcher flags that take the next word as their value. */
const VALUE_FLAGS: Readonly<Record<string, ReadonlySet<string>>> = {
  bun: new Set(['--cwd', '--config', '-c']),
  nice: new Set(['-n', '--adjustment']),
  ionice: new Set(['-c', '-n', '-p']),
  timeout: new Set(['-s', '--signal', '-k', '--kill-after']),
  env: new Set(['-u', '--unset', '-C', '--chdir']),
  npx: new Set(['-p', '--package']),
  bunx: new Set(['-p', '--package']),
  node: new Set(['-r', '--require', '--import']),
  xargs: new Set([
    '-I',
    '-J',
    '-n',
    '--max-args',
    '-L',
    '-P',
    '--max-procs',
    '--max-chars',
    '--process-slot-var',
    '-d',
    '--delimiter',
    '-s',
    '-a',
    '--arg-file',
    '-E',
  ]),
};
const ASSIGNMENT = /^[A-Za-z_]\w*=/;
/** Commands routed through the setup turn by both the hook and install-with-room.ts. */
export const BUN_INSTALL_COMMANDS: ReadonlySet<string> = new Set([
  'install',
  'i',
  'ci',
  'add',
  'a',
  'remove',
  'r',
  'rm',
  'update',
  'up',
]);
/** tsc flags that print and exit without building the program. */
const TSC_INFO = new Set(['-v', '--version', '-h', '--help', '--all', '--init', '--showConfig']);

/** A program a simple command starts, or the script of a nested `sh -c`, which keeps its own folder. */
type Started = { name: string; args: string[] } | { script: string };

/** The programs a simple command starts, through launchers, and the scripts of nested shells. */
function startedPrograms(words: ShellWord[]): Started[] {
  const call = program(words);
  if (!call) return [];
  let name = call.name;
  let args = call.args.map((arg) => arg.text);
  for (;;) {
    if (SHELLS.has(name)) {
      const flag = args.findIndex((arg) => SCRIPT_FLAG.test(arg));
      const script = flag === -1 ? undefined : args[flag + 1];
      return script ? [{ script }] : [];
    }
    // `bun run tsc` and `bun x tsc` start the binary. `bun run typecheck` starts a package
    // script, whose wrapper takes the slot itself, so its name passes as a program.
    const bunLauncher = name === 'bun' && (args[0] === 'run' || args[0] === 'x' || args[0] === 'exec');
    if (bunLauncher) args = args.slice(1);
    else if (
      (name === 'pnpm' || name === 'npm' || name === 'yarn') &&
      (args[0] === 'exec' || args[0] === 'dlx')
    )
      args = args.slice(1);
    else if (!LAUNCHERS.has(name) && name !== 'bun') return [{ name, args }];
    const values = VALUE_FLAGS[name];
    let index = 0;
    while (index < args.length) {
      const arg = args[index] ?? '';
      // In `-0n 20` the last flag of the cluster takes the value.
      if (values?.has(arg.replace(/^-\w+(\w)$/, '-$1'))) index += 2;
      else if (arg.startsWith('-') || ASSIGNMENT.test(arg) || (name === 'timeout' && /^\d/.test(arg)))
        index += 1;
      else break;
    }
    const head = args[index];
    if (!head) return [{ name, args: [] }];
    if (!bunLauncher && name === 'bun' && BUN_INSTALL_COMMANDS.has(head))
      return [{ name, args: [head, ...args.slice(0, index), ...args.slice(index + 1)] }];
    name = basename(head).replace(/\.[cm]?js$/, '');
    args = args.slice(index + 1);
  }
}

/** The value of `-p`/`--project`. */
function tscProject(args: readonly string[]): string | undefined {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    const inline = /^--project=(.+)$/.exec(arg);
    if (inline?.[1]) return inline[1];
    if (arg === '-p' || arg === '--project') return args[index + 1] ?? '.';
  }
  return undefined;
}

/** Operands of an argument list: words that are no flags and no flag values the guard knows. */
export function operands(args: readonly string[], valueFlags: ReadonlySet<string>): string[] {
  const found: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    if (arg === '--') {
      found.push(...args.slice(index + 1));
      break;
    }
    if (valueFlags.has(arg)) index++;
    else if (!arg.startsWith('-')) found.push(arg);
  }
  return found;
}

const ESLINT_VALUE_FLAGS = new Set([
  '-c',
  '--config',
  '-f',
  '--format',
  '-o',
  '--output-file',
  '--rule',
  '--max-warnings',
  '--ext',
  '--parser',
  '--parser-options',
  '--plugin',
  '--resolve-plugins-relative-to',
  '--rulesdir',
  '--ignore-path',
  '--ignore-pattern',
  '--cache-location',
  '--cache-strategy',
  '--env',
  '--global',
  '--stdin-filename',
  '--concurrency',
]);
/** The paths an eslint call lints: its operands, or its working folder when it names none. */
export function eslintTargets(args: readonly string[]): string[] {
  const targets = operands(args, ESLINT_VALUE_FLAGS);
  return targets.length ? targets : ['.'];
}

/** A part of a whole-repository lint: the paths it lints, without the files its ignore patterns match. */
export type LintPart = { readonly paths: readonly string[]; readonly ignores: readonly string[] };

/**
 * The parts of a whole-repository lint, one eslint process each. A type-aware lint keeps what it
 * learned about each linted file until its process exits: the checker's types and the token nodes
 * typescript-estree caches on every source file. Each process starts from the whole program, about
 * 1.7 GiB live, and grows by 0.4 to 0.8 MiB per linted file, most under lib/. One process over the
 * repository's 4,200 files reached 3.8 GiB live of its 4 GiB heap. lib/testing and tests in one part
 * reached 2.9 GiB live and ran out of heap on Boat; components with everything outside lib and tests
 * did so in CI. In a folder split by letters, one part takes every name that the ranges of the
 * others leave out, so every file falls into one part.
 */
export const WHOLE_LINT_PARTS: readonly LintPart[] = [
  { paths: ['lib'], ignores: ['lib/[g-z]*'] },
  { paths: ['lib'], ignores: ['lib/[!g-m]*'] },
  { paths: ['lib'], ignores: ['lib/[!n-s]*'] },
  { paths: ['lib'], ignores: ['lib/[!t-z]*', 'lib/testing'] },
  { paths: ['lib/testing'], ignores: [] },
  { paths: ['tests'], ignores: [] },
  { paths: ['components'], ignores: ['components/[l-z]*'] },
  { paths: ['components'], ignores: ['components/[!l-z]*'] },
  { paths: ['.'], ignores: ['lib', 'tests', 'components'] },
];

/**
 * The heap ceiling, in MiB, of each part. Each part stays under 2.6 GiB live, so the next growth
 * fails here, with room left, before it outgrows what a heavy slot counts. A part that runs
 * out of heap is split in WHOLE_LINT_PARTS; its heap is never raised.
 */
const LINT_PART_HEAP_MB = 3072;

/**
 * V8's young generation, in MiB, for a whole-repository lint, beside its old-space heap. At Node's
 * default of 16 the collector promotes much of what a type-aware lint drops a moment later: a part
 * spent a fifth of its time collecting, and took 18.0 s instead of 21.5 with 64 (2026-12-24, the Mac).
 */
export const LINT_YOUNG_GENERATION_MB = 64;

/**
 * How many parts of a whole-repository lint run at once. A part keeps one core busy and takes about
 * 3 GB, and CI's Lint job has a runner of 2 cores and 16 GB for itself. On a shared machine a heavy
 * slot stands for one such process.
 */
export const lintLanes = (environment: Readonly<Record<string, string | undefined>>): number =>
  environment.CI === 'true' ? 2 : 1;

/** Flags that keep their meaning when the whole repository lints in parts. */
const PART_SAFE_FLAGS = new Set(['--fix']);

/**
 * The eslint argument lists `bun run lint` runs one after another, and the heap each gets. A lint
 * of the whole repository, with no argument or only `--fix`, runs in WHOLE_LINT_PARTS. Any other
 * lint (named paths, a formatter, an output file, a warning limit, its own ignores, stdin) runs as
 * one process with the heavy heap, as eslint documents it.
 */
export function lintRuns(args: readonly string[]): { runs: string[][]; heapMb: number } {
  if (!args.every((arg) => PART_SAFE_FLAGS.has(arg)))
    return { runs: [[...args]], heapMb: HEAVY_NODE_HEAP_MB };
  const runs = WHOLE_LINT_PARTS.map(({ paths, ignores }) => [
    ...args,
    ...paths,
    ...ignores.flatMap((pattern) => ['--ignore-pattern', pattern]),
  ]);
  return { runs, heapMb: LINT_PART_HEAP_MB };
}

const TSC_VALUE_FLAGS = new Set([
  '-p',
  '--project',
  '--target',
  '--module',
  '--lib',
  '--outDir',
  '--rootDir',
  '--jsx',
  '--generateTrace',
  '--generateCpuProfile',
]);

const SLOT = 'outside the machine-wide heavy slots (lib/testing/runner/heavy-slot.ts)';
const DELIBERATE =
  'For other deliberate heavy work, wrap the command: `bun scripts/heavy.ts -- <command>` waits for a slot.';

/** A program a shell command starts, past its launchers, in the folder it starts in, with the words of its simple command. */
/**
 * `assignments` are the `NAME=value` words in force when it starts, oldest first: those of the shells
 * around it, an earlier `export` or bare assignment of its own script, and its own prefix or `env` words.
 */
export type StartedProgram = { name: string; args: string[]; folder: string; assignments: readonly string[] };

/** Whether a started program is a tsc that checks the whole repository. */
function isRepositoryTypeCheck({ name, args, folder }: StartedProgram): boolean {
  if (name !== 'tsc' && name !== 'tsgo') return false;
  // Build mode names projects as operands, and its `-v` means verbose.
  if (args[0] === '-b' || args[0] === '--build') {
    const flags = args.slice(1);
    if (flags.some((arg) => arg !== '-v' && TSC_INFO.has(arg))) return false;
    const projects = operands(flags, TSC_VALUE_FLAGS).filter((word) => word !== 'true' && word !== 'false');
    return projects.length
      ? projects.some((project) => checksCheckout(project, folder))
      : checksCheckout(undefined, folder);
  }
  if (args.some((arg) => TSC_INFO.has(arg))) return false;
  const project = tscProject(args);
  // Files named on the command line replace the project; `--incremental false` names no file.
  if (!project && operands(args, TSC_VALUE_FLAGS).some((operand) => LINTED.test(operand))) return false;
  return checksCheckout(project, folder);
}

/** Inspect the heavy wrapper's command without reparsing its quoted arguments as a shell script. */
function wrappedRefusal(
  command: readonly string[],
  cwd: string,
  judge: (started: StartedProgram) => string | undefined,
): string | undefined {
  const words = command.map((text) => ({ text, raw: text, globs: false, expands: false }));
  for (const started of startedPrograms(words)) {
    const reason =
      'script' in started
        ? startedProgramRefusal(started.script, cwd, judge)
        : judge({ ...started, folder: cwd, assignments: [] });
    if (reason) return reason;
  }
  return undefined;
}

/** Whether a command, given as its words and started in `cwd`, type-checks the whole repository. */
export const typeChecksRepository = (command: readonly string[], cwd: string): boolean =>
  wrappedRefusal(command, cwd, (started) => (isRepositoryTypeCheck(started) ? started.name : undefined)) !==
  undefined;

/** The refusal of one started program, or undefined when it is light or sanctioned. */
function programRefusal(started: StartedProgram): string | undefined {
  const cwd = started.folder;
  const { name, args } = started;
  const shown = [name, ...args].join(' ').slice(0, 100);
  if (isRepositoryTypeCheck(started))
    return [
      `Refused: \`${shown}\` type-checks the whole repository ${SLOT}.`,
      'Type-check through `bun run check:changed` while you work, `bun run typecheck` (TypeScript 7 in a heavy slot),',
      'or `bun run test:verify --group static:typecheck` (Boat or a heavy slot).',
      DELIBERATE,
    ].join(' ');
  if (name === 'eslint') {
    if (args.some((arg) => arg === '--version' || arg === '-v' || arg === '--help' || arg === '-h'))
      return undefined;
    if (!isInCheckout(cwd)) return undefined;
    return [
      `Refused: \`${shown}\` lints with type-aware rules ${SLOT}. Even one file takes over 1 GiB, and a direct run cannot wait for room.`,
      'Lint your changes with `bun run check:changed`, or name the files from the repository root: `bun run lint path/to/file.ts` takes the same flags, and waits only where the machine has no room. It starts in the root from any folder, so a path relative to a subfolder names something else.',
      'Lint the whole repository with `bun run test:verify --group static:lint` (Boat or a heavy slot) or `bun run lint` (a heavy slot).',
      DELIBERATE,
    ].join(' ');
  }
  if (name === 'next' && args[0] === 'build')
    return [
      `Refused: \`${shown}\` runs a Next production build ${SLOT}, and its output is not the recorded build the test server serves.`,
      'Run `bun run test:server` to build and serve, or `bun run build` to build alone; both take a heavy slot.',
    ].join(' ');
  return undefined;
}

/**
 * The refusal of a shell command, started in `cwd`, that runs a whole-repository
 * `tsc`, a type-aware eslint in a checkout, or `next build` directly, through any launcher, env prefix, chain or `sh -c`
 * script; or undefined. A `cd` moves the folder for the commands after it;
 * with a subshell, every folder the shell may be in counts.
 * A heavy slot covers those checks. Bun dependency changes still need the setup
 * turn, even inside `bun scripts/heavy.ts`.
 *
 * Threat model: the guard stops habit, an agent typing the heavy command it
 * knows. Deliberate evasion (an alias, a script file, an interpreter) is a rule
 * violation it does not claim to catch, and a command it cannot read passes.
 */
export function heavyCommandRefusal(command: string, cwd: string): string | undefined {
  function installRefusal({ name, args, folder }: StartedProgram): string | undefined {
    // scripts/heavy.ts takes only a heavy slot, never the setup turn.
    if (name === 'heavy.ts')
      return wrappedRefusal(args.slice(args.indexOf('--') + 1), folder, installRefusal);
    const verb = args[0];
    if (name !== 'bun' || !verb || !BUN_INSTALL_COMMANDS.has(verb)) return undefined;
    if (args.includes('--help') || args.includes('-h')) return undefined;
    const at = args.indexOf('--cwd');
    const target = at === -1 ? args.find((arg) => arg.startsWith('--cwd='))?.slice(6) : args[at + 1];
    const path = target ? resolve(folder, expandHome(target)) : folder;
    // The checkout may be created earlier in this very command.
    if (!isInCheckout(path) && (existsSync(join(path, 'package.json')) || !isInCheckout(cwd)))
      return undefined;
    const action =
      (verb === 'install' || verb === 'i') && args.includes('--lockfile-only') ? '--lockfile-only' : verb;
    return `Refused: this operation needs the setup turn. Run \`bun scripts/install-with-room.ts ${action}\` in the checkout with the remaining arguments.`;
  }
  // Keep the actionable typecheck/build refusal first in a chain.
  let install: string | undefined;
  const heavy = startedProgramRefusal(command, cwd, (started) => {
    install ??= installRefusal(started);
    return programRefusal(started);
  });
  return heavy ?? install;
}

/**
 * The first refusal `judge` gives a program the shell command starts from `cwd`:
 * through any launcher, env prefix, chain or `sh -c` script, and from every
 * folder a `cd` may have reached. The walk of the heavy command guard, shared
 * with the second-stack guard (second-stack.ts). `inherited` are the
 * assignments of the shells around a nested script.
 */
export function startedProgramRefusal(
  command: string,
  cwd: string,
  judge: (started: StartedProgram) => string | undefined,
  inherited: readonly string[] = [],
  depth = 0,
): string | undefined {
  const reading = readShell(command);
  if (!reading) return undefined;
  // An `export NAME=value` or a bare `NAME=value` holds for the commands after it. As with `cd`,
  // one inside a subshell may not apply outside it; the walk keeps it either way.
  const exported: string[] = [];
  // The reader does not keep a subshell's scope, so with one a `cd` may or may not have
  // applied: the guard keeps every folder the shell may be in and judges from each.
  const scoped = SUBSHELL.test(command);
  let folders = new Set([cwd]);
  for (const words of reading.commands) {
    const call = program(words);
    if (call?.name === 'cd') {
      const [target] = call.args;
      if (target?.expands || target?.text === '-') continue;
      const moved = [...folders].map((folder) =>
        target ? resolve(folder, expandHome(target.text)) : homedir(),
      );
      folders = new Set(scoped ? [...folders, ...moved] : moved);
      continue;
    }
    const own = words.map((word) => word.text).filter((word) => ASSIGNMENT.test(word));
    if (!call || call.name === 'export') {
      exported.push(...own);
      continue;
    }
    const assignments = [...inherited, ...exported, ...own];
    for (const started of startedPrograms(words))
      for (const folder of folders) {
        let reason: string | undefined;
        // A nested shell's script starts from this folder, and its own cd stays inside it.
        if (!('script' in started)) reason = judge({ ...started, folder, assignments });
        else if (depth < 4)
          reason = startedProgramRefusal(started.script, folder, judge, assignments, depth + 1);
        if (reason) return reason;
      }
  }
  return undefined;
}

/** An opening parenthesis that is no `$(` substitution or `$((` arithmetic: a subshell, roughly. */
const SUBSHELL = /(?:^|[^$(])\((?!\()/;

const expandHome = (path: string): string =>
  path === '~' ? homedir() : path.startsWith('~/') ? join(homedir(), path.slice(2)) : path;

/** Whether a folder is the root of a WerkFlow app checkout, where any tsconfig spans the repository. */
function isCheckoutRoot(folder: string): boolean {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    return (
      typeof manifest === 'object' && manifest !== null && Reflect.get(manifest, 'name') === 'werkflow-app'
    );
  } catch {
    return false;
  }
}

/** Whether a folder lies in a WerkFlow app checkout, whose eslint rules are type-aware. */
function isInCheckout(folder: string): boolean {
  if (isCheckoutRoot(folder)) return true;
  const parent = dirname(folder);
  return parent !== folder && isInCheckout(parent);
}

/**
 * Whether tsc, run in `cwd`, checks a checkout's root project: the named project
 * (a tsconfig or its folder), or without one the nearest tsconfig.json at or
 * above `cwd`, as TypeScript searches.
 */
function checksCheckout(project: string | undefined, cwd: string): boolean {
  if (project !== undefined) {
    const absolute = resolve(cwd, expandHome(project));
    return isCheckoutRoot(
      existsSync(absolute) && statSync(absolute).isDirectory() ? absolute : dirname(absolute),
    );
  }
  for (let folder = cwd; ; folder = dirname(folder)) {
    if (existsSync(join(folder, 'tsconfig.json'))) return isCheckoutRoot(folder);
    if (dirname(folder) === folder) return false;
  }
}

const GLOB = /[*?[{]/;

/**
 * How many lintable files the eslint operands name from `cwd`, read from git's
 * tracked and unignored files. A glob is matched as eslint matches it, braces
 * included; outside a repository git lists nothing, and such a lint is no WerkFlow lint.
 */
export function lintedFileCount(targets: readonly string[], cwd: string): number {
  const git = (args: readonly string[]): string[] => {
    const run = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return run.status === 0 ? run.stdout.split('\0') : [];
  };
  const list = (pathspecs: readonly string[]): string[] =>
    git([
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '-z',
      '--full-name',
      '--',
      ...pathspecs,
    ]).filter((file) => LINTED.test(file));
  const paths = targets.map(expandHome);
  const plain = paths.filter((path) => !GLOB.test(path));
  // A glob may leave the working folder (`../components/**`), so it is matched as an absolute path.
  const globs = paths.filter((path) => GLOB.test(path)).map((glob) => new Bun.Glob(resolve(cwd, glob)));
  const files = new Set(plain.length ? list(plain) : []);
  const top = git(['rev-parse', '--show-toplevel'])[0]?.trim();
  if (globs.length && top)
    for (const file of list([':/'])) if (globs.some((glob) => glob.match(join(top, file)))) files.add(file);
  return files.size;
}
