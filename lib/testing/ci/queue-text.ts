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
 * running entry, so only a diff CI plans as text alone (`isTextOnly`) earns one. GitHub itself
 * refuses a pull request without a green `Check`. The reason is the whole answer an agent reads, so
 * it names the ordinary way into the queue only where that way is open.
 */
export function jumpRefusal(
  pull: QueueCandidate,
  tailwindScans: ((file: string) => boolean) | undefined,
): string | undefined {
  const paths = pull.files.flatMap(({ filename, previous_filename }) =>
    previous_filename === undefined ? [filename] : [filename, previous_filename],
  );
  if (pull.state !== 'OPEN' || pull.isDraft) return 'it is not open and ready for review';
  if (pull.queuePosition === 1) return 'it is first already';
  if (pull.files.length !== pull.changedFiles)
    return `GitHub lists ${pull.files.length} of its ${pull.changedFiles} files`;
  if (paths.includes('AGENTS.md')) return 'the owner merges a change to AGENTS.md';
  if (!isTextOnly(paths, tailwindScans)) return 'its diff is not text alone; queue it the ordinary way';
  return undefined;
}
