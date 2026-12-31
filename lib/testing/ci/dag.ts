import { FLOW_PARTS } from '../../../apps/mobile/e2e/flow-parts';

// The CI pipeline as data: its jobs, what each needs, which events run it, the environment it takes
// and how long it may run (docs/technical/testing.md, "CI"). scripts/ci/job.ts runs each job's body
// and scripts/ci/prepare.ts its environment; .github/workflows/ci.yml schedules the jobs by this table,
// and dag.test.ts keeps ci.yml and its actions in step with it.

/**
 * - `pr`: a pull request's own run, draft or ready: the fast tier.
 * - `integration`: the landing candidate, a merge-queue entry.
 * - `main`: a push to `main`.
 * - `full`: every browser group: the nightly run, main's full run, the release gate.
 */
export const CI_EVENTS = ['pr', 'integration', 'main', 'full'] as const;
export type CiEvent = (typeof CI_EVENTS)[number];

export const CI_JOBS = [
  'plan',
  'lint',
  'fast',
  'build',
  'sql',
  'components',
  'invoices',
  'android',
  'browser',
  'check',
] as const;
export type CiJob = (typeof CI_JOBS)[number];

export const ANDROID_STEP = 'step:android-app';
export const ANDROID_SHARDS = FLOW_PARTS.map((shard) => ({ shard, groups: ANDROID_STEP }));

/**
 * The environment steps of scripts/ci/prepare.ts, which a job takes before its body: the
 * composites of .github/actions call them.
 * - `install`: the pinned Bun and Node, and the locked dependencies.
 * - `siblings`: the sibling clones beside the checkout that docs:check reads.
 * - `stack-ports`: no new connection takes a port of the stack, a minute before it starts.
 * - `stack-environment`: the stack's environment file, starting the stack only when it is missing.
 * - `stack`: a fresh stack with every committed migration, published on loopback only.
 * - `env`: .env.local pointed at the stack.
 * - `playwright`, `playwright-packages`: the host Chromium, then its missing system packages.
 */
export const PREPARE_STEPS = [
  'install',
  'siblings',
  'stack-ports',
  'stack-environment',
  'stack',
  'env',
  'playwright',
  'playwright-packages',
] as const;
export type PrepareStep = (typeof PREPARE_STEPS)[number];

/** The tools CI pins: scripts/ci/prepare.ts refuses others, and the actions' versions and cache keys name the same. */
export const CI_TOOLS = { bun: '1.4.4', nodeMajor: 22, supabaseCli: '2.122.1' } as const;

type CiJobSpec = {
  /** The job's name in ci.yml; a shard's name adds its number. */
  name: string;
  needs: readonly CiJob[];
  events: readonly CiEvent[];
  /** The steps of scripts/ci/prepare.ts the job takes before its body, in order. */
  prepare: readonly PrepareStep[];
  /** Its whole time, setup included, as ci.yml's `timeout-minutes`. */
  timeoutMinutes: number;
  /** Whether it reads GitHub with the run's token (GH_TOKEN): the queue's runs, open PRs' migrations, a PR's body. */
  githubToken: boolean;
};

/** Owner decision D1 (werk-flow/werkflow-planning#503): browser groups run once per PR, in the integration run. */
const AFTER_REVIEW: readonly CiEvent[] = ['integration', 'main', 'full'];
// The web release waits for a full run, so Android stays out of it. The nightly tests both phones separately.
const LANDING: readonly CiEvent[] = ['integration', 'main'];

export const CI_DAG: Readonly<Record<CiJob, CiJobSpec>> = {
  plan: {
    name: 'Plan',
    needs: [],
    events: CI_EVENTS,
    prepare: ['install'],
    timeoutMinutes: 10,
    githubToken: true,
  },
  // Alone on its runner: beside the unit suite it stretched Fast to 14 minutes
  // (werk-flow/werkflow-planning#1228).
  lint: {
    name: 'Lint',
    needs: ['plan'],
    events: CI_EVENTS,
    prepare: ['install'],
    timeoutMinutes: 20,
    githubToken: false,
  },
  fast: {
    name: 'Fast',
    needs: ['plan'],
    events: CI_EVENTS,
    prepare: ['install', 'siblings'],
    timeoutMinutes: 30,
    githubToken: true,
  },
  // The run's one production build. It waits for no gate, so the browser shards start minutes sooner
  // (werk-flow/werkflow-planning#1564, a trial).
  build: {
    name: 'Build',
    needs: ['plan'],
    events: CI_EVENTS,
    prepare: ['install', 'stack-ports', 'stack-environment'],
    timeoutMinutes: 20,
    githubToken: false,
  },
  sql: {
    name: 'SQL',
    needs: ['plan'],
    events: CI_EVENTS,
    prepare: ['install', 'stack-ports', 'stack', 'env'],
    timeoutMinutes: 20,
    githubToken: false,
  },
  components: {
    name: 'Component contracts',
    needs: ['plan'],
    events: AFTER_REVIEW,
    prepare: ['install', 'playwright', 'playwright-packages'],
    timeoutMinutes: 20,
    githubToken: false,
  },
  // The reference invoices through Mustang and veraPDF, when the plan selects them. Every tool is
  // pinned by checksum or digest.
  invoices: {
    name: 'E-invoices',
    needs: ['plan'],
    events: CI_EVENTS,
    prepare: ['install'],
    timeoutMinutes: 20,
    githubToken: false,
  },
  android: {
    name: 'Android app',
    needs: ['plan'],
    events: LANDING,
    prepare: ['install'],
    timeoutMinutes: 45,
    githubToken: false,
  },
  // A shard serves the build job's build, so it needs that job instead of polling for it. It doesn't
  // wait for Lint or Fast: a failure there cancels the queue's run (ci.yml's stop jobs).
  browser: {
    name: 'Browser',
    needs: ['plan', 'build'],
    events: AFTER_REVIEW,
    prepare: ['install', 'stack-ports', 'stack', 'env', 'playwright', 'playwright-packages'],
    timeoutMinutes: 45,
    githubToken: false,
  },
  check: {
    name: 'Check',
    needs: ['plan', 'lint', 'fast', 'build', 'sql', 'components', 'invoices', 'android', 'browser'],
    events: CI_EVENTS,
    prepare: ['install'],
    timeoutMinutes: 10,
    githubToken: true,
  },
};
