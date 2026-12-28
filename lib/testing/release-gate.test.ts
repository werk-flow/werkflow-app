// Rule test: the release gate (.github/scripts/release-candidate.sh) reads GitHub without a token
// and trusts only GitHub Actions' `Full run / Check` on exactly the released commit.
// The newest one decides, and a read that fails, is rate-limited or is malformed stops the release.
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { GITHUB_CURL_STUB } from './github-api-stub';

const repositoryRoot = resolve(import.meta.dir, '../..');
const TOKEN = 'github-token-that-must-stay-off-argv';
const T = '2026-11-21T09:00:00Z';

let stub = '';
let commit = '';

beforeEach(() => {
  stub = mkdtempSync(join(tmpdir(), 'release-gate-'));
  writeFileSync(join(stub, 'curl'), GITHUB_CURL_STUB);
  // The gate needs no gh, so a machine without one or without its token decides too.
  writeFileSync(join(stub, 'gh'), '#!/usr/bin/env bash\necho "gh $*" >> "$STUB/gh.log"\nexit 1\n');
  for (const name of ['curl', 'gh']) chmodSync(join(stub, name), 0o755);
  const repository = join(stub, 'repository');
  const git = (...args: string[]) =>
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
      cwd: repository,
      encoding: 'utf8',
    });
  spawnSync('git', ['init', '-qb', 'main', repository]);
  git('commit', '--allow-empty', '-qm', 'shipped');
  git('update-ref', 'refs/remotes/origin/production', 'HEAD');
  git('commit', '--allow-empty', '-qm', 'new');
  commit = git('rev-parse', 'HEAD').stdout.trim();
});

afterEach(() => rmSync(stub, { recursive: true, force: true }));

type Job = {
  conclusion: string | null;
  completed_at: string | null;
  head_sha?: string;
} & Record<string, unknown>;

/** A nightly run on GitHub Actions on `head_sha` whose `Full run / Check` jobs, one per attempt, ended as given. */
function actionsChecks(
  jobs: readonly Job[],
  head_sha = jobs[0]?.head_sha ?? '@commit',
  path = '.github/workflows/nightly.yml',
  total_count = jobs.length,
) {
  const nightly = {
    id: 1,
    head_sha,
    head_branch: 'main',
    path,
    event: 'schedule',
  };
  writeFileSync(join(stub, 'runs.json'), JSON.stringify({ total_count: 1, workflow_runs: [nightly] }));
  writeFileSync(
    join(stub, 'jobs.json'),
    JSON.stringify({
      total_count,
      jobs: jobs.map((job, attempt) => ({
        name: 'Full run / Check',
        id: attempt + 1,
        run_attempt: attempt + 1,
        status: 'completed',
        head_sha,
        html_url: `https://github.test/attempt/${attempt + 1}`,
        ...job,
      })),
    }),
  );
}

function decide(mode = 'scheduled', env: Record<string, string> = {}) {
  writeFileSync(join(stub, 'output'), '');
  rmSync(join(stub, 'curl.log'), { force: true });
  const result = spawnSync('bash', [join(repositoryRoot, '.github/scripts/release-candidate.sh'), mode], {
    cwd: join(stub, 'repository'),
    encoding: 'utf8',
    env: {
      NODE_ENV: 'test',
      PATH: `${stub}:${process.env.PATH}`,
      STUB: stub,
      COMMIT: commit,
      GITHUB_REF: 'refs/heads/main',
      GITHUB_OUTPUT: join(stub, 'output'),
      ...env,
    },
  });
  const read = (name: string) => (existsSync(join(stub, name)) ? readFileSync(join(stub, name), 'utf8') : '');
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
    outputs: read('output').trim().split('\n').filter(Boolean),
    urls: read('curl.log').trim().split('\n').filter(Boolean),
    config: read('curl-config'),
    gh: read('gh.log'),
  };
}

/** A gate that stopped before any decision: only the commit is written. */
function expectStopped(result: ReturnType<typeof decide>, reason: string, label = reason) {
  expect(result.status, label).not.toBe(0);
  expect(result.output, label).toContain(reason);
  expect(result.outputs, label).toEqual([`sha=${commit}`]);
}

