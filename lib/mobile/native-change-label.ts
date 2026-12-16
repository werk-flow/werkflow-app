// The trusted half of the fingerprint check: from the facts GitHub gives about a finished run to the
// label of its pull request (docs/technical/architecture.md, "Native changes"). It runs from main
// with a token that may write to pull requests and without an install, so it imports only its own
// folder. The run's artifact is the one thing the pull request's code wrote.
import {
  isNativeInput,
  NATIVE_CHANGE,
  NATIVE_CHANGE_UNKNOWN,
  parseResult,
  RESULT_FILE,
  RESULT_MAX_BYTES,
} from './native-change';

type Json = Readonly<Record<string, unknown>>;
/** Calls GitHub's API at a path below its root. `redirect` is not followed, so no token leaves GitHub. */
export type GitHubRequest = (
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body?: Json,
) => Promise<Response>;

const PAGE = 100;
/** GitHub lists no more files of a pull request than this. */
const LISTED_FILES = 3000;

const isJson = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The value at a path of GitHub's answer, or undefined. */
export function at(value: unknown, ...path: string[]): unknown {
  let found = value;
  for (const key of path) found = isJson(found) ? found[key] : undefined;
  return found;
}

function textAt(value: unknown, ...path: string[]): string {
  const found = at(value, ...path);
  if (typeof found !== 'string' || !found)
    throw new Error(`GitHub's answer has no text at ${path.join('.')}.`);
  return found;
}

export function numberAt(value: unknown, ...path: string[]): number {
  const found = at(value, ...path);
  if (typeof found !== 'number' || !Number.isSafeInteger(found))
    throw new Error(`GitHub's answer has no number at ${path.join('.')}.`);
  return found;
}

function listAt(value: unknown, ...path: string[]): readonly unknown[] {
  const found = at(value, ...path);
  if (!Array.isArray(found))
    throw new Error(`GitHub's answer has no list at ${path.join('.') || 'its root'}.`);
  return found;
}

async function read(github: GitHubRequest, path: string): Promise<unknown> {
  const answer = await github('GET', path);
  if (!answer.ok) throw new Error(`GitHub answered ${answer.status} to GET ${path}.`);
  return answer.json();
}

/**
 * Whether a pull request touches a file that can change a fingerprint. A pull request with more
 * files than GitHub lists counts as one that does.
 */
export async function touchesNativeInput(
  github: GitHubRequest,
  repository: string,
  pullRequest: number,
): Promise<boolean> {
  for (let page = 1; page <= LISTED_FILES / PAGE; page += 1) {
    const path = `/repos/${repository}/pulls/${pullRequest}/files?per_page=${PAGE}&page=${page}`;
    const files = listAt(await read(github, path));
    const names = files.flatMap((file) => [textAt(file, 'filename'), at(file, 'previous_filename')]);
    if (names.some((name) => typeof name === 'string' && isNativeInput(name))) return true;
    if (files.length < PAGE) return false;
  }
  return true;
}

/** The label a run's result calls for: one of the two, or none when no fingerprint changed. */
async function labelOfResult(
  github: GitHubRequest,
  repository: string,
  run: Json,
): Promise<string | undefined> {
  if (at(run, 'conclusion') !== 'success') return NATIVE_CHANGE_UNKNOWN;
  const list = `/repos/${repository}/actions/runs/${numberAt(run, 'id')}/artifacts?name=${RESULT_FILE}&per_page=${PAGE}`;
  const artifacts = listAt(await read(github, list), 'artifacts');
  const [artifact] = artifacts;
  if (artifacts.length !== 1 || at(artifact, 'expired') !== false) return NATIVE_CHANGE_UNKNOWN;
  if (numberAt(artifact, 'size_in_bytes') > RESULT_MAX_BYTES) return NATIVE_CHANGE_UNKNOWN;
  // GitHub answers with a short-lived address in its storage, which takes no token of ours.
  const content = await github(
    'GET',
    `/repos/${repository}/actions/artifacts/${numberAt(artifact, 'id')}/zip`,
  );
  const address = content.headers.get('location');
  if (content.status !== 302 || !address)
    throw new Error(`GitHub answered ${content.status} to the artifact.`);
  const stored = await fetch(address);
  if (!stored.ok) throw new Error(`GitHub's storage answered ${stored.status} to the artifact.`);
  const result = parseResult(await stored.text());
  if (!result) return NATIVE_CHANGE_UNKNOWN;
  return result.android || result.ios ? NATIVE_CHANGE : undefined;
}

