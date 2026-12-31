import { posix } from 'node:path';
import { z } from 'zod';
import { sourceImportGraph } from '../evidence/group-evidence';
import { closure } from '../selection/fast-tier';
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

const LINE =
  /^Mockup comparison: (\d+) elements, (\d+) open(?:, (\d+) polish \((V[1-9]\d*(?:, V[1-9]\d*)*)\))?, at ([0-9a-f]{7,40})$/;
const ROW = /^Mockup rows: ([a-z0-9-]+) ([1-9]\d*)(?:-([1-9]\d*))? from (.+) at ([0-9a-f]{7,40})$/;
const FORM = '`Mockup comparison: <n> elements, 0 open, at <sha>`';
/** GitHub starts no run for an edited body (ci.yml, `on`). */
const RERUN = 'then rerun the failed Check job, because editing the body starts no run';

/**
 * Files that draw nothing in the app: tests, their support and the drift records (`isTestInput`), docs, and
 * the lint rules with their records. Changes to the conversion itself are checked separately.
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

type Screen = { id: string; record: string; files: string[] };

/** A removed or renamed entry counts too. Without a page record only a full comparison can cover it. */
function convertedScreens(base: string, fileAt: ComparisonInput['fileAt']): Screen[] {
  const pages = (commit: string) => {
    const records = PAGE_FILES.parse(JSON.parse(fileAt(commit, CONVERTED_PAGES) ?? '{}'));
    return new Map(
      Object.entries(records).flatMap(([record, { screens, files }]) =>
        screens.map((id) => [id, { record, files }] as const),
      ),
    );
  };
  const listed = (commit: string) =>
    z.array(z.string()).parse(JSON.parse(fileAt(commit, UNCONVERTED_SCREENS) ?? '[]'));
  const before = pages(base);
  const after = pages('HEAD');
  const remaining = new Set(listed('HEAD'));
  return listed(base)
    .filter((id) => !before.has(id) && (after.has(id) || !remaining.has(id)))
    .map((id) => ({ id, ...(after.get(id) ?? { record: UNCONVERTED_SCREENS, files: [] }) }));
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
    .filter((line) => /^Mockup (?:comparison|rows):/.test(line));
}

type Rows = { screen: Screen; first: number; last: number; files: string[]; sha: string };

/** The numbers are positions in the full comparison, across screens. No gaps, overlaps or unassigned page files. */
function comparisonRows(lines: string[], screens: Screen[], count: number): Rows[] {
  const rows = lines
    .map((line) => {
      const [, id, start, end, paths, sha] = ROW.exec(line) ?? [];
      const screen = screens.find((candidate) => candidate.id === id);
      const files = paths?.split(', ');
      if (!screen || !sha || !files || files.some((path) => !screen.files.includes(path)))
        throw new Error(
          'Use "Mockup rows: <screen> <first>-<last> from <page file>, <page file> at <sha>" with files from the converted page record.',
        );
      return { screen, first: Number(start), last: Number(end ?? start), files, sha };
    })
    .sort((a, b) => a.first - b.first);
  let covered = 0;
  for (const { first, last } of rows) {
    if (first !== covered + 1 || last < first || last > count)
      throw new Error(`Cover rows 1 through ${count} once. Expected row ${covered + 1} next.`);
    covered = last;
  }
  if (covered !== count) throw new Error(`Include comparison rows ${covered + 1} through ${count}.`);
  for (const screen of screens) {
    const assigned = new Set(rows.filter((row) => row.screen === screen).flatMap(({ files }) => files));
    const missing = screen.files.filter((file) => !assigned.has(file));
    if (!assigned.size || missing.length)
      throw new Error(
        `Include rows for ${JSON.stringify(screen.id)} covering every page file. Missing ${JSON.stringify(missing)}.`,
      );
  }
  return rows;
}

// Next loads these without an import from the page. A shared layout can move every row below it.
const ROUTE = /^app\/(?:.*\/)?(page|layout|template|loading|error|not-found)\.tsx$/;

/** A source edit is unrelated only if another route or listed file reaches it and this row does not. */
function affectedInputs(git: ComparisonInput['git'], screens: Screen[]) {
  const tracked = new Set(git('ls-files', '-z').split('\0').filter(Boolean));
  const routes = [...tracked].filter((file) => ROUTE.test(file));
  // A fetch leaves no import edge from the screen to the handler. Even a module that another page
  // imports directly can supply the shared navigation through HTTP.
  const handlers = [...tracked].filter((file) => /^app\/(?:.*\/)?route\.[jt]sx?$/.test(file));
  const roots = screens.flatMap((screen) => screen.files.filter((file) => tracked.has(file)));
  const graph = sourceImportGraph(
    git('rev-parse', '--show-toplevel'),
    [...tracked],
    [...routes, ...handlers, ...roots],
    'runtime',
  );
  const http = closure(graph, handlers);
  return (screen: Screen, files: string[], changed: string[]): string[] => {
    const pages = screen.files.filter((file) => file.endsWith('/page.tsx') && ROUTE.test(file));
    if (!pages.length || screen.files.some((file) => !graph.has(file))) return [...changed];
    const ancestors = routes.filter(
      (file) =>
        !file.endsWith('/page.tsx') &&
        pages.some((page) => page.startsWith(posix.dirname(file) + '/')) &&
        (!screen.files.includes(file) || file.endsWith('/layout.tsx') || file.endsWith('/template.tsx')),
    );
    const inputs = closure(graph, [...files, ...ancestors]);
    if (http.unresolved || inputs.unresolved) return [...changed];
    return changed.filter((file) => http.files.has(file) || inputs.files.has(file) || !graph.has(file));
  };
}

