import { isTextOnly } from '../selection/fast-tier';

/** A pull request as scripts/ci/queue-pr.ts reads it from GitHub. */
export type QueueCandidate = {
  state: string;
  isDraft: boolean;
  baseRefName: string;
  /** Another open PR builds on it, or it builds on one. GitHub cannot jump such a PR. */
  stacked: boolean;
  changedFiles: number;
  /** Its place in the merge queue, counted from 1; undefined outside the queue. */
  queuePosition: number | undefined;
  /** How many entries stand before it, or would if it entered now. */
  entriesAhead: number;
  /** Every changed file; a rename names its old path too. */
  files: readonly { filename: string; previous_filename?: string | undefined }[];
};

type QueueDecision =
  | { kind: 'refuse'; message: string }
  | { kind: 'unchanged'; message: string }
  | { kind: 'ordinary' }
  | { kind: 'front'; reason?: string };

/** The merge queue's "Maximum entries to build" (docs/decisions/0012-pull-requests-ci-and-releases.md). */
const PARALLEL_BUILDS = 6;

/**
 * A jump restarts every running entry. Only text alone can go first without a public reason, and only
 * past a long queue: with fewer entries ahead its build starts at once and it lands together with the
 * last of them. Replayed on the queue of 27 and 28 December 2026, a jump past 2 to 5 entries threw away
 * 14 minutes of the front build on average. Without it the text landed 1 minute later at the median and
 * 6 on average.
 */
export function queueDecision(
  pull: QueueCandidate,
  tailwindScans: ((file: string) => boolean) | undefined,
  reason?: string,
): QueueDecision {
  if (pull.state !== 'OPEN' || pull.isDraft)
    return { kind: 'refuse', message: 'it is not open and ready for review' };
  if (pull.files.length !== pull.changedFiles)
    return { kind: 'refuse', message: `GitHub lists ${pull.files.length} of its ${pull.changedFiles} files` };
  const paths = pull.files.flatMap(({ filename, previous_filename }) =>
    previous_filename === undefined ? [filename] : [filename, previous_filename],
  );
  if (paths.includes('AGENTS.md'))
    return { kind: 'refuse', message: 'the owner merges a change to AGENTS.md' };
  if (pull.baseRefName !== 'main')
    return { kind: 'refuse', message: `its base is ${pull.baseRefName}: queue the PR below it first` };
  if (pull.queuePosition === 1) return { kind: 'unchanged', message: 'already first' };
  if (reason?.trim() && pull.stacked)
    return {
      kind: 'refuse',
      message: 'GitHub cannot move a stacked PR to the front: dissolve its stack first',
    };
  if (reason?.trim()) return { kind: 'front', reason: reason.trim() };
  if (!pull.stacked && pull.entriesAhead >= PARALLEL_BUILDS && isTextOnly(paths, tailwindScans))
    return { kind: 'front' };
  if (pull.queuePosition !== undefined)
    return { kind: 'unchanged', message: `already queued at position ${pull.queuePosition}` };
  return { kind: 'ordinary' };
}

/**
 * A jump restarts the running queue builds, so it waits until the first one is young. Measured on
 * 27 December 2026: a jump at a random minute costs the next PR 16 minutes of tests at the median. Below
 * this age it costs about one, for a typical wait of 7 minutes.
 */
const YOUNG_BUILD_MINUTES = 10;
const LONGEST_WAIT_MINUTES = 20;

/**
 * Reads again after each minute, so the caller acts on the PR as it is when the wait ends. A push during
 * the wait stops it: nobody has checked the merge gate for that head.
 */
export async function waitForCheapJump<
  Reading extends { decision: QueueDecision; headRefOid: string; frontBuildStartedAt: string | undefined },
>(read: () => Promise<Reading>, waitOneMinute: (waited: number) => Promise<void>): Promise<Reading> {
  let reading = await read();
  const { headRefOid } = reading;
  for (let waited = 0; waited < LONGEST_WAIT_MINUTES; waited++) {
    const { decision, frontBuildStartedAt } = reading;
    if (decision.kind !== 'front' || frontBuildStartedAt === undefined) break;
    if (Date.now() - Date.parse(frontBuildStartedAt) < YOUNG_BUILD_MINUTES * 60_000) break;
    await waitOneMinute(waited);
    reading = await read();
    if (reading.headRefOid !== headRefOid)
      throw new Error('The PR got a new commit during the wait. Check the merge gate, then run this again.');
  }
  return reading;
}
