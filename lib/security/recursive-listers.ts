import type { ShellWord } from './shell-words';

// Programs that print the name of every file below a folder. The read guard
// (lib/security/boat-key-access.ts) refuses them on a folder whose file names
// are private, such as a customer's raw documents.

/** Whether the program prints the name of every file below a folder it is given or runs in. */
export function listsRecursively(name: string, args: readonly ShellWord[]): boolean {
  if (['find', 'tree', 'fd', 'fdfind'].includes(name)) return true;
  const texts = args.map((arg) => arg.text);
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
    if (valueFlags.has(text) || (text.startsWith('--') && !text.includes('=') && !next.startsWith('-')))
      index++;
    else if (!text.startsWith('-')) operands++;
  }
  // fd's first operand is its pattern.
  return operands > (name === 'fd' || name === 'fdfind' ? 1 : 0);
}

/** PowerShell's lister by its name and aliases, as the guard spells a program: in lower case. */
const POWERSHELL_LISTERS = new Set(['get-childitem', 'gci', 'dir', 'ls']);
/** Get-ChildItem's parameters that take no value, its own and the common ones. */
const POWERSHELL_SWITCHES = [
  '-recurse',
  '-force',
  '-name',
  '-directory',
  '-file',
  '-hidden',
  '-readonly',
  '-system',
  '-followsymlink',
  '-verbose',
  '-debug',
  '-ad',
  '-af',
  '-ah',
  '-as',
];
const POWERSHELL_FOLDERS = ['-path', '-literalpath', '-lp', '-pspath'];

/**
 * A PowerShell command's words bound as PowerShell binds them: a parameter matches in any case
 * and by prefix and takes `-Name:value` or, unless it is one of `switches`, the next word. The
 * folders are each word no parameter takes and each `-Path`/`-LiteralPath` value, a comma list
 * also as its members (`./a,..`); the parameters keep their attached value.
 */
export function powerShellBound(
  args: readonly ShellWord[],
  switches: readonly string[],
): { folders: string[]; parameters: { name: string; value: string | undefined }[] } {
  const folders: string[] = [];
  const parameters: { name: string; value: string | undefined }[] = [];
  const addFolder = (text: string) => folders.push(text, ...(text.includes(',') ? text.split(',') : []));
  for (let index = 0; index < args.length; index++) {
    const text = args[index]?.text ?? '';
    if (!/^-[a-z]/i.test(text)) {
      addFolder(text);
      continue;
    }
    const colon = text.indexOf(':');
    const name = (colon === -1 ? text : text.slice(0, colon)).toLowerCase();
    const attached = colon === -1 ? undefined : text.slice(colon + 1);
    const named = (names: readonly string[]) => names.some((each) => each.startsWith(name));
    // A value parameter without an attached value takes the next word.
    const value = () => attached ?? args[++index]?.text ?? '';
    if (named(POWERSHELL_FOLDERS)) addFolder(value());
    else parameters.push({ name, value: named(switches) ? attached : value() });
  }
  return { folders, parameters };
}

/**
 * How a PowerShell line's Get-ChildItem walks: whether it recurses (`-Recurse`, `-Depth`), and its
 * folders, empty when it lists where it runs. Undefined for another program.
 */
export function powerShellListing(
  name: string,
  args: readonly ShellWord[],
): { recursive: boolean; folders: string[] } | undefined {
  if (!POWERSHELL_LISTERS.has(name)) return undefined;
  const { folders, parameters } = powerShellBound(args, POWERSHELL_SWITCHES);
  const recursive = parameters.some(
    ({ name: parameter, value }) =>
      ('-recurse'.startsWith(parameter) && value?.toLowerCase() !== '$false') ||
      (parameter.length > 3 && '-depth'.startsWith(parameter)),
  );
  return { recursive, folders };
}
