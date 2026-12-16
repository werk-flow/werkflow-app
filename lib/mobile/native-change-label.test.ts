// The label of a pull request follows only a valid result for its current head, and GitHub alone
// names that pull request. Everything else leaves "unknown", never "no native change".
import { expect, test } from 'bun:test';
import { isNativeInput, NATIVE_CHANGE, NATIVE_CHANGE_UNKNOWN } from './native-change';
import { type GitHubRequest, labelNativeChange, touchesNativeInput } from './native-change-label';

const HEAD = 'a'.repeat(40);
const CHANGED = '{"android":true,"ios":false}\n';
const UNCHANGED = '{"android":false,"ios":false}\n';

interface PullRequest {
  number: number;
  head?: string;
  fork?: string;
  labels?: string[];
  files?: undefined | { filename: string; previous_filename?: string }[];
}
interface World {
  pullRequests: PullRequest[];
  artifact?: undefined | { text: string; size?: number; expired?: boolean };
  /** The check's runs GitHub lists. The event's own run may still be missing. */
  runs?: object[];
  /** A path whose answer is a 502. */
  broken?: string;
}

const NATIVE = [{ filename: 'apps/mobile/app.config.ts' }];
const run = (fields: object = {}) => ({
  id: 7,
  run_attempt: 1,
  status: 'completed',
  event: 'pull_request',
  conclusion: 'success',
  head_sha: HEAD,
  head_branch: 't3/plugin&x',
  head_repository: { full_name: 'owner/repo', owner: { login: 'owner' } },
  ...fields,
});

