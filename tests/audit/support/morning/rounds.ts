import {
  cancelledJoins,
  readableLog,
  verdictOf,
  type Verdict,
} from '../../../../lib/testing/load/join-verdict';
import { lockWaits, type LockWait, type Pattern } from '../../../../lib/testing/load/replay-plan';
import type { JoinStatements } from './channel-groups';
import type { ChannelResult, Crowd } from './crowd';
import type { MachineReport } from './machine';
import type { OfficePages, OfficeReads, Shown } from './office-pages';
import type { Journey } from './replay';
import { parted, sideValue, there, type Side } from './side-values';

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
  channels: ChannelResult[];
  withoutChannel: number;
  joins: Side<JoinStatements>;
  /** Of the statements that write a page's tables, how many Postgres cancelled. */
  cancelled: Side<number>;
  realtimeLog: Side<string[]>;
  verdict: Side<Verdict>;
};

const PENDING = { missing: 'not read: the round ended before' };

export async function recordRound(input: {
  round: number;
  pattern: Pattern;
  users: readonly string[];
  jobs: readonly string[];
  quietBefore: boolean;
  crowd: Crowd;
  officePages: Pick<OfficePages, 'count' | 'finish' | 'shown'>;
  stop: () => Promise<MachineReport>;
  sessions: () => Promise<Sessions>;
  joins: () => Promise<JoinStatements>;
  databaseLog: () => Promise<string>;
  realtimeLog: () => Promise<string[]>;
  /** Called again with the same result after each value. */
  keep: (result: PatternResult) => void;
}): Promise<void> {
  const { round, pattern, users, jobs, quietBefore, crowd, officePages, keep } = input;
  const { values: journeys, reasons: broken } = parted(crowd.journeys);
  const { channels, withoutChannel } = crowd;
  const office = { pages: officePages.count, jobsToday: jobs.length, quietBefore };
  const result: PatternResult = {
    ...{ round, pattern, people: users.length, journeys, broken },
    ...{ sessions: PENDING, machine: PENDING, lockWaits: PENDING, channels, withoutChannel },
    ...{ joins: PENDING, cancelled: PENDING, realtimeLog: PENDING, verdict: PENDING },
    office: { ...office, reads: PENDING, shown: PENDING },
  };
  keep(result);
  // Read before the office's last reads, and again by nobody: the machine's next watch resets them.
  result.joins = await sideValue(input.joins);
  // The office's reads belong to the load, so the machine is watched until they end.
  result.office.reads = await sideValue(officePages.finish, 60_000);
  result.machine = await sideValue(input.stop);
  keep(result);
  result.office.shown = await sideValue(() => officePages.shown(users, jobs));
  result.sessions = await sideValue(input.sessions);
  const databaseLog = await sideValue(input.databaseLog);
  result.lockWaits = await sideValue(async () => lockWaits(there(databaseLog)));
  result.cancelled = await sideValue(async () => cancelledJoins(there(databaseLog)));
  result.realtimeLog = await sideValue(async () => readableLog(await input.realtimeLog()));
  // A verdict without one of its readings would be a guess.
  result.verdict = await sideValue(async () => {
    const { database } = there(result.machine);
    return verdictOf({
      ...{ pages: channels, log: there(result.realtimeLog), joins: there(result.joins) },
      ...{ cancelled: there(result.cancelled), pool: database.livePool },
      longestJoinMs: database.livePoolJoinMs,
    });
  });
  keep(result);
}
