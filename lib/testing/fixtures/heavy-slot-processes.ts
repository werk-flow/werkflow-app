import { spawn, type ChildProcess } from 'node:child_process';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';
import { tryHeavySlot, type HeavySlot } from '../runner/heavy-slot';
import { HEAVY_SLOT_VARIABLE } from '../runner/unit-run-weight';

// What the tests of the heavy slot share: slots in a folder of their own, and processes that own them.

/** What a test started, for `endAll`. */
export const processes: ChildProcess[] = [];
export const slots: HeavySlot[] = [];

/** Releases the slots and ends the processes of a test: `afterEach(endAll)`. */
export function endAll(): void {
  for (const slot of slots.splice(0)) slot.release();
  for (const child of processes.splice(0)) child.kill('SIGKILL');
}

export function slotDirectory(): string {
  return temporaryDirectory('werkflow-heavy-slot-');
}

/** A process that runs until it is killed: a slot's owner in a test. */
export function owner(): { pid: number; child: ChildProcess } {
  const child = spawn('cat', [], { stdio: ['pipe', 'ignore', 'ignore'] });
  processes.push(child);
  if (child.pid === undefined) throw new Error('cat did not start.');
  return { pid: child.pid, child };
}

export async function held(directory: string, slot: number, ownerPid: number): Promise<HeavySlot> {
  const taken = await tryHeavySlot(directory, slot, ownerPid);
  if (!taken) throw new Error(`Heavy slot ${slot} was taken.`);
  slots.push(taken);
  return taken;
}

/** The exit code of `child`. */
export const exited = (child: ChildProcess): Promise<number | null> =>
  new Promise((resolveExit) => child.once('exit', resolveExit));

/** Runs `body` in a fresh process with `acquireHeavySlot` in scope and the slots under `directory`. */
export const slotScript = (directory: string, body: string): ChildProcess => {
  const slotModule = JSON.stringify(resolve(import.meta.dir, '../runner/heavy-slot.ts'));
  const child = spawn(
    process.execPath,
    ['-e', `const { acquireHeavySlot } = await import(${slotModule});\n${body}`],
    {
      // No load watch, whatever machine the test runs on: the count from total memory is the limit.
      env: {
        ...process.env,
        CI: '',
        [HEAVY_SLOT_VARIABLE]: '',
        WERKFLOW_SESSION_PROCESS_GROUP: '',
        WERKFLOW_HEAVY_SLOT_DIR: directory,
        WERKFLOW_LOAD_WATCH: join(directory, 'no-watch.py'),
      },
      stdio: ['pipe', 'pipe', 'inherit'],
    },
  );
  processes.push(child);
  return child;
};

/** Resolves with the output so far once `child` has printed `text`. */
export const printed = (child: ChildProcess, text: string): Promise<string> => {
  let output = '';
  return new Promise((resolvePrinted) =>
    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes(text)) resolvePrinted(output);
    }),
  );
};
