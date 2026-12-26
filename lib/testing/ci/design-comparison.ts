import { z } from 'zod';
import { PAGE_FILES } from '../publication/shrink-only-lists';
import { isTestInput } from '../selection/group-selection';
import type { GitHubRead } from './list-growth-approval';

// The comparison with the design that a pull request needs to convert a screen (docs/technical/drift-guard.md,
// "Compared before converted"). `Check` runs it on a pull request's own run, never in the merge queue: the
// queue's squash holds no commit the line could name, and a PR enters the queue only with this Check green
// on its last head. The body is the author's text, so no message repeats it.

const UNCONVERTED_SCREENS = 'lib/testing/drift/unconverted-screens.json';
/** A page file here takes its screens off that list (lib/testing/drift/converted.ts). */
const CONVERTED_PAGES = 'lib/testing/drift/converted/';

const LINE = /^Mockup comparison: (\d+) elements, (\d+) open, at ([0-9a-f]{7,40})$/;
const FORM = '`Mockup comparison: <n> elements, 0 open, at <sha>`';
/** GitHub starts no run for an edited body (ci.yml, `on`). */
const RERUN = 'then rerun the failed Check job, because editing the body starts no run';

/**
 * Files that draw nothing in the app: tests, their support and the drift records (`isTestInput`), docs, and
 * the lint rules with their records. Any other file makes a comparison old, one in a new folder too.
 */
const drawsNothing = (file: string): boolean =>
  isTestInput(file) ||
  /^(docs|eslint-rules|supabase\/tests|apps\/mobile\/e2e)\//.test(file) ||
  file.endsWith('.md');

type ComparisonInput = {
  /** The commit the plan diffed against: main under the pull request. */
  base: string;
  /** The pull request's own last commit, below GitHub's merge of it into main. */
  head: string;
  prs: readonly number[];
  repository: string;
  /** Throws when git fails. */
  git: (...args: string[]) => string;
  /** A file's text in a commit, null when the commit lacks it; a folder's as `committedFileText` reads it. */
  fileAt: (commit: string, file: string) => string | null;
  read: GitHubRead;
};

/** The screens unconverted at the base and not at the head. A renamed entry counts: the list cannot tell it from a conversion. */
function convertedScreens(base: string, fileAt: ComparisonInput['fileAt']): string[] {
  const unconverted = (commit: string): string[] => {
    const pages = PAGE_FILES.parse(JSON.parse(fileAt(commit, CONVERTED_PAGES) ?? '{}'));
    const converted = new Set(Object.values(pages).flatMap(({ screens }) => screens));
    const listed = z.array(z.string()).parse(JSON.parse(fileAt(commit, UNCONVERTED_SCREENS) ?? '[]'));
    return listed.filter((screen) => !converted.has(screen));
  };
  const left = new Set(unconverted('HEAD'));
  return unconverted(base).filter((screen) => !left.has(screen));
}

/** The visible lines of the pull request's body that claim a comparison. */
function comparisonLines({ prs, repository, read }: ComparisonInput): string[] {
  const [pr, ...more] = prs;
  if (pr === undefined || more.length) throw new Error('This run names no single pull request to read.');
  const answer = read(`repos/${repository}/pulls/${pr}`);
  if (answer === undefined) throw new Error(`The body of #${pr} cannot be read. Rerun the failed Check job.`);
  const { body } = z.object({ body: z.string().nullable() }).parse(JSON.parse(answer));
  return (body ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('Mockup comparison:'));
}

/** What is wrong with one line and what to do next, or undefined. */
function lineProblem(line: string, base: string, { head, git }: ComparisonInput): string | undefined {
  const [, elements, open, sha] = LINE.exec(line) ?? [];
  if (sha === undefined) return `The comparison line does not read ${FORM}. Correct it, ${RERUN}.`;
  if (Number(elements) === 0)
    return `The comparison names 0 elements. Compare every element of the design, write their number, ${RERUN}.`;
  if (Number(open) !== 0)
    return `The comparison has ${Number(open)} open elements. Settle each one, compare again and update the line, ${RERUN}.`;
  const [compared, ...others] = git('rev-list', `${base}..${head}`)
    .split('\n')
    .filter((commit) => commit.startsWith(sha));
  if (compared === undefined || others.length)
    return `The comparison names ${sha}, which is no commit of this pull request. After a rebase, compare again on the new commit and name that one, ${RERUN}.`;
  // The PR's own later commits, so a merge of main keeps the comparison. A merge commit counts with the
  // files whose content differs from git's own merge: a resolved conflict is a change of this PR.
  const later = git(
    'log',
    '--remerge-diff',
    '--no-renames',
    '--name-only',
    '--format=',
    '-z',
    `${compared}..${head}`,
    `^${base}`,
  );
  const drawn = [...new Set(later.split('\0').filter((file) => file && !drawsNothing(file)))];
  if (!drawn.length) return undefined;
  return `The comparison at ${sha} is older than the code: ${drawn.length} app files changed after it, such as ${JSON.stringify(drawn[0])}. Compare again on the newest commit and name that one, ${RERUN}.`;
}

/** Throws when the pull request converts a screen without a current comparison with the design. */
export function verifyDesignComparison(input: ComparisonInput): void {
  const base = input.git('merge-base', input.base, 'HEAD');
  const converted = convertedScreens(base, input.fileAt);
  if (!converted.length) return;
  const lines = comparisonLines(input);
  const problems = lines.length
    ? lines.flatMap((line) => lineProblem(line, base, input) ?? [])
    : [`Compare every element, add the line ${FORM} to the pull request's body, ${RERUN}.`];
  if (problems.length)
    throw new Error(
      `${converted.map((screen) => JSON.stringify(screen)).join(', ')} left the unconverted screens, which needs a comparison with the design (docs/technical/drift-guard.md). ${problems.join(' ')}`,
    );
}
