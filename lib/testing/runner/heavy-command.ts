import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { plainName } from '../../security/launched-command';
import { type ShellWord, SCRIPT_FLAG, SHELLS, program, readShell } from '../../security/shell-words';

/**
 * The rule of the heavy command guard (.claude/hooks/refuse-heavy-commands.ts):
 * a whole-repository type check, a type-aware lint, a Next build and a local
 * speech-to-text model each take gigabytes, so they run inside a machine-wide heavy slot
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
  'wsl',
]);
/** Launcher flags that take the next word as their value. */
const VALUE_FLAGS: Readonly<Record<string, ReadonlySet<string>>> = {
  nice: new Set(['-n', '--adjustment']),
  ionice: new Set(['-c', '-n', '-p']),
  timeout: new Set(['-s', '--signal', '-k', '--kill-after']),
  env: new Set(['-u', '--unset', '-C', '--chdir']),
  npx: new Set(['-p', '--package']),
  bunx: new Set(['-p', '--package']),
  node: new Set(['-r', '--require', '--import']),
  wsl: new Set(['-d', '--distribution', '-u', '--user', '--cd']),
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
/** tsc flags that print and exit without building the program. */
const TSC_INFO = new Set(['-v', '--version', '-h', '--help', '--all', '--init', '--showConfig']);

/** A program a simple command starts, or the script of a nested shell (`sh -c`, `sh file`), which keeps its own folder. */
type Started = ({ name: string; args: string[] } | { script: string } | { scriptFile: string }) & {
  /** The folder `wsl --cd` starts it in. */
  startFolder?: string | undefined;
};

/** Bash flags that take the next word as their value, beside a cluster that ends in `o` (`-euo pipefail`). */
const SHELL_VALUE_FLAGS = new Set(['--rcfile', '--init-file']);

/** The script file a shell without `-c` runs, or undefined when it runs none (`bash -n file`, `bash -s`). */
function shellScriptFile(args: readonly string[]): string | undefined {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    if (/^-\w*[ns]/.test(arg)) return undefined;
    if (SHELL_VALUE_FLAGS.has(arg) || /^[-+]\w*[oO]$/.test(arg)) index++;
    else if (!/^[-+]/.test(arg)) return arg;
  }
  return undefined;
}

/** The folder a `wsl` call starts its command in: `--cd <folder>`, `--cd=<folder>` or `~`. */
function wslFolder(flags: readonly string[]): string | undefined {
  for (const [index, flag] of flags.entries()) {
    if (flag === '--cd') return flags[index + 1];
    if (flag.startsWith('--cd=')) return flag.slice('--cd='.length);
    if (flag === '~') return flag;
  }
  return undefined;
}

/** The programs a simple command starts, through launchers, and the scripts of nested shells. */
function startedPrograms(words: ShellWord[]): Started[] {
  const call = program(words);
  if (!call) return [];
  let name = call.name;
  let args = call.args.map((arg) => arg.text);
  let startFolder: string | undefined;
  for (;;) {
    // A Windows session starts its Linux commands through `wsl.exe`.
    if (plainName(name) === 'wsl') name = 'wsl';
    if (SHELLS.has(name)) {
      const flag = args.findIndex((arg) => SCRIPT_FLAG.test(arg));
      const script = flag === -1 ? undefined : args[flag + 1];
      if (script) return [{ script, startFolder }];
      const scriptFile = flag === -1 ? shellScriptFile(args) : undefined;
      return scriptFile ? [{ scriptFile, startFolder }] : [];
    }
    // `command -v tsc` looks a program up.
    if (name === 'command' && /^-[vV]$/.test(args[0] ?? '')) return [];
    // `bun run tsc` and `bun x tsc` start the binary. `bun run typecheck` starts a package
    // script, whose wrapper takes the slot itself, so its name passes as a program.
    if (name === 'bun' && (args[0] === 'run' || args[0] === 'x' || args[0] === 'exec')) args = args.slice(1);
    else if (
      (name === 'pnpm' || name === 'npm' || name === 'yarn') &&
      (args[0] === 'exec' || args[0] === 'dlx')
    )
      args = args.slice(1);
    else if (!LAUNCHERS.has(name) && name !== 'bun') return [{ name, args, startFolder }];
    const values = VALUE_FLAGS[name];
    let index = 0;
    while (index < args.length) {
      const arg = args[index] ?? '';
      // In `-0n 20` the last flag of the cluster takes the value.
      if (values?.has(arg.replace(/^-\w+(\w)$/, '-$1'))) index += 2;
      else if (
        arg.startsWith('-') ||
        ASSIGNMENT.test(arg) ||
        (name === 'timeout' && /^\d/.test(arg)) ||
        (name === 'wsl' && arg === '~')
      )
        index += 1;
      else break;
    }
    const head = args[index];
    if (!head) return [{ name, args: [] }];
    if (name === 'wsl') startFolder = wslFolder(args.slice(0, index));
    // `wsl "cd x && y"` hands its one word to a shell as a line.
    if (name === 'wsl' && /\s/.test(head)) return [{ script: head, startFolder }];
    name = basename(head).replace(/\.[cm]?js$/, '');
    args = args.slice(index + 1);
  }
}

