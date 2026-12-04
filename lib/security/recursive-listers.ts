import type { ShellWord } from './shell-words';

// Programs that print the name of every file below a folder. The read guard
// (lib/security/boat-key-access.ts) refuses them on a folder whose file names
// are private, such as a customer's raw documents.

/** PowerShell's lister by its name and aliases, as the guard spells a program: in lower case. */
const POWERSHELL_LISTERS = new Set(['get-childitem', 'gci', 'dir']);
/** `-Recurse` and `-Depth`, which PowerShell matches in any case and by an unambiguous prefix (`-r`, `-dep`). */
const POWERSHELL_RECURSE = /^-(?:r(?:e(?:c(?:u(?:r(?:se?)?)?)?)?)?|dep(?:th?)?)$/i;

/** Whether the program prints the name of every file below a folder it is given or runs in. */
export function listsRecursively(name: string, args: readonly ShellWord[]): boolean {
  if (['find', 'tree', 'fd', 'fdfind'].includes(name)) return true;
  const texts = args.map((arg) => arg.text);
  if (POWERSHELL_LISTERS.has(name) && texts.some((text) => POWERSHELL_RECURSE.test(text))) return true;
  if (name === 'ls') return texts.some((text) => /^-[a-zA-Z]*R/.test(text) || text === '--recursive');
  // `du` prints every folder name below its operand, and every file name with `-a`.
  return name === 'du';
}

const FD_VALUE_FLAGS = [
  '-e',
  '--extension',
  '-t',
  '--type',
  '-d',
  '--max-depth',
  '--min-depth',
  '--exact-depth',
  '-E',
  '--exclude',
  '-x',
  '--exec',
  '-X',
  '--exec-batch',
  '-j',
  '--threads',
  '-S',
  '--size',
  '--changed-within',
  '--changed-before',
  '-o',
  '--owner',
  '--ignore-file',
  '-c',
  '--color',
  '--max-results',
  '--format',
  '--path-separator',
  '--base-directory',
  '--search-path',
];
/** Get-ChildItem's parameters that take a value, which is no folder: PowerShell matches any case and prefix. */
const POWERSHELL_VALUE_PARAMETERS = ['-filter', '-include', '-exclude', '-depth', '-attributes'];

/** Whether a Get-ChildItem word takes the next word as its value: `-Dep 3`, but not `-Depth:3`. */
function powerShellValueParameter(text: string): boolean {
  const lower = text.toLowerCase();
  return lower.length > 2 && POWERSHELL_VALUE_PARAMETERS.some((parameter) => parameter.startsWith(lower));
}

/** The listers' options that take the next word as their value, which is no folder operand. */
const LISTER_VALUE_FLAGS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  [
    'du',
    new Set([
      '-d',
      '--max-depth',
      '-B',
      '--block-size',
      '-t',
      '--threshold',
      '-X',
      '--exclude-from',
      '--exclude',
    ]),
  ],
  ['tree', new Set(['-L', '-P', '-I', '-o', '-H', '-T', '--filelimit', '--charset', '--sort', '--timefmt'])],
  ['ls', new Set(['-I', '--ignore', '-w', '--width', '-T', '--tabsize', '--hide', '--sort', '--format'])],
  ['fd', new Set(FD_VALUE_FLAGS)],
  ['fdfind', new Set(FD_VALUE_FLAGS)],
]);

/** Whether a lister other than `find` is given a folder operand, so it lists only its operands. */
export function listerNamesFolder(name: string, args: readonly ShellWord[]): boolean {
  const valueFlags = LISTER_VALUE_FLAGS.get(name) ?? new Set<string>();
  let operands = 0;
  for (let index = 0; index < args.length; index++) {
    const text = args[index]?.text ?? '';
    // A long option without `=` may take the next word as its value (`--time-style long-iso`):
    // that word is no folder, so a lister given only such words lists where it runs.
    const next = args[index + 1]?.text ?? '-';
    const takesValue = POWERSHELL_LISTERS.has(name)
      ? powerShellValueParameter(text)
      : valueFlags.has(text) || (text.startsWith('--') && !text.includes('=') && !next.startsWith('-'));
    if (takesValue) index++;
    else if (!text.startsWith('-')) operands++;
  }
  // fd's first operand is its pattern.
  return operands > (name === 'fd' || name === 'fdfind' ? 1 : 0);
}
