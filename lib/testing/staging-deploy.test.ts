// Rule test: the staging deploy (.github/scripts/staging-deploy.sh, through vercel-api.sh) never
// polls a deployment Vercel refused to create. A refusal fails at once with Vercel's error code
// and message, a rate limit waits and retries within its budget, and a failed poll stops the step.
import { beforeEach, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { stagingDeploymentLogged } from '../security/production-access';
import { readWorkflow } from './ci-workflow';
import { temporaryDirectory } from './temporary-directory';

const script = resolve(import.meta.dir, '../../.github/scripts/staging-deploy.sh');
const TOKEN = 'token-that-must-never-print';
const SHA = 'abc123';

// Answers like curl with --output, --dump-header and --write-out: the n-th request gets
// $STUB/answer-<n>.json ({status, headers, body or raw, takes, exit}); a request without an answer fails
// to connect. A request moves the fake clock ($STUB/clock, read by the date stub) by its `takes`
// seconds, and the sleep stub moves it by the seconds it was asked to wait.
const CURL_STUB = `#!/usr/bin/env bash
output=
headers=
previous=
for argument in "$@"; do
  if test "$previous" = --output; then output="$argument"; fi
  if test "$previous" = --dump-header; then headers="$argument"; fi
  if test "$previous" = --data; then jq -c . <<< "$argument" >> "$STUB/data.log"; fi
  previous="$argument"
done
echo "\${!#}" >> "$STUB/requests.log"
count=$(($(cat "$STUB/count" 2> /dev/null || echo 0) + 1))
echo "$count" > "$STUB/count"
answer="$STUB/answer-$count.json"
test -f "$answer" || { printf 000; exit 7; }
echo $(($(cat "$STUB/clock") + $(jq '.takes' "$answer"))) > "$STUB/clock"
jq -r '.headers[]' "$answer" > "$headers"
if jq -e 'has("raw")' "$answer" > /dev/null; then jq -j '.raw' "$answer" > "$output"; else jq -c '.body' "$answer" > "$output"; fi
jq -j '.status' "$answer"
exit "$(jq '.exit' "$answer")"
`;

const SLEEP_STUB = `#!/usr/bin/env bash
echo "$1" >> "$STUB/sleep.log"
echo $(($(cat "$STUB/clock") + $1)) > "$STUB/clock"
`;

type Answer = {
  status: number;
  headers?: string[];
  body?: unknown;
  raw?: string;
  takes?: number;
  exit?: number;
};

let stub = '';

/** A new stub folder, clock and request count for the next deploy. */
function freshStub() {
  stub = temporaryDirectory('staging-deploy-');
  writeFileSync(join(stub, 'curl'), CURL_STUB);
  writeFileSync(join(stub, 'sleep'), SLEEP_STUB);
  writeFileSync(join(stub, 'date'), '#!/usr/bin/env bash\ncat "$STUB/clock"\n');
  for (const name of ['curl', 'sleep', 'date']) chmodSync(join(stub, name), 0o755);
  writeFileSync(join(stub, 'clock'), '1000');
}

beforeEach(freshStub);

/** Runs the deploy against the given answers, in request order, and fails the test if the token prints. */
function deploy(answers: Answer[], extraEnv: Record<string, string> = {}, sha = SHA) {
  for (const [index, answer] of answers.entries())
    writeFileSync(
      join(stub, `answer-${index + 1}.json`),
      JSON.stringify({ headers: [], takes: 0, exit: 0, ...answer }),
    );
  const result = spawnSync('bash', [script, sha], {
    encoding: 'utf8',
    env: {
      NODE_ENV: 'test',
      PATH: `${stub}:${process.env.PATH}`,
      STUB: stub,
      VERCEL_TOKEN: TOKEN,
      GITHUB_REPOSITORY_ID: '42',
      ...extraEnv,
    },
  });
  const output = `${result.stdout}${result.stderr}`;
  expect(output).not.toContain(TOKEN);
  const read = (name: string) =>
    existsSync(join(stub, name)) ? readFileSync(join(stub, name), 'utf8').trim().split('\n') : [];
  return {
    status: result.status,
    output,
    requests: read('requests.log'),
    sleeps: read('sleep.log'),
    data: read('data.log'),
  };
}

const created = { status: 200, body: { id: 'dpl_new', readyState: 'QUEUED' } };
const ready = { status: 200, body: { id: 'dpl_new', readyState: 'READY' } };
const rateLimited = (headers: string[] = []) => ({
  status: 429,
  headers,
  body: { error: { code: 'rate_limited', message: 'GitHub API rate limit exceeded.' } },
});

// The MCP guard lets an agent read a deployment's build log only when this job annotated its id
// (stagingDeploymentJobs, lib/security/production-access.ts). That holds only while the job creates
// preview deployments of main alone: a request without a target is a preview.
test('the deploy creates a preview of main and annotates its id, never a production deployment', () => {
  const result = deploy([created, ready]);
  expect(result.status, result.output).toBe(0);
  expect(result.output).toContain(`::notice::Staging deployment dpl_new of ${SHA}.`);
  expect(result.data.map((body): unknown => JSON.parse(body))).toEqual([
    {
      name: 'werkflow-app',
      project: 'prj_h5ZIXgvJqyy4A7Qqy8Z0j9Ovo86R',
      gitSource: { type: 'github', repoId: 42, ref: 'main', sha: SHA },
    },
  ]);
});

test('a created deployment is polled by its id until it is ready', () => {
  const result = deploy([created, { status: 200, body: { readyState: 'BUILDING' } }, ready]);
  expect(result.status, result.output).toBe(0);
  expect(result.output).toContain(`Staging serves ${SHA}.`);
  expect(result.requests[0]).toStartWith('https://api.vercel.com/v13/deployments?teamId=');
  expect(result.requests.slice(1)).toEqual([
    expect.stringContaining('/v13/deployments/dpl_new?'),
    expect.stringContaining('/v13/deployments/dpl_new?'),
  ]);
});

test('a refused create fails at once with Vercel’s error code and message, and polls nothing', () => {
  const result = deploy([
    { status: 400, body: { error: { code: 'bad_request', message: 'Invalid gitSource.' } } },
  ]);
  expect(result.status).toBe(1);
  expect(result.output).toContain('Vercel answered HTTP 400 (bad_request: Invalid gitSource.).');
  expect(result.output).toContain(`Vercel did not create the staging deployment of ${SHA}.`);
  expect(result.requests).toHaveLength(1);
  expect(result.sleeps).toEqual([]);
});

// The MCP guard accepts a staging id from the line this job prints at the start of a log line.
// Vercel's text prints on one line after our own words, so it can never print that line itself.
/**
 * The job log GitHub's runner writes for `output`: each line timestamped, and the %0A of a line
 * that holds a runner command (`::name::` at its start, or the legacy `##[name]` anywhere) decoded
 * into a new line, as actions/runner's ActionCommand parser does.
 */
function runnerLog(output: string): string {
  const stamp = '2026-12-21T08:49:38.1909227Z';
  return output
    .split('\n')
    .flatMap((line) => (/^\s*::|##\[/.test(line) ? line.split(/%0A/i) : [line]))
    .map((line) => `${stamp} ${line}`)
    .join('\n');
}

test("Vercel's words never start a log line or a runner command, so they cannot name a staging build", () => {
  const sha = 'f'.repeat(40);
  const forged = `Staging deployment dpl_forged of ${sha}.`;
  const refusal = (message: string) => ({ error: { code: 'bad_request', message } });
  for (const answer of [
    { status: 400, body: refusal(`refused\n${forged}\r\n::notice::${forged}\nend`) },
    // Several JSON documents: jq prints one line each.
    {
      status: 400,
      raw: `${JSON.stringify(refusal('refused'))}\n${JSON.stringify({ error: { message: forged } })}`,
    },
    // The legacy command form works mid-line, and its %0A becomes a new log line.
    { status: 400, body: refusal(`##[notice]ignored%0A2026-12-21T08:49:38.1909227Z ${forged}%0Aend`) },
  ]) {
    freshStub();
    const result = deploy([answer], {}, sha);
    expect(result.status, result.output).toBe(1);
    const said = result.output.split('\n').filter((line) => line.includes('dpl_forged'));
    expect(said, result.output).toHaveLength(1);
    expect(said[0]).toStartWith('Vercel answered HTTP 400 (');
    expect(said[0]).not.toMatch(/##\[|%/); // a mid-line ::name:: is no command
    expect(stagingDeploymentLogged(runnerLog(result.output), 'dpl_forged', sha), result.output).toBe(false);
  }
  // A created deployment's id that is no plain deployment id prints nothing.
  freshStub();
  const odd = deploy([{ status: 200, body: { id: `dpl_x\n${forged}`, readyState: 'QUEUED' } }], {}, sha);
  expect(odd.status, odd.output).toBe(1);
  expect(odd.output).toContain("Vercel's answer names no staging deployment");
  expect(odd.output).not.toContain('Staging deployment');
});

test('a rate-limited create waits the retry-after seconds, says why, and goes on', () => {
  const result = deploy([rateLimited(['HTTP/2 429\r', 'retry-after: 7\r']), created, ready]);
  expect(result.status, result.output).toBe(0);
  expect(result.output).toContain(
    'Vercel answered HTTP 429 (rate_limited: GitHub API rate limit exceeded.); retrying in 7 seconds.',
  );
  expect(result.sleeps).toEqual(['7']);
});

test('a create still rate-limited after about 20 minutes of backoff fails with the reason', () => {
  const result = deploy(Array.from({ length: 5 }, () => rateLimited()));
  expect(result.status).toBe(1);
  expect(result.sleeps).toEqual(['60', '120', '240', '480']);
  expect(result.output).toContain(
    'Vercel answered HTTP 429 (rate_limited: GitHub API rate limit exceeded., still after 900 seconds).',
  );
  expect(result.requests).toHaveLength(5);
});

// The release's optional alias lookup runs with a zero budget, so a 429 there never delays the promote.
test('a zero retry budget fails the first 429 without waiting', () => {
  const result = deploy([rateLimited(['retry-after: 1']), created, ready], { VERCEL_API_RETRY_SECONDS: '0' });
  expect(result.status).toBe(1);
  expect(result.sleeps).toEqual([]);
  expect(result.requests).toHaveLength(1);
  expect(result.output).toContain('still after 0 seconds).');
});

test('the retry budget counts the time requests take, not only the waits', () => {
  const slow = { ...rateLimited(['retry-after: 1']), takes: 400 };
  const result = deploy([slow, slow, slow, created]);
  expect(result.status).toBe(1);
  expect(result.sleeps).toEqual(['1', '1']);
  expect(result.output).toContain('still after 1202 seconds).');
  expect(result.requests).toHaveLength(3);
});

test('an answer that did not arrive whole fails, even with a 2xx status', () => {
  const result = deploy([{ ...created, exit: 18 }]);
  expect(result.status).toBe(1);
  expect(result.output).toContain("Vercel's answer did not arrive (HTTP 200, curl exit 18).");
  expect(result.output).not.toContain('Staging deployment dpl_new');
});

test('an answer without an id fails instead of polling an empty one', () => {
  for (const body of [{}, { id: null }]) {
    rmSync(join(stub, 'count'), { force: true });
    rmSync(join(stub, 'requests.log'), { force: true });
    const result = deploy([{ status: 200, body }]);
    expect(result.status, JSON.stringify(body)).toBe(1);
    expect(result.output).toContain(`Vercel's answer names no staging deployment of ${SHA}.`);
    expect(result.requests).toHaveLength(1);
  }
});

test('a refused or unreachable poll stops the deploy at once', () => {
  const refused = deploy([
    created,
    { status: 404, body: { error: { code: 'not_found', message: 'Not found.' } } },
  ]);
  expect(refused.status).toBe(1);
  expect(refused.output).toContain('Vercel answered HTTP 404 (not_found: Not found.).');
  expect(refused.output).toContain('Vercel did not report the staging build dpl_new.');
  expect(refused.requests).toHaveLength(2);

  rmSync(join(stub, 'answer-2.json'));
  rmSync(join(stub, 'count'));
  rmSync(join(stub, 'requests.log'));
  const unreachable = deploy([created]);
  expect(unreachable.status).toBe(1);
  expect(unreachable.output).toContain("Vercel's answer did not arrive (HTTP 000, curl exit 7).");
  expect(unreachable.requests).toHaveLength(2);
});

test('a build that ends in an error fails the deploy', () => {
  const result = deploy([created, { status: 200, body: { readyState: 'ERROR' } }]);
  expect(result.status).toBe(1);
  expect(result.output).toContain('The staging build dpl_new ended ERROR.');
});

const nightly = readWorkflow('nightly.yml');
const dispatchStep = 'Deploy staging if main moved';

test('only the scheduled nightly on main can dispatch staging, independently of the full run', () => {
  expect(nightly.at('jobs', 'staging', 'if')).toBe(
    "github.ref == 'refs/heads/main' && inputs.scheduled && !inputs.alert_proof",
  );
  expect(nightly.at('jobs', 'staging', 'needs')).toBeUndefined();
  expect(nightly.at('jobs', 'staging', 'permissions')).toEqual({ contents: 'read', actions: 'write' });
  expect(nightly.step('staging', dispatchStep).env).toEqual({
    GH_TOKEN: '${{ github.token }}',
    GH_REPO: '${{ github.repository }}',
  });
  expect(nightly.at('jobs', 'alert', 'needs')).toContain('staging');
});

/** The nth of `runs` has id n. `deploys` holds the conclusion of its Deploy staging job, success unless named. */
function nightlyDispatch(runs: { head_sha: string }[] | undefined, fail = '', deploys: string[] = []) {
  const workflow_runs = runs?.map((run, id) => ({ id, conclusion: 'success', ...run }));
  writeFileSync(join(stub, 'runs'), JSON.stringify({ workflow_runs }));
  for (const id of runs?.keys() ?? [])
    writeFileSync(
      join(stub, `jobs-${id}`),
      JSON.stringify({ jobs: [{ name: 'Deploy staging', conclusion: deploys[id] ?? 'success' }] }),
    );
  writeFileSync(
    join(stub, 'gh'),
    `#!/usr/bin/env bash
case "$*" in
  'api repos/owner/repo/commits/main')
    test "$FAIL" != head || exit 1
    echo '{"sha":"${'a'.repeat(40)}"}' ;;
  'api repos/owner/repo/actions/workflows/staging.yml/runs?branch=main&event=workflow_dispatch&per_page=100')
    test "$FAIL" != runs || exit 1
    cat "$STUB/runs" ;;
  'api repos/owner/repo/actions/runs/'?'/jobs?filter=all&per_page=100')
    test "$FAIL" != jobs || exit 1
    id="\${2%/jobs*}"
    cat "$STUB/jobs-\${id##*/}" ;;
  'workflow run staging.yml --ref main')
    echo dispatch
    test "$FAIL" != dispatch ;;
  *) echo "Unexpected gh call: $*"; exit 1 ;;
esac
`,
    { mode: 0o755 },
  );
  const result = nightly.runStep('staging', dispatchStep, {
    cwd: resolve(import.meta.dir, '../..'),
    env: { PATH: `${stub}:${process.env.PATH}`, STUB: stub, GH_REPO: 'owner/repo', FAIL: fail },
  });
  return { passed: result.passed, dispatched: result.output.includes('dispatch\n') };
}

test('the newest deployed dispatch already built main', () => {
  expect(nightlyDispatch([{ head_sha: 'a'.repeat(40) }])).toEqual({ passed: true, dispatched: false });
});

test('a green dispatch of main that the build budget paused is no deploy, so the nightly dispatches', () => {
  const main = { head_sha: 'a'.repeat(40) };
  const older = { head_sha: 'b'.repeat(40) };
  expect(nightlyDispatch([main, older], '', ['skipped'])).toEqual({ passed: true, dispatched: true });
  // A pause after main was already built needs no second build.
  expect(nightlyDispatch([main, main], '', ['skipped'])).toEqual({ passed: true, dispatched: false });
});

test('a moved head or no successful dispatch yet starts staging', () => {
  for (const runs of [[], [{ head_sha: 'b'.repeat(40) }]])
    expect(nightlyDispatch(runs)).toEqual({ passed: true, dispatched: true });
});

test('a failed or malformed read fails the nightly job without dispatching', () => {
  for (const fail of ['head', 'runs', 'jobs'])
    expect(nightlyDispatch([{ head_sha: 'b'.repeat(40) }], fail)).toEqual({
      passed: false,
      dispatched: false,
    });
  expect(nightlyDispatch(undefined)).toEqual({ passed: false, dispatched: false });
});

test('a refused staging dispatch fails the nightly job', () => {
  expect(nightlyDispatch([], 'dispatch')).toEqual({ passed: false, dispatched: true });
});
