import { isTextOnly } from '../selection/fast-tier';

/** A pull request as scripts/ci/queue-text.ts reads it from GitHub. */
export type QueueCandidate = {
  state: string;
  isDraft: boolean;
  changedFiles: number;
  /** Its place in the merge queue, counted from 1; undefined outside the queue. */
  queuePosition: number | undefined;
  /** Every changed file; a rename names its old path too. */
  files: readonly { filename: string; previous_filename?: string | undefined }[];
};

/**
 * Why a pull request may not jump the merge queue, or undefined when it may. A jump restarts every
 * running entry, so a diff that CI does not plan as text alone (`isTextOnly`) needs a stated reason
 * (docs/technical/coderabbit.md, "The merge gate"). GitHub itself refuses a pull request without a
 * green `Check`. The answer is all an agent reads, so it names the other ways only where they are open.
 */
export function jumpRefusal(
  pull: QueueCandidate,
  tailwindScans: ((file: string) => boolean) | undefined,
  reason?: string,
): string | undefined {
  const paths = pull.files.flatMap(({ filename, previous_filename }) =>
    previous_filename === undefined ? [filename] : [filename, previous_filename],
  );
  if (pull.state !== 'OPEN' || pull.isDraft) return 'it is not open and ready for review';
  if (pull.queuePosition === 1) return 'it is first already';
  if (pull.files.length !== pull.changedFiles)
    return `GitHub lists ${pull.files.length} of its ${pull.changedFiles} files`;
  if (paths.includes('AGENTS.md')) return 'the owner merges a change to AGENTS.md';
  if (!reason?.trim() && !isTextOnly(paths, tailwindScans))
    return 'its diff is not text alone; queue it the ordinary way, or let the CI lead move it with --reason';
  return undefined;
}
