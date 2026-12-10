import { type ShellWord, program } from './shell-words';

// The program a shell command runs through launchers such as `env`, `timeout` and `wsl`, for the
// read guard (lib/security/boat-key-access.ts).

/**
 * A program that runs the command in its arguments: the options to skip before it, the positional
 * words before it, and the options that name the folder it runs in.
 */
type Launcher = { valueFlags: ReadonlySet<string>; positionals: number; chdirFlags?: ReadonlySet<string> };
const LAUNCHERS: ReadonlyMap<string, Launcher> = new Map([
  [
    'env',
    {
      valueFlags: new Set(['-u', '--unset', '-C', '--chdir', '-S', '--split-string']),
      positionals: 0,
      chdirFlags: new Set(['-C', '--chdir']),
    },
  ],
  // A Windows session reaches WSL through wsl.exe: `wsl [--cd <folder>] [-e] <command>`.
  [
    'wsl',
    {
      valueFlags: new Set([
        '-d',
        '--distribution',
        '--distribution-id',
        '-u',
        '--user',
        '--cd',
        '--shell-type',
      ]),
      positionals: 0,
      chdirFlags: new Set(['--cd']),
    },
  ],
  ['nice', { valueFlags: new Set(['-n', '--adjustment']), positionals: 0 }],
  ['nohup', { valueFlags: new Set(), positionals: 0 }],
  ['timeout', { valueFlags: new Set(['-s', '--signal', '-k', '--kill-after']), positionals: 1 }],
  ['command', { valueFlags: new Set(), positionals: 0 }],
  ['exec', { valueFlags: new Set(['-a']), positionals: 0 }],
  ['stdbuf', { valueFlags: new Set(['-i', '-o', '-e']), positionals: 0 }],
  ['ionice', { valueFlags: new Set(['-c', '-n', '-t']), positionals: 0 }],
  ['xargs', { valueFlags: new Set(['-n', '-I', '-P', '-d', '-L', '-s', '-E', '-a']), positionals: 0 }],
]);
const ASSIGNMENT = /^[A-Za-z_]\w*=/;
/** A program's plain name, as Windows may also spell it: `C:\Windows\System32\wsl.exe` is `wsl`. */
export function plainName(name: string): string {
  return name
    .slice(name.lastIndexOf('\\') + 1)
    .replace(/\.exe$/i, '')
    .toLowerCase();
}

/**
 * The program a simple command runs, by its plain name, and its arguments, through launchers such
 * as `env`, `timeout` and `wsl`. `scripts` holds the line `wsl` hands its shell: its words joined.
 * `viaWsl` marks a program wsl runs: a Linux program, whatever shell started wsl.
 */
export function innerCommand(words: ShellWord[]):
  | {
      name: string;
      args: ShellWord[];
      viaXargs: boolean;
      viaWsl: boolean;
      chdir: string[];
      scripts: string[];
    }
  | undefined {
  let run = program(words);
  let viaXargs = false;
  let viaWsl = false;
  const chdir: string[] = [];
  const scripts: string[] = [];
  for (let depth = 0; run && depth < 4; depth++) {
    const name = plainName(run.name);
    const launcher = LAUNCHERS.get(name);
    if (!launcher) return { ...run, name, viaXargs, viaWsl, chdir, scripts };
    viaXargs ||= name === 'xargs';
    viaWsl ||= name === 'wsl';
    let index = 0;
    let positionals = launcher.positionals;
    // After `-e` or `--exec`, wsl runs its words as a program and its arguments, with no shell.
    let exec = false;
    while (index < run.args.length) {
      const text = run.args[index]?.text ?? '';
      const attached = /^(--[\w-]+)=/.exec(text)?.[1];
      if (name === 'wsl' && (text === '-e' || text === '--exec')) {
        exec = true;
        index++;
        break;
      } else if (launcher.valueFlags.has(text)) {
        if (launcher.chdirFlags?.has(text)) chdir.push(run.args[index + 1]?.text ?? '');
        index += 2;
      } else if (name === 'wsl' && text === '~') {
        // `wsl ~` starts in the home folder.
        chdir.push(text);
        index++;
      } else if (text.startsWith('-') || (name === 'env' && ASSIGNMENT.test(text))) {
        if (attached && launcher.chdirFlags?.has(attached)) chdir.push(text.slice(attached.length + 1));
        index++;
      } else if (positionals > 0) {
        positionals--;
        index++;
      } else break;
    }
    // Without `-e`, wsl joins its words into one line for its shell, so `wsl "ls -R ~"` lists home.
    if (name === 'wsl' && !exec)
      scripts.push(
        run.args
          .slice(index)
          .map((arg) => arg.text)
          .join(' '),
      );
    run = program(run.args.slice(index));
  }
  if (run) return { ...run, name: plainName(run.name), viaXargs, viaWsl, chdir, scripts };
  // A line with no program word, such as `wsl "X=1 ls -R ~"`, still reaches wsl's shell.
  return scripts.length ? { name: '', args: [], viaXargs, viaWsl, chdir, scripts } : undefined;
}