test('a green Actions full run on the commit releases, read without a token or gh', () => {
  actionsChecks([{ conclusion: 'success', completed_at: T }]);
  const result = decide();
  expect(result.status, result.output).toBe(0);
  expect(result.outputs).toContain('verified=true');
  expect(result.outputs).toContain('release=true');
  expect(result.output).toContain('success https://github.test/attempt/1');
  expect(result.urls).toEqual([
    `https://api.github.com/repos/werk-flow/werkflow-app/actions/runs?head_sha=${commit}&branch=main&per_page=100&page=1`,
    'https://api.github.com/repos/werk-flow/werkflow-app/actions/runs/1/jobs?filter=all&per_page=100&page=1',
  ]);
  expect(result.config).toBe('');
  expect(result.gh).toBe('');
});

test('the former publisher, another app and a matching commit status cannot verify a release', () => {
  const name = 'Full run / Check';
  writeFileSync(join(stub, 'statuses.json'), JSON.stringify([{ context: name, state: 'success' }]));
  writeFileSync(
    join(stub, 'check-runs.json'),
    JSON.stringify({
      check_runs: [
        { id: 5871705, slug: 'werkflow-ci' },
        { id: 999, slug: 'another-app' },
        { id: 15368, slug: 'github-actions' },
      ].map((app) => ({
        app,
        name,
        head_sha: '@commit',
        status: 'completed',
        conclusion: 'success',
        completed_at: T,
        details_url: 'https://ci.test/1',
      })),
    }),
  );
  const result = decide();
  expect(result.status, result.output).toBe(0);
  expect(result.outputs).toContain('verified=false');
  expect(result.urls.join('\n')).not.toMatch(/\/(status|check-runs)/);
  expect(result.gh).toBe('');
});

test('a matching Actions job outside the three full-run workflows cannot verify a release', () => {
  actionsChecks([{ conclusion: 'success', completed_at: T }], '@commit', '.github/workflows/ci.yml');
  expect(decide().outputs).toContain('verified=false');
});

test("another commit's run or job cannot verify a release", () => {
  const other = 'f'.repeat(40);
  actionsChecks([{ conclusion: 'success', completed_at: T, head_sha: other }]);
  expect(decide().outputs).toContain('verified=false');
  // A job of another commit inside a run listed for this one counts for nothing either.
  actionsChecks([{ conclusion: 'success', completed_at: T, head_sha: other }], '@commit');
  expect(decide().outputs).toContain('verified=false');
});

test('a later failure replaces a pass, on a page the Link header names', () => {
  // A short first page that names a next one: the failure is on page 2.
  actionsChecks([{ conclusion: 'success', completed_at: T }], undefined, undefined, 2);
  writeFileSync(
    join(stub, 'jobs.2.json'),
    JSON.stringify({
      total_count: 2,
      jobs: [
        {
          id: 2,
          run_attempt: 2,
          name: 'Full run / Check',
          head_sha: '@commit',
          status: 'completed',
          conclusion: 'failure',
          completed_at: '2026-11-21T10:00:00Z',
          html_url: 'https://github.test/attempt/2',
        },
      ],
    }),
  );
  const result = decide();
  expect(result.status, result.output).toBe(0);
  expect(result.urls.some((url) => url.includes('/jobs?') && url.endsWith('&page=2'))).toBe(true);
  expect(result.outputs).toContain('skip=red-run');
  expect(result.outputs.join('\n')).toContain('ended failure: https://github.test/attempt/2');
  expect(result.outputs).not.toContain('verified=true');
  // A manual run still goes on, with its own full run first.
  const manual = decide('manual');
  expect(manual.outputs).toContain('verified=false');
  expect(manual.outputs).toContain('release=true');
});

test('an unfinished rerun displaces a failure and requires the release to test its starting commit', () => {
  actionsChecks([
    { conclusion: 'success', completed_at: '2026-11-21T08:00:00Z' },
    { conclusion: 'failure', completed_at: T },
    { conclusion: '', completed_at: null, status: 'in_progress' },
  ]);
  const result = decide();
  expect(result.urls.some((url) => url.includes('/jobs?filter=all&'))).toBe(true);
  expect(result.outputs).toEqual([`sha=${commit}`, 'verified=false', 'release=true']);
});

test('a non-success that ends in the same second as a pass wins the tie, whatever its name sorts as', () => {
  for (const conclusion of ['failure', 'timed_out', 'cancelled', 'stale']) {
    actionsChecks([
      { conclusion, completed_at: T },
      { conclusion: 'success', completed_at: T },
    ]);
    const result = decide();
    expect(result.status, result.output).toBe(0);
    expect(result.outputs, conclusion).toContain('skip=red-run');
    expect(result.outputs, conclusion).not.toContain('verified=true');
  }
});

