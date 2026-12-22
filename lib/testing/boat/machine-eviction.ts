import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';

import { z } from '../../zod';

import { type BoatClient, BoatError, READY_STATES, type Sandbox } from './boat-api';

// The three workstations share one Boat member limit. At that limit a run first deletes
// its own workstation's kept machines (machine-reuse.ts), whose idle records only that workstation
// can read. Without one, it takes another workstation's machine that has waited for its checkout's
// next run longer than EVICT_AFTER_MINUTES (docs/technical/boat-verification.md#machine-reuse).
// The machine itself decides who gets it: a wiped machine holds IDLE_MARK, and the owner's next run
// and an evicting run each rename it. A rename succeeds once, so a machine is never evicted while a
// run uses it, and a machine whose wait was taken over is never reused.

const PRISTINE = '/var/lib/werkflow-pristine';
/** Present only while a wiped machine waits; its modification time is the moment the wait began. */
const IDLE_MARK = `${PRISTINE}/idle`;
/** How long another workstation's kept machine must have waited before a run at the limit takes it. */
const EVICT_AFTER_MINUTES = 3;

/** The label that ties a machine to its workstation, without naming it. */
export function workstationLabel(host = hostname()): string {
  return createHash('sha256').update(host).digest('hex').slice(0, 16);
}

/**
 * Appended to the wipe's command: once the wipe passed, marks the machine as waiting. A wipe that
 * failed exits with its own status first, and a mark that fails fails the wipe.
 */
export const MARK_IDLE = `
wiped=$?
[ "$wiped" -eq 0 ] || exit "$wiped"
sudo touch ${IDLE_MARK} || {
  reason='cannot mark the machine idle'
  if declare -F fail > /dev/null; then fail "$reason"; fi
  printf '[boat] wipe failed: %s\\n' "$reason" >&2
  exit 1
}`;

/**
 * Exits 0 when this run may use the kept machine: it took the mark, or the machine was wiped before
 * marks existed and so no other workstation can have taken it.
 */
const CLAIM = `sudo mv ${IDLE_MARK} ${PRISTINE}/taken 2> /dev/null || ! test -e ${PRISTINE}/evicted`;

/** Exits 0 only when this run took the mark of a machine that has waited over EVICT_AFTER_MINUTES. */
const EVICT = `[ -n "$(find ${IDLE_MARK} -mmin +${EVICT_AFTER_MINUTES} 2> /dev/null)" ] && sudo mv ${IDLE_MARK} ${PRISTINE}/evicted`;

/** One file per kept machine, named by its checkout; only the workstation's own processes read it. */
export const IDLE_RECORDS = join(homedir(), '.cache', 'werkflow-boat', 'idle-machines');

const recordSchema = z.object({ id: z.string().regex(/^bx_[a-z0-9]{8}$/) });

/**
 * The machine id in the idle record at `path`, or undefined when another taker was first. A rename
 * hands each record to exactly one taker, a run or the reaper, so two never share a machine.
 */
export function takeIdleRecord(path: string): string | undefined {
  const taken = `${path}.taken-${randomUUID()}`;
  try {
    renameSync(path, taken);
  } catch {
    // -- An unclaimed idle record grants no reuse; the caller provisions a machine instead.
    return undefined;
  }
  try {
    return recordSchema.parse(JSON.parse(readFileSync(taken, 'utf8'))).id;
  } catch {
    // -- An invalid idle record grants no reuse; the caller provisions a machine instead.
    return undefined;
  } finally {
    rmSync(taken, { force: true });
  }
}

/**
 * Takes every idle record in `folder` that `chosen` picks by name and age, oldest first, and answers
 * their ids. A record a run already took is renamed away, so it is never among them.
 */
export function* takeIdleRecords(
  folder: string,
  chosen: (name: string, ageMs: number) => boolean,
): Generator<string> {
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    // -- No readable idle directory means no reusable machines, never a successful verification.
    return;
  }
  const ordered = names
    .flatMap((name) => {
      try {
        return name.endsWith('.json')
          ? [{ name, ageMs: Date.now() - statSync(join(folder, name)).mtimeMs }]
          : [];
      } catch {
        // -- A vanished idle record offers no machine for reuse.
        return [];
      }
    })
    .sort((a, b) => b.ageMs - a.ageMs);
  for (const { name, ageMs } of ordered) {
    if (!chosen(name, ageMs)) continue;
    const id = takeIdleRecord(join(folder, name));
    if (id) yield id;
  }
}

/** When Boat stops a machine, or never for a deadline it did not send or that does not parse. */
const stopsAt = (archiveAfter: string | null | undefined) => Date.parse(archiveAfter ?? '') || Infinity;

/**
 * Whether the run may use its workstation's kept machine `id`; false once another workstation took
 * it, including when that workstation already deleted it. Any other Boat refusal throws.
 */
export async function claimKeptMachine(
  client: BoatClient,
  id: string,
  signal: AbortSignal,
): Promise<boolean> {
  try {
    const { exitCode } = await client.runCommand(id, CLAIM, signal);
    return exitCode === 0;
  } catch (error) {
    if (error instanceof BoatError && error.status === 404) return false;
    throw error;
  }
}

/**
 * The id of one other workstation's machine that waited over EVICT_AFTER_MINUTES and is now this
 * run's to stop, trying those Boat stops soonest first. Machines kept before marks lack the label.
 */
async function takeIdleMachineElsewhere(
  client: BoatClient,
  signal: AbortSignal,
  listed: Sandbox[],
): Promise<string | undefined> {
  const mine = workstationLabel();
  const candidates = listed
    .filter(
      ({ state, labels, access }) =>
        access === 'owner' &&
        labels?.purpose === 'werkflow-verify' &&
        READY_STATES.has(state) &&
        labels.workstation &&
        labels.workstation !== mine,
    )
    .sort((a, b) => stopsAt(a.archiveAfter) - stopsAt(b.archiveAfter));
  for (const { id } of candidates) {
    // An aborted run probes no further machine: a later probe could take a mark no one then deletes.
    if (signal.aborted) break;
    const taken = await client.runCommand(id, EVICT, signal).then(
      ({ exitCode }) => exitCode === 0,
      (error: unknown) => {
        if (error instanceof BoatError && error.status === 404) return false;
        throw error;
      },
    );
    if (taken) return id;
  }
  return undefined;
}

/** Claim only one idle machine. A key can delete only its own machines, but may stop a wiped run elsewhere. */
export async function evictIdleMachine(
  client: BoatClient,
  listed: Sandbox[],
  records: string,
  signal: AbortSignal,
  log: (line: string) => void,
): Promise<string | undefined> {
  signal.throwIfAborted();
  for (const id of takeIdleRecords(records, () => true)) {
    if (!listed.some((machine) => machine.id === id)) continue;
    log(`Deleting idle Boat machine ${id} at the machine limit.`);
    await client.delete(id, signal);
    return id;
  }
  const id = await takeIdleMachineElsewhere(client, signal, listed);
  if (!id) return undefined;
  log(`Stopping idle Boat machine ${id} on another workstation at the machine limit.`);
  await client.stopMachine(id, signal);
  return id;
}
