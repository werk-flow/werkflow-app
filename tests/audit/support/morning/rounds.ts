import type { LockWait, Pattern } from '../../../../lib/testing/load/replay-plan';
import type { MachineReport } from './machine';
import type { OfficePages, OfficeReads, Shown } from './office-pages';
import type { Journey } from './replay';
import { parted, sideValue, type Side } from './side-values';

// One measured round. The journeys are kept first; each value beside them is added when it is there,
// or its reason, so that nothing beside the load can lose a round or end the run.

export type Sessions = { clockedIn: number; openSessions: number };

export type PatternResult = {
  round: number;
  pattern: Pattern;
  people: number;
  journeys: Journey[];
  /** Why a person's journey gave no numbers. */
  broken: string[];
  /** People the database holds clocked in exactly once afterwards, and every open session of the company. */
  sessions: Side<Sessions>;
  office: {
    pages: number;
    jobsToday: number;
    /** False when the pages still read from before as the round began. */
    quietBefore: boolean;
    reads: Side<OfficeReads>;
    shown: Side<Shown[]>;
  };
  machine: Side<MachineReport>;
  lockWaits: Side<LockWait[]>;
};

const PENDING = { missing: 'not read: the round ended before' };

export async function recordRound(input: {
  round: number;
  pattern: Pattern;
  users: readonly string[];
  jobs: readonly string[];
  quietBefore: boolean;
  journeys: readonly Side<Journey>[];
  officePages: Pick<OfficePages, 'count' | 'finish' | 'shown'>;
  stop: () => Promise<MachineReport>;
  sessions: () => Promise<Sessions>;
  lockWaits: () => Promise<LockWait[]>;
  /** Called again with the same result after each value. */
  keep: (result: PatternResult) => void;
}): Promise<void> {
  const { round, pattern, users, jobs, quietBefore, officePages, keep } = input;
  const { values: journeys, reasons: broken } = parted(input.journeys);
  const office = { pages: officePages.count, jobsToday: jobs.length, quietBefore };
  const result: PatternResult = {
    ...{ round, pattern, people: users.length, journeys, broken },
    ...{ sessions: PENDING, machine: PENDING, lockWaits: PENDING },
    office: { ...office, reads: PENDING, shown: PENDING },
  };
  keep(result);
  // The office's reads belong to the load, so the machine is watched until they end.
  result.office.reads = await sideValue(officePages.finish, 60_000);
  result.machine = await sideValue(input.stop);
  keep(result);
  result.office.shown = await sideValue(() => officePages.shown(users, jobs));
  result.sessions = await sideValue(input.sessions);
  result.lockWaits = await sideValue(input.lockWaits);
  keep(result);
}