/**
 * Gives a pull request the one label of the two, or neither, unless its head has moved on. The
 * wanted label comes first, so no moment in between reads as "no native change".
 */
async function setLabel(
  github: GitHubRequest,
  repository: string,
  pullRequest: number,
  head: string,
  wanted: string | undefined,
): Promise<string> {
  const current = await read(github, `/repos/${repository}/pulls/${pullRequest}`);
  if (textAt(current, 'head', 'sha') !== head)
    return `#${pullRequest} has a newer head, so it keeps its labels`;
  const held = listAt(current, 'labels').map((label) => textAt(label, 'name'));
  const labels = `/repos/${repository}/issues/${pullRequest}/labels`;
  if (wanted && !held.includes(wanted)) {
    const added = await github('POST', labels, { labels: [wanted] });
    if (!added.ok) throw new Error(`GitHub answered ${added.status} to the label of #${pullRequest}.`);
  }
  for (const label of [NATIVE_CHANGE, NATIVE_CHANGE_UNKNOWN]) {
    if (label === wanted || !held.includes(label)) continue;
    const removed = await github('DELETE', `${labels}/${encodeURIComponent(label)}`);
    // Someone else removed it first.
    if (!removed.ok && removed.status !== 404)
      throw new Error(`GitHub answered ${removed.status} to removing a label of #${pullRequest}.`);
  }
  return `#${pullRequest}: ${wanted ?? 'no native change'}`;
}

/**
 * Labels the open pull requests whose current head a finished run of the fingerprint check tested,
 * and says what it did. The run's head names them. A run cannot tell which of several it belongs
 * to, so its result then counts for none. A pull request that touches no native input needs no
 * result. Any failure on the way leaves "unknown" and fails.
 */
export async function labelNativeChange(
  github: GitHubRequest,
  repository: string,
  run: unknown,
): Promise<string[]> {
  if (!isJson(run) || run.event !== 'pull_request')
    throw new Error('The event holds no run of a pull request.');
  const head = textAt(run, 'head_sha');
  // A deleted fork has no pull request left to label.
  if (run.head_repository === null) return [`${head} comes from a repository that is gone`];
  const fork = textAt(run, 'head_repository', 'full_name');
  const branch = `${textAt(run, 'head_repository', 'owner', 'login')}:${textAt(run, 'head_branch')}`;
  const open = listAt(
    await read(
      github,
      `/repos/${repository}/pulls?state=open&head=${encodeURIComponent(branch)}&per_page=${PAGE}`,
    ),
  ).filter(
    (candidate) =>
      at(candidate, 'head', 'sha') === head && at(candidate, 'head', 'repo', 'full_name') === fork,
  );
  if (open.length === 0) return [`No open pull request has the head ${head}`];
  const done: string[] = [];
  const failures: unknown[] = [];
  for (const pullRequest of open.map((candidate) => numberAt(candidate, 'number'))) {
    let wanted: string | undefined = NATIVE_CHANGE_UNKNOWN;
    try {
      if (!(await touchesNativeInput(github, repository, pullRequest))) wanted = undefined;
      else if (open.length === 1) wanted = await labelOfResult(github, repository, run);
    } catch (error) {
      failures.push(error);
    }
    done.push(await setLabel(github, repository, pullRequest, head, wanted));
  }
  if (failures.length > 0) throw new AggregateError(failures, done.join('\n'));
  return done;
}
