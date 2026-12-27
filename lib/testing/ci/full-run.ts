// When main needs a full run (owner decision D3, werk-flow/werkflow-planning#503).
// scripts/ci/full-run.ts asks the rule for main-full-run.yml.
import { formatBerlinLocalDateTime } from '@werkflow/domain/berlin';

/**
 * A full run on a commit of main, as GitHub's check runs report it: running, or ended with a
 * verdict. A run that died or was cancelled tested nothing, so nothing reports it.
 */
export type FullRun = {
  commit: string;
  startedAt: Date;
  ended: boolean;
};

/** How many of main's commits, from its head back, the full-run rule reads. */
export const MAIN_HISTORY_DEPTH = 100;

/** Daytime slots start from FIRST to LAST Berlin time, at most one per INTERVAL. */
export const FULL_RUN_SLOTS = { first: '06:00', last: '20:00', intervalMs: 6 * 60 * 60 * 1000 };

/** What landed on main since a full run's commit. */
export type Landed = {
  /** The changed files; empty when the tree is the full run's. */
  files: readonly string[];
  /** Whether a file is documentation no build reads: `isDocsFile` and no Tailwind source (fast-tier.ts). */
  isDocs: (file: string) => boolean;
};

/** Whether a full run starts now, and why. */
export type FullRunDecision = { run: boolean; reason: string };

/** The Berlin wall-clock time of an instant as `HH:MM`. */
const berlinClock = (at: Date): string => formatBerlinLocalDateTime(at).slice(11);

/**
 * Whether main's head needs a full run now. Requests coalesce: a head that has a full run, or a
 * full run still running on one of its commits, starts none. Nothing untested landed when the changes since the newest
 * full run are documentation only. All other changes, including tooling inputs and unreadable
 * diffs, share the next daytime slot, at most every 6 hours. The nightly covers changes after
 * the daytime window.
 */
export function fullRunDue(input: {
  now: Date;
  /** main's commits from its head, newest first. */
  history: readonly string[];
  runs: readonly FullRun[];
  landedSince: (commit: string) => Landed | undefined;
}): FullRunDecision {
  const behind = input.history.findIndex((commit) => input.runs.some((run) => run.commit === commit));
  const commit = input.history[behind];
  if (commit === undefined)
    return { run: true, reason: `No full run on the last ${input.history.length} commits of main.` };
  if (behind === 0) return { run: false, reason: `${commit} already has a full run.` };
  const runs = input.runs.filter((run) => run.commit === commit);
  const active = input.runs.find((run) => !run.ended && input.history.includes(run.commit));
  if (active)
    return {
      run: false,
      reason: `The full run on ${active.commit} is still running; a later request takes the newer commits.`,
    };
  const landed = input.landedSince(commit);
  if (landed && !landed.files.length)
    return { run: false, reason: `main's tree is still the one the full run on ${commit} tested.` };
  if (landed?.files.every(landed.isDocs))
    return { run: false, reason: `Only documentation landed since the full run on ${commit}.` };
  const clock = berlinClock(input.now);
  const started = Math.max(...runs.map((run) => run.startedAt.getTime()));
  const daytime = clock >= FULL_RUN_SLOTS.first && clock < FULL_RUN_SLOTS.last;
  const due = input.now.getTime() - started >= FULL_RUN_SLOTS.intervalMs;
  if (daytime && due)
    return { run: true, reason: `main moved ${behind} commits since the full run on ${commit}.` };
  const nextClock = berlinClock(new Date(started + FULL_RUN_SLOTS.intervalMs));
  return {
    run: false,
    reason:
      daytime && nextClock >= FULL_RUN_SLOTS.first && nextClock < FULL_RUN_SLOTS.last
        ? `The full run on ${commit} started ${Math.floor((input.now.getTime() - started) / 60_000)} min ago; the next slot is at ${nextClock} Berlin time.`
        : daytime
          ? `The next interval after the full run on ${commit} falls outside the daytime window; changes wait for the nightly.`
          : `It is ${clock} in Berlin; daytime full runs start from ${FULL_RUN_SLOTS.first} to ${FULL_RUN_SLOTS.last}.`,
  };
}
