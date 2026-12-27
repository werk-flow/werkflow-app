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
  /** Every changed file; a rename names its old path too. */
  files: readonly { filename: string; previous_filename?: string | undefined }[];
};

type QueueDecision =
  | { kind: 'refuse'; message: string }
  | { kind: 'unchanged'; message: string }
  | { kind: 'ordinary' }
  | { kind: 'front'; reason?: string };

/** A jump restarts every running entry. Only text alone can go first without a public reason. */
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
  if (!pull.stacked && isTextOnly(paths, tailwindScans)) return { kind: 'front' };
  if (pull.queuePosition !== undefined)
    return { kind: 'unchanged', message: `already queued at position ${pull.queuePosition}` };
  return { kind: 'ordinary' };
}
