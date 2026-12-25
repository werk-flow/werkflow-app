import { createHash } from 'node:crypto';
import { hostname } from 'node:os';

import type { BoatClient } from './boat-api';
import { type Machine, createMachine, deleteMachine, machineUsage } from './boat-machine';
import { boatRunStart, recordBoatRun } from './boat-runs';
import type { BoatUnavailable } from './boat-unavailable';
import type { StartQueue } from './start-queue';

/** A machine's whole life: Boat stops it, and without snapshots erases it, this long after its creation. */
const MACHINE_TTL_SECONDS = 3 * 3_600;
/**
 * How much longer a group runs on a Boat machine, one group after another, than its recorded time on
 * a CI runner (group-durations.json). A 55-group run on 2026-12-18 took at least 1.62 times as long
 * and was cut off by the machine's end. The lead's own estimate from that run, not an owner's value.
 */
const BOAT_PACE = 1.7;
/**
 * What each SQL group counts, since group-durations.json records none and its default is a browser
 * group's. In a CI run of 2026-12-22 the 80 groups took 90 s together, 1.1 s each on average.
 */
const SQL_GROUP_SECONDS = 5;
/** Before the first group: unpack, install, stack and build; after the last: the results. */
const RUN_OVERHEAD_SECONDS = 20 * 60;

/**
 * The life the `RUN` groups of a `test:plan` output need from one machine, with `seconds` each group's
 * recorded time, or why even a new machine cannot hold them.
 */
export function runLife(
  plan: string,
  seconds: (id: string) => number,
): { life: number } | { refused: string } {
  const groups = [...plan.matchAll(/^RUN +(\S+) \|/gm)].map(([, id]) => id ?? '');
  const counted = groups.map((id) => (id.startsWith('sql:') ? SQL_GROUP_SECONDS : seconds(id)));
  const life = Math.ceil(RUN_OVERHEAD_SECONDS + BOAT_PACE * counted.reduce((sum, each) => sum + each, 0));
  if (life <= MACHINE_TTL_SECONDS) return { life };
  const hours = (life / 3_600).toFixed(1);
  return {
    refused: `the plan is too long for Boat: its ${groups.length} groups need about ${hours} h on one Boat machine, which lives ${MACHINE_TTL_SECONDS / 3_600} h. Split them with --group into runs of fewer groups.`,
  };
}

/** The workspace lock excludes another run here. Only this checkout's leftovers may be deleted. */
export async function acquireMachine(
  client: BoatClient,
  input: StartQueue & { repository: string; from: string; name: string },
): Promise<Machine> {
  const checkout = createHash('sha256')
    .update(`${hostname()}\0${input.repository}`)
    .digest('hex')
    .slice(0, 16);
  input.signal.throwIfAborted();
  input.log(client.withinBudget().line);
  for (const { id, labels } of await client.list({ purpose: 'werkflow-verify', checkout }, input.signal)) {
    input.signal.throwIfAborted();
    if (labels?.checkout !== checkout || labels.purpose !== 'werkflow-verify') continue;
    await client.delete(id, input.signal).catch((error: unknown) => {
      input.signal.throwIfAborted();
      // -- Cleanup failure is logged and the unused machine's auto-stop bounds its lifetime.
      input.log(
        `Deleting the leftover Boat machine ${id} failed (${String(error)}); its auto-stop erases it.`,
      );
    });
  }
  input.signal.throwIfAborted();
  const machine = await createMachine(client, {
    ...input,
    ttlSeconds: MACHINE_TTL_SECONDS,
    purpose: 'run',
    labels: { checkout },
  });
  return { ...machine, repository: input.repository };
}

/** A Ctrl-C during deletion must still prevent a local fallback. */
export async function withMachine<T>(
  machine: Machine,
  signal: AbortSignal,
  work: () => Promise<T>,
  /** The commit the run tests, as its packing read it (`testedCommit`); null when unknown. */
  head: string | null = null,
): Promise<T> {
  let returned: { result: T } | undefined;
  let cost = '';
  try {
    const started = machine.repository ? boatRunStart(machine.repository, head) : undefined;
    try {
      returned = { result: await work() };
    } finally {
      const usage = signal.aborted ? undefined : await machineUsage(machine, signal);
      if (machine.repository && started)
        recordBoatRun(machine.repository, { machine: machine.id, started, usage });
      if (usage) cost = `; ${Math.round(usage.seconds / 2)} s of large, $${usage.dollars.toFixed(4)}`;
    }
  } finally {
    const deleted = await deleteMachine(machine, signal);
    const reason = signal.aborted ? ': interrupted' : returned ? '' : ': the run ended without a result';
    machine.log(
      `Boat machine ${machine.id} ${deleted ? 'deleted' : 'deletion unconfirmed'}${reason}${cost}.`,
    );
  }
  signal.throwIfAborted();
  return returned.result;
}

/**
 * Some Boat machines read their disk many times slower than others, so a setup that ran out of time
 * gets one more machine before the run gives Boat up (werk-flow/werkflow-planning#1264).
 */
export async function withSecondMachine<T>(
  log: (line: string) => void,
  attempt: () => Promise<T | 'setup timed out'>,
): Promise<T | BoatUnavailable> {
  const first = await attempt();
  if (first !== 'setup timed out') return first;
  log('Setup ran out of time on this machine; the run starts once more on a new one.');
  const second = await attempt();
  if (second !== 'setup timed out') return second;
  return { unavailable: 'the setup ran out of time on two Boat machines.' };
}