/** The value of `-p`/`--project`/`-b`/`--build` (the `--build` default is the folder's tsconfig). */
function tscProject(args: readonly string[]): string | undefined {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    const inline = /^--project=(.+)$/.exec(arg);
    if (inline?.[1]) return inline[1];
    if (arg === '-p' || arg === '--project') return args[index + 1] ?? '.';
    if (arg === '-b' || arg === '--build') {
      const next = args[index + 1];
      return next && !next.startsWith('-') ? next : '.';
    }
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
]);

const SLOT = 'outside the machine-wide heavy slots (lib/testing/runner/heavy-slot.ts)';
const DELIBERATE =
  'For other deliberate heavy work, wrap the command: `bun scripts/heavy.ts -- <command>` waits for a slot.';

/** A program a shell command starts, past its launchers, in the folder it starts in, with the words of its simple command. */
/**
 * `assignments` are the `NAME=value` words in force when it starts, oldest first: those of the shells
 * around it, an earlier `export` or bare assignment of its own script, and its own prefix or `env` words.
 */
export type StartedProgram = {
  name: string;
  args: string[];
  folder: string;
  assignments: readonly string[];
  /** Script files the whole command writes before this start: on disk they still hold their old text. */
  written: ReadonlySet<string>;
};

/** The largest script the guard reads; an agent's own script is a few KiB. */
const READABLE_SCRIPT_BYTES = 256 * 1024;

/**
 * The text of a script a command names, or undefined when it is no readable file of a script's size
 * or the command itself writes it first.
 */
function scriptText(path: string, folder: string, written: ReadonlySet<string>): string | undefined {
  const file = resolve(folder, expandHome(path));
  if (written.has(file)) return undefined;
  try {
    const found = statSync(file);
    return found.isFile() && found.size <= READABLE_SCRIPT_BYTES ? readFileSync(file, 'utf8') : undefined;
  } catch {
    // -- A script that is missing or unreadable passes, as the threat model of heavyCommandRefusal states.
    return undefined;
  }
}

const PYTHON = /^python(?:\d+(?:\.\d+)?)?$/;
/** Python flags that take the next word as their value. */
const PYTHON_VALUE_FLAGS = new Set(['-W', '-X']);
/** Command-line programs that run a Whisper model on this machine. */
const SPEECH_PROGRAMS = new Set(['whisper', 'whisper-ctranslate2', 'whisper-cli', 'whisperx']);
const SPEECH_IMPORT = /(?:^|[\n;])\s*(?:import|from)\s+(?:faster_whisper|whisper|whisperx)\b/;

/**
 * Whether a program runs a speech-to-text model on this machine: a Whisper command, or Python with a
 * module, code or script file that loads one. On 2026-12-26 two such scripts, 2.2 GB and up to 9
 * threads each, ran on the PC beside a type check in its heavy slot, and the machine stalled for half
 * an hour (werk-flow/werkflow-app#1644).
 */
function runsSpeechModel({ name, args, folder, written }: StartedProgram): boolean {
  if (args.some((arg) => arg === '--help' || arg === '-h' || arg === '--version')) return false;
  if (SPEECH_PROGRAMS.has(name)) return true;
  if (!PYTHON.test(name)) return false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    const value = args[index + 1] ?? '';
    if (arg === '-m') return SPEECH_PROGRAMS.has(value);
    if (arg === '-c') return SPEECH_IMPORT.test(value);
    if (PYTHON_VALUE_FLAGS.has(arg)) index++;
    else if (!arg.startsWith('-')) return SPEECH_IMPORT.test(scriptText(arg, folder, written) ?? '');
  }
  return false;
}

/** The refusal of one started program, or undefined when it is light or sanctioned. */
function programRefusal(started: StartedProgram): string | undefined {
  const cwd = started.folder;
  const { name, args } = started;
  const shown = [name, ...args].join(' ').slice(0, 100);
  if (name === 'tsc' || name === 'tsgo') {
    if (args.some((arg) => TSC_INFO.has(arg))) return undefined;
    const project = tscProject(args);
    // Files named on the command line replace the project; `--incremental false` names no file.
    if (!project && operands(args, TSC_VALUE_FLAGS).some((operand) => LINTED.test(operand))) return undefined;
    if (!checksCheckout(project, cwd)) return undefined;
    return [
      `Refused: \`${shown}\` type-checks the whole repository ${SLOT}.`,
      'Type-check through `bun run check:changed` while you work, `bun run typecheck` (TypeScript 7 in a heavy slot),',
      'or `bun run test:verify --group static:typecheck` (Boat or a heavy slot).',
      DELIBERATE,
    ].join(' ');
  }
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
  if (runsSpeechModel(started))
    return [
      `Refused: \`${shown}\` runs a speech-to-text model ${SLOT}. One takes over 2 GB and most cores for minutes.`,
      'Run it on the VM, not on the PC or the Mac, whose one heavy slot it would hold against every check, and one recording at a time:',
      '`bun ~/code/werkflow-app/scripts/heavy.ts -- <command>` waits for a slot from any folder.',
    ].join(' ');
  return undefined;
}

