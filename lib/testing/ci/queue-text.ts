import { isTextOnly } from '../selection/fast-tier';

/** A pull request as scripts/ci/queue-text.ts reads it from GitHub. */
export type QueueCandidate = {
  state: string;
  isDraft: boolean;
  changedFiles: number;
  /** Every changed file; a rename names its old path too. */
  files: readonly { filename: string; previous_filename?: string | undefined }[];
};

/**
 * Why a pull request may not jump the merge queue, or undefined when it may. A jump restarts every
 * running entry, so only a diff CI plans as text alone (`isTextOnly`) earns one. GitHub itself
 * refuses a pull request without a green `Check`.
 */
export function jumpRefusal(
  pull: QueueCandidate,
  tailwindScans: ((file: string) => boolean) | undefined,
): string | undefined {
  if (pull.state !== 'OPEN' || pull.isDraft) return 'it is not open and ready for review';
  if (pull.files.length !== pull.changedFiles)
    return `GitHub lists ${pull.files.length} of its ${pull.changedFiles} files`;
  const paths = pull.files.flatMap(({ filename, previous_filename }) =>
    previous_filename === undefined ? [filename] : [filename, previous_filename],
  );
  if (!isTextOnly(paths, tailwindScans)) return 'its diff is not text alone';
  if (paths.some((path) => path === 'AGENTS.md')) return 'the owner merges a change to AGENTS.md';
  return undefined;
}
