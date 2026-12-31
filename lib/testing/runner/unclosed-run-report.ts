import { spawnSync } from 'node:child_process';
import { readdirSync, readlinkSync } from 'node:fs';
import { basename } from 'node:path';

// A Playwright process once passed every test and never closed, and its Boat machine left nothing to
// diagnose. The runner prints this report into its own log while such a run still hangs. It only tells:
// it stops nothing and changes no result.

/** The started command: its pid, which is also its process group, and what its output streams are. */
export type StartedCommand = { readonly pid: number; readonly outputs: readonly string[] };
type RunCounts = Record<'total' | 'passed' | 'failed' | 'skipped', number>;
type ProcessLine = { pid: number; parent: number; group: number; text: string };

// Every word a line may show: what a browser run starts, on macOS too, where `Google Chrome for Testing` ends
// at its first space.
const LABELS = `bun node sh bash docker ps playwright next next-server ffmpeg-linux ffmpeg-mac
  run-playwright.ts workerProcessEntry.js replay-phone.ts caller-identity-live.ts registry-render.tsx
  chrome chrome-headless-shell headless_shell chrome_crashpad_handler Chromium Google
  --type=renderer --type=gpu-process --type=utility --type=zygote`.split(/\s+/);

/**
 * For the runner's progress tick, once a minute. Due once, at the second tick that sees every test with a
 * result, so at least a minute after the last one.
 */
export function createUnclosedRunWatch(): (counts: RunCounts) => boolean {
  let ticks = 0;
  return ({ total, passed, failed, skipped }) =>
    total > 0 && passed + failed + skipped >= total && (ticks += 1) === 2;
}

function readable<T>(read: () => T[]): T[] {
  try {
    return read();
  } catch {
    // -- macOS has no /proc, and a process or one of its files may be gone or belong to someone else; the
    // report then says less, and what the other files showed still counts.
    return [];
  }
}

/** What the process's open files are, `socket:[4711]` for example; empty without a readable `/proc`. */
function openFiles(pid: number, descriptors?: string[]): string[] {
  const folder = `/proc/${pid}/fd/`;
  const all = descriptors ?? readable(() => readdirSync(folder));
  return all.flatMap((descriptor) => readable(() => [readlinkSync(folder + descriptor)]));
}

/** Read right after the start: Bun gives a child sockets, whose far end only the child's own files name. */
export function startedCommand(pid: number): StartedCommand {
  return { pid, outputs: openFiles(pid, ['1', '2']) };
}

/**
 * The executable and its first argument, each only as one of our own labels. The log can become a public CI
 * artifact, and any word of a command line, the first one too, can hold a secret or a customer's name.
 */
export function programName(commandLine: string): string {
  const [executable = '', first = ''] = commandLine.split(/\s+/).map((word) => basename(word));
  const program = LABELS.includes(executable) ? executable : '(other program)';
  return LABELS.includes(first) ? `${program} ${first}` : program;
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
export function unclosedRunReport(
  command: StartedCommand,
  processes = readProcesses(),
  look = openFiles,
): string {
  const { outputs } = command;
  // One look at each process: a second one could contradict the first.
  const holders = processes.filter(
    ({ pid }) => outputs.length && pid !== process.pid && look(pid).some((file) => outputs.includes(file)),
  );
  const lines: string[] = [];
  const seen = new Set<number>();
  const add = (row: ProcessLine, depth: number): void => {
    if (seen.has(row.pid)) return;
    seen.add(row.pid);
    lines.push(
      `${'  '.repeat(depth + 1)}${row.text}${holders.includes(row) ? ', HOLDS THE OUTPUT OPEN' : ''}`,
    );
    for (const child of processes) if (child.parent === row.pid) add(child, depth + 1);
  };
  for (const row of processes) if (row.pid === process.pid) add(row, 0);
  for (const row of processes) if (row.group === command.pid || holders.includes(row)) add(row, 0);
  if (!lines.length) lines.push('  ps listed no process.');
  if (!outputs.length) lines.push('  Without /proc, what holds the output open is unknown.');
  return `[werkflow-test] Every test has its result, but Playwright (pid ${command.pid}) has not closed a minute later. What still runs:\n${lines.join('\n')}`;
}