/**
 * The refusal of a shell command, started in `cwd`, that runs a whole-repository
 * `tsc`, a type-aware eslint in a checkout, `next build` or a speech-to-text model directly, through any launcher,
 * env prefix, chain, `sh -c` script or shell script file; or undefined. A `cd` moves the folder for the commands after it;
 * with a subshell, every folder the shell may be in counts.
 * Package scripts and `bun scripts/heavy.ts` take a heavy slot and pass.
 *
 * Threat model: the guard stops habit, an agent typing the heavy command it
 * knows. Deliberate evasion (an alias, an executable script, another interpreter)
 * is a rule violation it does not claim to catch, and a command it cannot read
 * passes, as does one sent to another machine through `ssh`.
 */
export function heavyCommandRefusal(command: string, cwd: string): string | undefined {
  return startedProgramRefusal(command, cwd, programRefusal);
}

/** The files a simple command replaces: the targets of `>`, attached or not, and the operands of `tee`. An append keeps the old text. */
function writtenFiles(words: readonly ShellWord[]): string[] {
  const targets = words.flatMap((word, index) => {
    const redirection = /^\d*>\|?([^>|].*)?$/.exec(word.text);
    return redirection ? [redirection[1] ?? words[index + 1]?.text ?? ''] : [];
  });
  const call = program([...words]);
  const operandsOfTee = call?.name === 'tee' ? call.args.map((arg) => arg.text) : [];
  return operandsOfTee.includes('-a') ? targets : [...targets, ...operandsOfTee];
}

/** Runs a program with `input` on its stdin. */
type RunWithInput = (
  command: string,
  args: readonly string[],
  input: string,
) => { readonly status: number | null; readonly stderr: string };

/** Under the hook's own timeout in .claude/settings.json (20 s), so a WSL that does not answer lets the call pass. */
const WSL_ANSWER_MILLISECONDS = 15_000;
const runWithInput: RunWithInput = (command, args, input) =>
  spawnSync(command, args, { input, encoding: 'utf8', timeout: WSL_ANSWER_MILLISECONDS });

/**
 * The refusal of a hook call from a Claude session on Windows, judged inside WSL by the hook of the
 * checkout there. Such a session starts its work through `wsl.exe`, and only WSL can read the
 * Linux paths its commands name. A WSL that gives no refusal passes the call. A command that does not
 * name `wsl` skips the question, which takes 1 to 2 s (measured on the PC).
 */
export function refusalInWsl(
  command: string,
  call: string,
  run: RunWithInput = runWithInput,
): string | undefined {
  if (!/\bwsl\b/i.test(command)) return undefined;
  const hook = '"$HOME/code/werkflow-app/.claude/hooks/refuse-heavy-commands.ts"';
  const judged = run('wsl.exe', ['-e', 'bash', '-c', `PATH="$HOME/.bun/bin:$PATH" exec bun ${hook}`], call);
  return judged.status === 2 ? judged.stderr.trim() : undefined;
}

/**
 * The first refusal `judge` gives a program the shell command starts from `cwd`:
 * through any launcher, env prefix, chain, `sh -c` script or shell script file, and from every
 * folder a `cd` may have reached. The walk of the heavy command guard, shared
 * with the second-stack guard (second-stack.ts). `inherited` are the
 * assignments of the shells around a nested script.
 */
export function startedProgramRefusal(
  command: string,
  cwd: string,
  judge: (started: StartedProgram) => string | undefined,
  inherited: readonly string[] = [],
  written: Set<string> = new Set(),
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
    for (const file of writtenFiles(words))
      for (const folder of folders) written.add(resolve(folder, expandHome(file)));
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
      for (const base of folders) {
        const folder = resolve(base, expandHome(started.startFolder ?? '.'));
        let reason: string | undefined;
        // A nested shell's script starts from this folder, and its own cd stays inside it.
        if ('name' in started)
          reason = judge({ name: started.name, args: started.args, folder, assignments, written });
        else if (depth < 4) {
          const script =
            'script' in started ? started.script : scriptText(started.scriptFile, folder, written);
          if (script) reason = startedProgramRefusal(script, folder, judge, assignments, written, depth + 1);
        }
        if (reason) return reason;
      }
  }
  return undefined;
}

/** An opening parenthesis that is no `$(` substitution, `$((` arithmetic or `name()` definition: a subshell, roughly. A `cd` in a function's body counts as run where it stands. */
const SUBSHELL = /(?:^|[^$(])\((?![()])/;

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