test('a pass one second after a failure verifies the release', () => {
  actionsChecks([
    { conclusion: 'success', completed_at: '2026-11-21T09:00:01Z' },
    { conclusion: 'failure', completed_at: T },
  ]);
  expect(decide().outputs).toContain('verified=true');
});

test('a rate-limited, refused or failed read fails the gate closed in every mode', () => {
  actionsChecks([{ conclusion: 'success', completed_at: T }]);
  const answers = [
    { status: '403', headers: 'x-ratelimit-remaining: 0\r\n', reason: "GitHub's rate limit refused" },
    { status: '429', headers: '', reason: "GitHub's rate limit refused" },
    { status: '502', headers: '', reason: 'GitHub did not answer' },
    { status: '404', headers: '', reason: 'GitHub did not answer' },
  ];
  for (const { status, headers, reason } of answers) {
    writeFileSync(join(stub, 'github-status'), status);
    writeFileSync(join(stub, 'github-headers'), headers);
    for (const mode of ['scheduled', 'manual', 'dry-run'])
      expectStopped(decide(mode), reason, `${status} ${mode}`);
  }
});

test('an answer that is not one list fails the gate closed', () => {
  for (const body of ['{"message": "Not Found"}', `{"workflow_runs": []} {"workflow_runs": []}`, '']) {
    writeFileSync(join(stub, 'runs.json'), body);
    expectStopped(decide(), 'is not one workflow_runs list', body);
  }
});

test('a decoder that fails after part of a page fails the gate closed', () => {
  actionsChecks([{ conclusion: 'success', completed_at: T }]);
  const jq = Bun.which('jq') ?? 'jq';
  // Emits the page, then fails, as a decoder cut off mid-answer would.
  writeFileSync(
    join(stub, 'jq'),
    `#!/usr/bin/env bash\nif [[ " $* " == *" --slurp "* ]]; then ${jq} "$@"; exit 1; fi\nexec ${jq} "$@"\n`,
  );
  chmodSync(join(stub, 'jq'), 0o755);
  expectStopped(decide(), 'is not one');
});

test('a check without a status, a real end time, a conclusion or a URL stops the gate instead of sorting', () => {
  const failure = { conclusion: 'failure', completed_at: T };
  const malformed: Partial<Job>[] = [
    { completed_at: null },
    { completed_at: '2026-02-31T09:00:00Z' },
    { completed_at: '2026-11-21T09:00:00+01:00' },
    { conclusion: null },
    { conclusion: 'success now' },
    { conclusion: 'success\n' },
    { html_url: 'https://github.test/attempt/1\n' },
    { status: 'complete' },
    { html_url: null },
    { status: null },
    { status: undefined },
  ];
  for (const fields of malformed) {
    actionsChecks([failure, { conclusion: 'success', completed_at: '2026-11-21T10:00:00Z', ...fields }]);
    expectStopped(decide(), 'without a valid status, end time, conclusion or URL', JSON.stringify(fields));
  }
  actionsChecks([failure, { conclusion: 'success', completed_at: '2026-02-30T10:00:00Z' }]);
  expectStopped(decide(), 'GitHub lists a full-run job');
});

test('the gate reads only api.github.com and this repository, whatever the environment names', () => {
  actionsChecks([{ conclusion: 'success', completed_at: T }]);
  const result = decide('scheduled', {
    GH_TOKEN: TOKEN,
    GITHUB_API_URL: 'https://api.elsewhere.test',
    GITHUB_REPOSITORY: 'someone/else',
  });
  expect(result.outputs).toContain('verified=true');
  expect(result.urls.length).toBeGreaterThan(0);
  for (const url of result.urls)
    expect(url).toStartWith('https://api.github.com/repos/werk-flow/werkflow-app/');
});

