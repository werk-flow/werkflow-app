import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type Machine, runScript, shellQuote } from './boat-machine';
import { isSlow, type StartCheck } from './machine-speed';
import { withMachine } from './run-machine';

// A run's machine reads its speed before the checkout. A slow one gives way to one other, once a run
// (werk-flow/werkflow-planning#1507). Nothing here fails a run: without a reading or without another
// machine, the run goes on with the machine it has.

/** How long a run waits for the reading, and then for another machine, while the first one is billed. */
const READING_MS = 30_000;
const SWAP_MS = 60_000;

/** The machine's milliseconds for the fixed hash of machine-probe.ts, before it has a checkout. */
export async function readProbe(machine: Machine, signal: AbortSignal): Promise<number> {
  const source = readFileSync(join(import.meta.dir, 'machine-probe.ts'), 'utf8');
  const script = `~/.bun/bin/bun -e ${shellQuote(`${source}\nconsole.log(probe());`)}`;
  let output = '';
  const { exitCode } = await runScript(
    { ...machine, pollMs: 500, outageMs: READING_MS },
    script,
    { stdout: (text) => (output += text), stderr: () => undefined },
    AbortSignal.any([signal, AbortSignal.timeout(READING_MS)]),
  );
  if (exitCode !== 0 || !/^\d+\s*$/.test(output)) throw new Error(`the check ended with exit ${exitCode}`);
  return Number(output);
}

/** `pending`, or the interruption as soon as it comes. */
function orInterrupted<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    void pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/**
 * The machine the run goes on with: `first`, or the one `take` starts when `first` reads slow and the
 * run has swapped none yet. `checks` gets each reading and what followed. The caller owns the answered
 * machine alone: the other one is released by then, and after an interruption both are. They are
 * released side by side, because the parent kills an interrupted verifier after 30 s.
 */
export async function checkedMachine(
  first: Machine,
  signal: AbortSignal,
  checks: StartCheck[],
  take: (signal: AbortSignal) => Promise<Machine>,
  head: string | null = null,
  read = readProbe,
): Promise<Machine> {
  const release = (machine: Machine) => withMachine(machine, signal, async () => undefined, head);
  const reading = async (machine: Machine) => {
    const probeMs = await read(machine, signal).catch((error: unknown) => {
      signal.throwIfAborted();
      // -- The check never fails a run; a machine without a reading stays.
      machine.log(`The speed check of ${machine.id} gave no reading (${String(error)}); the run keeps it.`);
      return null;
    });
    signal.throwIfAborted();
    if (probeMs !== null) machine.log(`Speed check of ${machine.id} before the checkout: ${probeMs} ms.`);
    return probeMs;
  };
  let taking: Promise<Machine> | undefined;
  let releasing: Promise<unknown> | undefined;
  try {
    const probeMs = await reading(first);
    if (!isSlow(probeMs) || checks.some(({ outcome }) => outcome === 'swapped')) {
      checks.push({ probeMs, outcome: 'kept' });
      return first;
    }
    first.log(`${first.id} is slow, so the run takes one other machine.`);
    taking = take(AbortSignal.any([signal, AbortSignal.timeout(SWAP_MS)]));
    const second = await orInterrupted(taking, signal).catch((error: unknown) => {
      signal.throwIfAborted();
      // -- The first machine still works, only slower; createMachine deleted what the failed start left.
      first.log(`No other machine (${String(error)}); the run goes on with ${first.id}.`);
      return undefined;
    });
    if (!second) {
      checks.push({ probeMs, outcome: 'swap failed' });
      return first;
    }
    releasing = release(first);
    await orInterrupted(releasing, signal).catch((error: unknown) => {
      signal.throwIfAborted();
      // -- withMachine deletes the machine whatever else fails; the run has its second one.
      first.log(`Releasing ${first.id} reported ${String(error)}.`);
    });
    checks.push({ probeMs, outcome: 'swapped' }, { probeMs: await reading(second), outcome: 'kept' });
    return second;
  } catch (error) {
    await Promise.allSettled([releasing ?? release(first), taking?.then(release)]);
    throw error;
  }
}
