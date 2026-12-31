// Rule test: staging.yml builds the app only while Vercel's monthly credit pays for it
// (docs/technical/environments.md#vercel). A pause skips the deploy and the phone updates, touches
// no deploy alert, and is no failure. Unreadable charges stop a dispatch by hand, never the nightly
// or a production fix. The log holds the verdict only. Every amount is invented.
// check:changed scans .github/scripts/** lib/{supabase,testing/ci}/** scripts/ci/**
import { beforeAll, beforeEach, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { readWorkflow } from './ci-workflow';
import { temporaryDirectory } from './temporary-directory';

const staging = readWorkflow('staging.yml');
const DECIDE = 'Decide whether staging builds';
const TOKEN = 'token-that-must-never-print';
const PRIVATE = 'private-answer';
const DAY = 86_400;
const START = Date.parse('2027-01-05T08:00:00Z') / 1000;
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

// Answers like curl with --output and --write-out. A missing answer is an HTTP 503 with a private body.
const CURL_STUB = `#!/usr/bin/env bash
output=
previous=
for argument in "$@"; do
  if test "$previous" = --output; then output="$argument"; fi
  if test "$previous" = --dump-header; then : > "$argument"; fi
  previous="$argument"
done
echo "\${!#}" >> "$STUB/requests.log"
case "\${!#}" in
  https://api.vercel.com/v6/deployments\\?*) answer=deployments ;;
  https://api.vercel.com/v1/billing/charges\\?*) answer=charges ;;
  *) exit 7 ;;
esac
if test -f "$STUB/$answer"; then
  cp "$STUB/$answer" "$output"
  printf 200
else
  echo '{"error":{"code":"unavailable","message":"${PRIVATE}"}}' > "$output"
  printf 503
fi
`;

let checkout = '';
let stub = '';

/** The job's own sparse checkout, so a file or package it lacks fails here. */
beforeAll(() => {
  checkout = join(temporaryDirectory('staging-budget-'), 'checkout');
  const sparse = staging.text('jobs', 'budget', 'steps', 0, 'with', 'sparse-checkout').trim().split('\n');
  for (const path of [...sparse, 'package.json', 'tsconfig.json', 'bunfig.toml'])
    cpSync(resolve(import.meta.dir, '../..', path), join(checkout, path), { recursive: true });
});

beforeEach(() => {
  stub = temporaryDirectory('staging-budget-stub-');
  mkdirSync(join(stub, 'bin'));
  writeFileSync(join(stub, 'bin/curl'), CURL_STUB, { mode: 0o755 });
  writeFileSync(join(stub, 'bin/date'), '#!/usr/bin/env bash\necho "$NOW"\n', { mode: 0o755 });
});

/** Vercel's answers after ten days of the period that cost `perDay` in builds, two builds each. */
function answerCharges(perDay: number) {
  const rows = Array.from({ length: 10 }, (_, day) => ({
    ChargeCategory: 'Usage',
    ChargePeriodStart: iso(START + day * DAY),
    ChargePeriodEnd: iso(START + (day + 1) * DAY),
    BillingPeriodStart: iso(START),
    BillingPeriodEnd: '2027-02-05T08:00:00.000Z',
    ServiceName: 'Build CPU Minutes',
    EffectiveCost: perDay,
    Tags: { ProjectId: 'prj_h5ZIXgvJqyy4A7Qqy8Z0j9Ovo86R', ProjectName: PRIVATE },
  }));
  writeFileSync(join(stub, 'charges'), rows.map((row) => `${JSON.stringify(row)}\n`).join(''));
  const deployments = Array.from({ length: 18 }, (_, build) => ({
    uid: PRIVATE,
    created: (START + 10 * DAY - (build + 0.5) * (DAY / 2)) * 1000,
  }));
  writeFileSync(join(stub, 'deployments'), JSON.stringify({ deployments }, null, 2));
}

function decide(options: { now?: number; nightly?: boolean; broken?: boolean; path?: string } = {}) {
  const { now = START + 10 * DAY + 3600, nightly = false, broken = false, path = process.env.PATH } = options;
  const output = join(stub, 'output');
  const run = staging.runStep('budget', DECIDE, {
    cwd: checkout,
    env: {
      PATH: `${join(stub, 'bin')}:${path}`,
      STUB: stub,
      NOW: String(now),
      GITHUB_OUTPUT: output,
      VERCEL_TOKEN: TOKEN,
      NIGHTLY: String(nightly),
      PRODUCTION_BROKEN: String(broken),
    },
  });
  expect(run.passed, run.output).toBe(true);
  expect(run.output).not.toContain(TOKEN);
  expect(run.output).not.toContain(PRIVATE);
  const requests = join(stub, 'requests.log');
  return {
    log: run.output,
    outputs: readFileSync(output, 'utf8'),
    requests: existsSync(requests) ? readFileSync(requests, 'utf8').trim().split('\n') : [],
  };
}

test('within budget staging builds, and the log says no more than that', () => {
  answerCharges(0.4);
  const { log, outputs, requests } = decide();
  expect(outputs).toBe('build=true\ncharges=read\n');
  expect(log).toBe('Within budget.\n');
  // The smallest ranges that hold a whole period and the averages' builds.
  const now = START + 10 * DAY + 3600;
  const second = (time: number) => iso(time).replace('.000Z', 'Z');
  expect(requests).toEqual([
    expect.stringMatching(new RegExp(`&state=READY,ERROR&limit=100&since=${(now - 9 * DAY) * 1000}$`)),
    expect.stringMatching(new RegExp(`&from=${second(now - 32 * DAY)}&to=${second(now + DAY)}$`)),
  ]);
  expect(existsSync(join(checkout, 'node_modules'))).toBe(false);
});

test('over budget staging pauses, also for the nightly, with a notice in the run', () => {
  answerCharges(0.9);
  for (const nightly of [true, false]) {
    const { log, outputs } = decide({ nightly });
    expect(outputs).toEndWith('build=false\ncharges=read\n');
    expect(log).toStartWith('::notice title=Staging is paused::Over budget.');
    expect(log).not.toMatch(/\d/);
  }
});

test('unreadable charges stop a dispatch by hand and let the nightly build', () => {
  const unreadable = (nightly: boolean) => {
    const { log, outputs } = decide({ nightly });
    expect(outputs).toEndWith(`build=${nightly}\ncharges=unreadable\n`);
    expect(log).toMatch(/^::warning title=Staging build budget::Vercel's charges could not be read[^\n]*\n$/);
  };
  unreadable(true);
  unreadable(false);
  // No charges, no list of builds, and an answer of another shape.
  answerCharges(0.4);
  writeFileSync(join(stub, 'charges'), '');
  unreadable(false);
  writeFileSync(join(stub, 'charges'), `{"message":"${PRIVATE}"}\n`);
  unreadable(false);
  answerCharges(0.4);
  for (const answer of ['', '[']) {
    writeFileSync(join(stub, 'deployments'), answer);
    unreadable(false);
  }
});

test('a runner without Bun counts as unreadable, so the nightly still builds', () => {
  answerCharges(0.4);
  const tools = join(stub, 'tools');
  mkdirSync(tools);
  for (const tool of ['bash', 'dirname', 'jq', 'mktemp', 'cat', 'cp', 'rm']) {
    const found = Bun.which(tool);
    if (!found) throw new Error(`This machine has no ${tool}.`);
    writeFileSync(join(tools, tool), `#!${Bun.which('bash')}\nexec '${found}' "$@"\n`, { mode: 0o755 });
  }
  expect(decide({ nightly: true, path: tools }).outputs).toBe('build=true\ncharges=unreadable\n');
});

test('before 5 January 2027, 08:00 UTC, every build passes unread, and the check starts then', () => {
  const before = decide({ now: START - 1 });
  expect(before.outputs).toBe('build=true\ncharges=unchecked\n');
  expect(before.requests).toEqual([]);
  expect(decide({ now: START }).outputs).toEndWith('build=false\ncharges=unreadable\n');
});

test('a build while production is broken goes ahead over budget and unread', () => {
  answerCharges(9);
  const { outputs, requests } = decide({ broken: true });
  expect(outputs).toBe('build=true\ncharges=unchecked\n');
  expect(requests).toEqual([]);
});

test('the dispatch names a broken production, and only the nightly’s own token counts as the nightly', () => {
  expect(staging.at('on', 'workflow_dispatch', 'inputs', 'production_broken')).toMatchObject({
    type: 'boolean',
    default: false,
  });
  expect(staging.step('budget', DECIDE).env).toEqual({
    VERCEL_TOKEN: '${{ secrets.VERCEL_TOKEN }}',
    NIGHTLY: "${{ github.triggering_actor == 'github-actions[bot]' }}",
    PRODUCTION_BROKEN: '${{ inputs.production_broken }}',
  });
});

test('only a build the budget allows deploys', () => {
  expect(staging.at('jobs', 'budget', 'if')).toBe("github.event_name == 'workflow_dispatch'");
  expect(staging.at('jobs', 'budget', 'needs')).toBe('migrate');
  expect(staging.at('jobs', 'budget', 'outputs')).toEqual({
    build: '${{ steps.decide.outputs.build }}',
    charges: '${{ steps.decide.outputs.charges }}',
  });
  expect(staging.at('jobs', 'deploy', 'needs')).toEqual(['migrate', 'budget']);
  expect(staging.at('jobs', 'deploy', 'if')).toBe("needs.budget.outputs.build == 'true'");
});

test('unreadable charges have their own alert, which a pause closes and an unchecked build leaves alone', () => {
  const report = staging.step('alert', 'Report unreadable build charges');
  expect(report.if).toBe(
    "${{ !cancelled() && needs.budget.result != 'skipped' && needs.budget.outputs.charges != 'unchecked' }}",
  );
  expect(report.env).toMatchObject({
    TITLE: 'CI alert: staging build budget',
    RESULTS: "${{ needs.budget.outputs.charges == 'read' && 'success' || 'failure' }}",
  });
  expect(report.run).toBe('bash .github/scripts/alert-issue.sh run "$TITLE" "$RESULTS"');
});

type DeployJob = { conclusion: string | null; status: string };

/** Runs staging-deployed.sh against GitHub's answers: each run's Deploy staging job, one per attempt. */
function deployed(runs: { sha: string; job?: DeployJob | DeployJob[] }[], jobs?: unknown) {
  writeFileSync(
    join(stub, 'runs.json'),
    JSON.stringify({ workflow_runs: runs.map(({ sha }, id) => ({ id, head_sha: sha })) }),
  );
  for (const [id, { job }] of runs.entries())
    writeFileSync(
      join(stub, `jobs-${id}.json`),
      JSON.stringify(
        jobs ?? {
          jobs: [
            { name: 'Migrate staging', status: 'completed', conclusion: 'success' },
            ...[job ?? []].flat().map((attempt) => ({ name: 'Deploy staging', ...attempt })),
          ],
        },
      ),
    );
  writeFileSync(
    join(stub, 'bin/gh'),
    `#!/usr/bin/env bash
case "$2" in
  */workflows/staging.yml/runs\\?branch=main\\&event=workflow_dispatch\\&per_page=100) cat "$STUB/runs.json" ;;
  */runs/*/jobs\\?filter=all\\&per_page=100) id="\${2%/jobs*}"; cat "$STUB/jobs-\${id##*/}.json" ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o755 },
  );
  const run = spawnSync('bash', [resolve(import.meta.dir, '../../.github/scripts/staging-deployed.sh')], {
    encoding: 'utf8',
    env: {
      NODE_ENV: 'test',
      PATH: `${join(stub, 'bin')}:${dirname(process.execPath)}:${process.env.PATH}`,
      STUB: stub,
    },
  });
  return { passed: run.status === 0, commit: run.stdout.trim(), said: run.stderr };
}

test('the deployed commit is the newest whose Deploy staging succeeded, and a newer pause is named', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((letter) => letter.repeat(40));
  if (!a || !b || !c) throw new Error('three commits');
  const success = { conclusion: 'success', status: 'completed' };
  const paused = { conclusion: 'skipped', status: 'completed' };
  expect(
    deployed([
      { sha: a, job: success },
      { sha: b, job: success },
    ]),
  ).toEqual({ passed: true, commit: a, said: '' });
  const later = deployed([
    { sha: a, job: { conclusion: null, status: 'in_progress' } },
    { sha: b, job: paused },
    { sha: c, job: success },
  ]);
  expect(later.commit).toBe(c);
  expect(later.said).toContain('/runs/0: Deploy staging is in_progress.');
  expect(later.said).toContain('/runs/1: Deploy staging is skipped.');
  expect(deployed([{ sha: a }, { sha: b, job: paused }]).commit).toBe('none');
  expect(deployed([]).commit).toBe('none');
  // A rerun that paused leaves the first attempt's deploy in place.
  expect(deployed([{ sha: a, job: [paused, success] }])).toEqual({ passed: true, commit: a, said: '' });
  // An answer of another shape proves no deploy and no lack of one.
  expect(deployed([{ sha: a, job: success }], { message: 'x' })).toMatchObject({ passed: false, commit: '' });
  expect(deployed([{ sha: 'main', job: success }])).toMatchObject({ passed: false, commit: '' });
});
