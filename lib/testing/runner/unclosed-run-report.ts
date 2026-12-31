import { spawnSync } from 'node:child_process';
import { readdirSync, readlinkSync } from 'node:fs';

// A Playwright process once passed every test and never closed, and its Boat machine left nothing to
// diagnose. The runner prints this report into its own log while such a run still hangs. It only tells:
// it stops nothing and changes no result.

/** The started command: its pid, which is also its process group, and what its output streams are. */
export type StartedCommand = { readonly pid: number; readonly outputs: readonly string[] };
type RunCounts = Record<'total' | 'passed' | 'failed' | 'skipped', number>;
type ProcessLine = { pid: number; parent: number; group: number; text: string };

/**
 * For the runner's progress tick, once a minute. Due once, at the second tick that sees every test with a
 * result, so at least a minute after the last one.
 */
export function createUnclosedRunWatch(): (counts: RunCounts) => boolean {
  let ticks = 0;
  return ({ total, passed, failed, skipped }) =>
    total > 0 && passed + failed + skipped >= total && (ticks += 1) === 2;
}

/** What the process's open files are, `socket:[4711]` for example; empty without a readable `/proc`. */
function openFiles(pid: number, descriptors?: readonly string[]): string[] {
  try {
    const folder = `/proc/${pid}/fd`;
    return (descriptors ?? readdirSync(folder)).map((descriptor) => readlinkSync(`${folder}/${descriptor}`));
  } catch {
    // -- macOS has no /proc, and a process may end or belong to someone else; the report then says less.
    return [];
  }
}

/** Read right after the start: Bun gives a child sockets, whose far end only the child's own files name. */
export function startedCommand(pid: number): StartedCommand {
  return { pid, outputs: openFiles(pid, ['1', '2']) };
}

/**
 * The program with its script or `--type`, and nothing else of the command line: the log can become a
 * public CI artifact, and an argument can hold a secret or inline code.
 */
export function programName(commandLine: string): string {
  const [program = '', ...rest] = commandLine
    .trim()
    .split(/\s+/)
    .map((part) => part.split('/').at(-1) ?? '');
  const code = rest.findIndex((part) => /^(?:-\w*[cep]|--eval|--print)$/.test(part));
  const shown = (code < 0 ? rest : rest.slice(0, code)).find((part) =>
    /^(?:[\w.@-]+\.(?:[cm]?[jt]s|sh)|playwright|--type=[a-z-]+)$/.test(part),
  );
  return [/^[\w.+:@[\]-]+$/.test(program) ? program : '(unnamed)', shown].filter(Boolean).join(' ');
}

function readProcesses(): ProcessLine[] {
  // The bound is for ps alone: a stuck ps would block the runner that it reports on.
  const ps = spawnSync('ps', ['-A', '-ww', '-o', 'pid=,ppid=,pgid=,stat=,etime=,args='], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  return (ps.stdout ?? '').split('\n').flatMap((line) => {
    const [, pid, parent, group, state, age, command = ''] =
      /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(line) ?? [];
    if (!pid || Number(pid) === ps.pid) return [];
    const text = `pid ${pid}, parent ${parent}, ${state}, ${age}, ${programName(command)}`;
    return [{ pid: Number(pid), parent: Number(parent), group: Number(group), text }];
  });
}

/**
 * The processes under this runner as a tree. After them every other process of the command's group or
 * with its output open, because a process whose launcher ended is no longer under the runner.
 */
export function unclosedRunReport(command: StartedCommand, processes = readProcesses()): string {
  const holds = (pid: number): boolean =>
    pid !== process.pid && openFiles(pid).some((file) => command.outputs.includes(file));
  const lines: string[] = [];
  const seen = new Set<number>();
  const add = (row: ProcessLine, depth: number): void => {
    if (seen.has(row.pid)) return;
    seen.add(row.pid);
    lines.push(`${'  '.repeat(depth + 1)}${row.text}${holds(row.pid) ? ', HOLDS THE OUTPUT OPEN' : ''}`);
    for (const child of processes) if (child.parent === row.pid) add(child, depth + 1);
  };
  for (const row of processes) if (row.pid === process.pid) add(row, 0);
  for (const row of processes) if (row.group === command.pid || holds(row.pid)) add(row, 0);
  if (!lines.length) lines.push('  ps listed no process.');
  if (!command.outputs.length) lines.push('  Without /proc, what holds the output open is unknown.');
  return `[werkflow-test] Every test has its result, but Playwright (pid ${command.pid}) has not closed a minute later. What still runs:\n${lines.join('\n')}`;
}