/** Resolve short names once against the PR alone. Only full object ids go back to git. */
function comparisonHistory(base: string, { git, head }: ComparisonInput) {
  const commits = git('rev-list', `${base}..${head}`).split('\n');
  const history = new Map<string, string[]>();
  return (sha: string, initial?: string) => {
    const [commit, ...others] = commits.filter((candidate) => candidate.startsWith(sha));
    if (!commit || others.length)
      throw new Error(
        `The comparison names ${sha}, which is no commit of this pull request. After a rebase, compare again on the new commit.`,
      );
    const cached = history.get(commit);
    if (cached) return { commit, changed: cached };
    if (initial && git('merge-base', initial, commit) !== initial)
      throw new Error(`Compare the rows at ${sha} again after the full comparison.`);
    // Exclude main but count conflict resolutions and edits made while merging it.
    const later = git(
      'log',
      '--remerge-diff',
      '--no-renames',
      '--name-only',
      '--format=',
      '-z',
      `${commit}..${head}`,
      `^${base}`,
    );
    const changed = [...new Set(later.split('\0').filter(Boolean))];
    history.set(commit, changed);
    return { commit, changed };
  };
}

function checkComparison(
  line: string,
  details: string[],
  screens: Screen[],
  base: string,
  input: ComparisonInput,
): void {
  const [, elements, open, polish, ids, sha] = LINE.exec(line) ?? [];
  if (!sha)
    throw new Error(
      `The comparison line does not read ${FORM}. Optional polish goes before ", at" as ", 2 polish (V1, V2)".`,
    );
  const count = Number(elements);
  if (!count) throw new Error('The comparison names 0 elements. Compare every element of the design.');
  if (!Number.isSafeInteger(count) || count < screens.length)
    throw new Error('Compare every element of each screen and give their total.');
  if (Number(open) !== 0)
    throw new Error(
      `The comparison has ${Number(open)} open elements. Settle each one, compare again and update the line.`,
    );
  const refs = ids?.split(', ') ?? [];
  if (refs.length !== Number(polish ?? 0) || refs.length > count || new Set(refs).size !== refs.length)
    throw new Error('Give one distinct UI list reference per minor polish item and match the count.');
  const history = comparisonHistory(base, input);
  const initial = history(sha);
  const rows = details.length
    ? comparisonRows(details, screens, count)
    : screens.map((screen) => ({ screen, files: screen.files, sha, first: 1, last: count }));
  for (const screen of screens) {
    if (!initial.changed.includes(screen.record)) continue;
    const then = input.fileAt(initial.commit, screen.record);
    if (
      screen.record === UNCONVERTED_SCREENS ||
      !then ||
      !PAGE_FILES.valueType.parse(JSON.parse(then)).screens.includes(screen.id)
    )
      throw new Error(
        `Compare every element again. ${JSON.stringify(screen.id)} joined the conversion in ${JSON.stringify(screen.record)} after ${sha}.`,
      );
  }

  // Most comparisons name the current commit. Build the graph only if app files changed afterwards.
  let affected: ReturnType<typeof affectedInputs> | undefined;
  const stale: string[] = [];
  for (const { screen, first, last, files, sha: at } of rows) {
    const { commit, changed } = history(at, initial.commit);
    const drawn = changed.filter((file) => !drawsNothing(file));
    if (drawn.length) affected ??= affectedInputs(input.git, screens);
    const changes = affected?.(screen, files, drawn) ?? [];
    // A merged side branch may have created the same page record independently.
    if (
      changed.includes(screen.record) &&
      input.fileAt(commit, screen.record) !== input.fileAt('HEAD', screen.record)
    )
      changes.unshift(screen.record);
    if (!changes.length) continue;
    const example = JSON.stringify(changes[0]);
    if (details.length) {
      const range = first === last ? first : `${first}-${last}`;
      stale.push(`Compare ${screen.id} ${range} again. ${example} changed after ${at}.`);
    } else {
      stale.push(
        `The comparison at ${at} is older than the code: ${changes.length} app files changed after it, such as ${example}. Compare ${JSON.stringify(screen.id)} again or add numbered rows and recheck the affected ones.`,
      );
    }
  }
  if (stale.length) throw new Error(stale.join(' '));
}

/** Throws when the pull request converts a screen without a current comparison with the design. */
export function verifyDesignComparison(input: ComparisonInput): void {
  const base = input.git('merge-base', input.base, 'HEAD');
  const screens = convertedScreens(base, input.fileAt);
  if (!screens.length) return;
  const lines = comparisonLines(input);
  const full = lines.filter((line) => line.startsWith('Mockup comparison:'));
  const details = lines.filter((line) => line.startsWith('Mockup rows:'));
  try {
    if (!full.length)
      throw new Error(`Compare every element, add the line ${FORM} to the pull request's body.`);
    if (details.length && full.length > 1) throw new Error('Use one full comparison for numbered rows.');
    for (const line of full) checkComparison(line, details, screens, base, input);
  } catch (error) {
    throw new Error(
      `${screens.map(({ id }) => JSON.stringify(id)).join(', ')} left the unconverted screens, which needs a comparison with the design (docs/technical/drift-guard.md). ${error instanceof Error ? error.message : String(error)} Update the body, ${RERUN}.`,
    );
  }
}