test('a GH_TOKEN, where set, reaches only api.github.com, and only as a curl config, never as an argument', () => {
  writeFileSync(
    join(stub, 'curl'),
    GITHUB_CURL_STUB.replace('url="', 'echo "$*" >> "$STUB/arguments"\nurl="'),
  );
  actionsChecks([{ conclusion: 'success', completed_at: T }]);
  const result = decide('scheduled', { GH_TOKEN: TOKEN });
  expect(result.outputs).toContain('verified=true');
  expect(result.config).toContain(`header = "Authorization: Bearer ${TOKEN}"`);
  expect(result.urls.length).toBeGreaterThan(0);
  for (const url of result.urls) expect(url).toStartWith('https://api.github.com/');
  expect(readFileSync(join(stub, 'arguments'), 'utf8')).not.toContain(TOKEN);
  expect(result.output).not.toContain(TOKEN);
});

test('a scheduled run holds while a rollback is in place, and a release by hand goes on', () => {
  actionsChecks([{ conclusion: 'success', completed_at: T }]);
  const held = decide('scheduled', { ROLLBACK_ISSUE: '812' });
  expect(held.status, held.output).toBe(0);
  expect(held.outputs).toContain('release=false');
  expect(held.outputs).toContain('skip=red-run');
  expect(held.output).toContain('A rollback is in place (#812)');
  expect(decide('dry-run', { ROLLBACK_ISSUE: '812' }).outputs).toContain('release=false');
  expect(decide('manual', { ROLLBACK_ISSUE: '812' }).outputs).toContain('release=true');
  expect(decide('scheduled', { ROLLBACK_ISSUE: '' }).outputs).toContain('release=true');
});

test('an unfinished check or a rerun still on Plan displaces an earlier green attempt', () => {
  for (const name of ['Full run / Check', 'Full run / Plan']) {
    actionsChecks([
      { conclusion: 'success', completed_at: T, run_attempt: 1 },
      { name, conclusion: null, completed_at: null, status: 'in_progress', run_attempt: 2 },
    ]);
    const result = decide();
    expect(result.outputs).toEqual([`sha=${commit}`, 'verified=false', 'release=true']);
  }
});

test('an incomplete list stops the gate even after a short intermediate page', () => {
  actionsChecks([{ conclusion: 'success', completed_at: T }], undefined, undefined, 101);
  expectStopped(decide(), 'incomplete jobs list');
  writeFileSync(
    join(stub, 'jobs.2.json'),
    JSON.stringify({
      total_count: 101,
      jobs: [{ id: 2, name: 'Alert', run_attempt: 1, head_sha: '@commit' }],
    }),
  );
  expectStopped(decide(), 'incomplete jobs list');
});

test('a valid final workflow row cannot mask an earlier decoding error', () => {
  actionsChecks([{ conclusion: 'success', completed_at: T }]);
  const path = join(stub, 'runs.json');
  writeFileSync(
    path,
    readFileSync(path, 'utf8').replace(
      '"total_count":1,"workflow_runs":[',
      '"total_count":2,"workflow_runs":[{"id":2},',
    ),
  );
  expectStopped(decide(), 'malformed workflow run');
});

test('missing or invalid attempt numbers stop the gate before grouping jobs', () => {
  for (const run_attempt of [undefined, 0, 1.5, '1']) {
    actionsChecks([
      { conclusion: 'success', completed_at: T, run_attempt },
      { name: 'Full run / Plan', status: 'in_progress', conclusion: null, completed_at: null, run_attempt },
    ]);
    expectStopped(decide(), 'invalid attempt');
  }
});

test('a cancelled attempt without Check blocks an older pass but yields to a later green', () => {
  const cancelled = { name: 'Full run / Plan', conclusion: 'cancelled', completed_at: T };
  actionsChecks([{ conclusion: 'success', completed_at: '2026-11-21T08:00:00Z' }, cancelled]);
  expect(decide().outputs).toEqual([`sha=${commit}`, 'verified=false', 'release=true']);
  actionsChecks([cancelled, { conclusion: 'success', completed_at: '2026-11-21T10:00:00Z' }]);
  expect(decide().outputs).toContain('verified=true');
});

test('a repeated page cannot supply a missing job or workflow even with the declared count', () => {
  actionsChecks([{ conclusion: 'success', completed_at: T }], undefined, undefined, 2);
  for (const [file, key] of [
    ['jobs', 'jobs'],
    ['runs', 'workflow_runs'],
  ] as const) {
    const path = join(stub, `${file}.json`);
    const page = readFileSync(path, 'utf8').replace('"total_count":1', '"total_count":2');
    writeFileSync(path, page);
    writeFileSync(join(stub, `${file}.2.json`), page);
    expectStopped(decide(), `incomplete ${key} list`);
  }
});