/** GitHub's API over one world. It keeps the labels the code sets and the calls it makes. */
function github({ pullRequests, artifact, runs = [], broken }: World) {
  const labels = new Map(pullRequests.map(({ number, labels: held = [] }) => [number, new Set(held)]));
  const calls: string[] = [];
  const answerOf = ({ number, head = HEAD, fork = 'owner/repo' }: PullRequest) => ({
    number,
    head: { sha: head, repo: { full_name: fork } },
    labels: [...(labels.get(number) ?? [])].map((name) => ({ name })),
  });
  const request: GitHubRequest = (method, path, body) => {
    calls.push(`${method} ${path}`);
    if (broken && path.includes(broken)) return Promise.resolve(new Response('', { status: 502 }));
    const url = new URL(path, 'https://api.example');
    const [, kind = '', id = '', rest = ''] =
      /^\/repos\/owner\/repo\/(pulls|issues|actions\/runs|actions\/artifacts)\/?(\d+)?\/?(.*)$/.exec(
        url.pathname,
      ) ?? [];
    if (url.pathname === '/repos/owner/repo/actions/workflows/native-fingerprint.yml/runs')
      return Promise.resolve(Response.json({ workflow_runs: runs }));
    const pullRequest = pullRequests.find(({ number }) => number === Number(id));
    const held = labels.get(Number(id));
    const answer = (): Response => {
      if (kind === 'pulls' && !id) {
        expect(url.searchParams.get('head')).toBe('owner:t3/plugin&x');
        return Response.json(pullRequests.map(answerOf));
      }
      if (kind === 'pulls' && pullRequest && rest === 'files') {
        const page = Number(url.searchParams.get('page')) - 1;
        return Response.json((pullRequest.files ?? NATIVE).slice(page * 100, (page + 1) * 100));
      }
      if (kind === 'pulls' && pullRequest) return Response.json(answerOf(pullRequest));
      if (kind === 'issues' && held && method === 'POST') {
        expect(body?.labels).toHaveLength(1);
        for (const label of body?.labels ?? []) held.add(label);
        return Response.json([]);
      }
      if (kind === 'issues' && held && method === 'DELETE') {
        const known = held.delete(decodeURIComponent(rest.replace(/^labels\//, '')));
        return new Response('', { status: known ? 200 : 404 });
      }
      if (kind === 'actions/runs') {
        const { text = '', size = text.length, expired = false } = artifact ?? {};
        return Response.json({ artifacts: artifact ? [{ id: 3, size_in_bytes: size, expired }] : [] });
      }
      if (kind === 'actions/artifacts' && id === '3')
        return new Response(null, {
          status: 302,
          headers: { location: `data:text/plain,${encodeURIComponent(artifact?.text ?? '')}` },
        });
      throw new Error(`Unexpected ${method} ${path}`);
    };
    return Promise.resolve(answer());
  };
  return { request, calls, labelsOf: (number: number) => [...(labels.get(number) ?? [])].sort() };
}

const label = (world: ReturnType<typeof github>, fields?: object) =>
  labelNativeChange(world.request, 'owner/repo', run(fields));

test('a changed fingerprint on either platform sets the label, and none removes it', async () => {
  for (const text of [CHANGED, '{"android":false,"ios":true}', '{"android":true,"ios":true}']) {
    const changed = github({
      pullRequests: [{ number: 5, labels: ['bug', NATIVE_CHANGE_UNKNOWN] }],
      artifact: { text },
    });
    expect(await label(changed)).toEqual(['#5: Native Change']);
    expect(changed.labelsOf(5)).toEqual([NATIVE_CHANGE, 'bug']);
  }
  const unchanged = github({
    pullRequests: [{ number: 5, labels: ['bug', NATIVE_CHANGE] }],
    artifact: { text: UNCHANGED },
  });
  expect(await label(unchanged)).toEqual(['#5: no native change']);
  expect(unchanged.labelsOf(5)).toEqual(['bug']);
});

test('a run that failed, was cancelled or left no readable artifact is unknown', async () => {
  for (const conclusion of ['failure', 'cancelled', 'timed_out', 'skipped', 'action_required', null]) {
    const failed = github({ pullRequests: [{ number: 5 }], artifact: { text: UNCHANGED } });
    await label(failed, { conclusion });
    expect(failed.labelsOf(5), String(conclusion)).toEqual([NATIVE_CHANGE_UNKNOWN]);
  }
  for (const artifact of [undefined, { text: UNCHANGED, expired: true }]) {
    const missing = github({ pullRequests: [{ number: 5, labels: [NATIVE_CHANGE] }], artifact });
    await label(missing);
    expect(missing.labelsOf(5)).toEqual([NATIVE_CHANGE_UNKNOWN]);
  }
});

test.each([
  ['names another pull request', '{"android":false,"ios":false,"pullRequest":6}'],
  ['names a label', '{"android":"Native Change","ios":false}'],
  ['lacks a platform', '{"android":false}'],
  ['carries a second line', `${UNCHANGED}{"android":true,"ios":true}\n`],
  ['is empty', ''],
  ['is a shell command', '$(gh pr merge 6)'],
])('a forged artifact that %s is unknown and touches no other pull request', async (_, text) => {
  const world = github({
    pullRequests: [{ number: 5 }, { number: 6, fork: 'stranger/repo' }],
    artifact: { text },
  });
  await label(world);
  expect(world.labelsOf(5)).toEqual([NATIVE_CHANGE_UNKNOWN]);
  expect(world.calls.some((call) => /\/6\b/.test(call))).toBe(false);
});

test('an artifact over the size limit is refused before it is downloaded', async () => {
  const world = github({ pullRequests: [{ number: 5 }], artifact: { text: UNCHANGED, size: 65 } });
  await label(world);
  expect(world.labelsOf(5)).toEqual([NATIVE_CHANGE_UNKNOWN]);
  expect(world.calls.some((call) => call.endsWith('/zip'))).toBe(false);
});

const NEXT = 'b'.repeat(40);

test('a run from a repository with the same branch name changes no label', async () => {
  const world = github({
    pullRequests: [{ number: 5, labels: [NATIVE_CHANGE], fork: 'stranger/repo' }],
    artifact: { text: UNCHANGED },
  });
  expect(await label(world)).toEqual([]);
  expect(world.labelsOf(5)).toEqual([NATIVE_CHANGE]);
  expect(await label(world, { head_repository: null })).toHaveLength(1);
});

test('a late run of an older head never decides: the newest run of the current head does', async () => {
  const pullRequests = [{ number: 5, head: NEXT, labels: [NATIVE_CHANGE] }];
  const artifact = { text: UNCHANGED };
  // The newer head's check still runs, failed, or does not exist yet.
  const running = github({
    pullRequests,
    artifact,
    runs: [run({ id: 8, head_sha: NEXT, status: 'in_progress', conclusion: null })],
  });
  expect(await label(running)).toEqual(['#5: the check of its head still runs']);
  expect(running.labelsOf(5)).toEqual([NATIVE_CHANGE]);
  for (const runs of [[run({ id: 8, head_sha: NEXT, conclusion: 'failure' })], []]) {
    const unread = github({ pullRequests, artifact, runs });
    await label(unread);
    expect(unread.labelsOf(5)).toEqual([NATIVE_CHANGE_UNKNOWN]);
  }
  // GitHub dropped the newer head's own label job for this late one, which then does its work.
  const dropped = github({
    pullRequests: [{ number: 5, head: NEXT }],
    artifact: { text: CHANGED },
    runs: [run({ id: 8, head_sha: NEXT }), run()],
  });
  await label(dropped);
  expect(dropped.labelsOf(5)).toEqual([NATIVE_CHANGE]);
  expect(dropped.calls).toContainEqual(expect.stringContaining('/actions/runs/8/artifacts'));
});

test('a later attempt or run of the same head outranks the one that woke the job', async () => {
  for (const later of [{ run_attempt: 2 }, { id: 8 }]) {
    const world = github({
      pullRequests: [{ number: 5 }],
      artifact: { text: UNCHANGED },
      runs: [run({ ...later, conclusion: 'failure' })],
    });
    await label(world);
    expect(world.labelsOf(5)).toEqual([NATIVE_CHANGE_UNKNOWN]);
  }
  // GitHub's list still shows the finished run as running.
  const lagging = github({
    pullRequests: [{ number: 5 }],
    artifact: { text: CHANGED },
    runs: [run({ status: 'in_progress', conclusion: null })],
  });
  await label(lagging);
  expect(lagging.labelsOf(5)).toEqual([NATIVE_CHANGE]);
});

test('a run of another branch on the same commit counts for nothing', async () => {
  const world = github({
    pullRequests: [{ number: 5 }],
    artifact: { text: CHANGED },
    runs: [run({ id: 8, head_branch: 'other', conclusion: 'failure' })],
  });
  await label(world);
  expect(world.labelsOf(5)).toEqual([NATIVE_CHANGE]);
});

test('a head that moves while the result is read keeps the labels for the newer run', async () => {
  const pullRequest: PullRequest = { number: 5, labels: [NATIVE_CHANGE] };
  const world = github({ pullRequests: [pullRequest], artifact: { text: UNCHANGED } });
  const request: GitHubRequest = (method, path, body) => {
    if (path.endsWith('/zip')) pullRequest.head = NEXT;
    return world.request(method, path, body);
  };
  expect(await labelNativeChange(request, 'owner/repo', run())).toEqual([
    '#5 has a newer head, so it keeps its labels',
  ]);
  expect(world.labelsOf(5)).toEqual([NATIVE_CHANGE]);
});

test('two pull requests on one branch are unknown, because the run cannot say whose it is', async () => {
  const world = github({
    pullRequests: [{ number: 5 }, { number: 6, files: [{ filename: 'docs/README.md' }] }],
    artifact: { text: UNCHANGED },
  });
  await label(world);
  expect(world.labelsOf(5)).toEqual([NATIVE_CHANGE_UNKNOWN]);
  expect(world.labelsOf(6)).toEqual([]);
});

test('without a native input a pull request loses both labels, whatever the run says', async () => {
  const world = github({
    pullRequests: [
      { number: 5, labels: [NATIVE_CHANGE, NATIVE_CHANGE_UNKNOWN], files: [{ filename: 'app/page.tsx' }] },
    ],
    artifact: { text: CHANGED },
  });
  await label(world, { conclusion: 'failure' });
  expect(world.labelsOf(5)).toEqual([]);
  expect(world.calls.some((call) => call.includes('/actions/'))).toBe(false);
});

test('an unreadable answer leaves "unknown" and fails the run', async () => {
  for (const broken of ['/files', '/workflows/', '/artifacts?', '/zip']) {
    const world = github({
      pullRequests: [{ number: 5, labels: [NATIVE_CHANGE] }],
      artifact: { text: UNCHANGED },
      broken,
    });
    let failure: unknown;
    await label(world).catch((error: unknown) => (failure = error));
    expect(failure, broken).toBeInstanceOf(AggregateError);
    expect(world.labelsOf(5), broken).toEqual([NATIVE_CHANGE_UNKNOWN]);
  }
});

test('the wanted label arrives before the other one leaves', async () => {
  const world = github({
    pullRequests: [{ number: 5, labels: [NATIVE_CHANGE_UNKNOWN] }],
    artifact: { text: CHANGED },
  });
  await label(world);
  expect(world.calls.filter((call) => !call.startsWith('GET'))).toEqual([
    'POST /repos/owner/repo/issues/5/labels',
    'DELETE /repos/owner/repo/issues/5/labels/Native%20Change%3A%20unknown',
  ]);
});

test('a native input counts on every page and under its old name, and an unlisted file counts', async () => {
  const web = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ filename: `app/${index}.tsx` }));
  const touches = (files: PullRequest['files']) =>
    touchesNativeInput(github({ pullRequests: [{ number: 5, files }] }).request, 'owner/repo', 5);
  expect(await touches(web(150))).toBe(false);
  expect(await touches([...web(150), { filename: 'bun.lock' }])).toBe(true);
  expect(await touches([{ filename: 'lib/plugin.ts', previous_filename: 'apps/mobile/plugin.ts' }])).toBe(
    true,
  );
  expect(await touches(web(3000))).toBe(true);
});

test('the inputs are the app, its patches and what decides its packages', () => {
  const files = ['apps/mobile/plugins/x.ts', 'patches/a.patch', 'bun.lock', 'package.json', 'bunfig.toml'];
  for (const file of files) expect(isNativeInput(file), file).toBe(true);
  for (const file of ['app/page.tsx', 'packages/database-types/package.json', 'lib/mobile/native-project.ts'])
    expect(isNativeInput(file), file).toBe(false);
});
