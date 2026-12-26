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
  'sql',
  'components',
  'invoices',
  'android',
  'ios',
  'browser',
  'check',
] as const;
export type CiJob = (typeof CI_JOBS)[number];

/**
 * The jobs that build the phone app and drive it on a device, with the step each records. They need
 * hardware GitHub's own runners of this public repository give them: KVM, and macOS with Xcode.
 */
export const DEVICE_STEPS = { android: 'step:android-app', ios: 'step:ios-app' } as const;
export type DeviceJob = keyof typeof DEVICE_STEPS;
export const isDeviceJob = (job: CiJob): job is DeviceJob => Object.hasOwn(DEVICE_STEPS, job);

/**
 * The environment steps of scripts/ci/prepare.ts, which a job takes before its body: the
 * composites of .github/actions call them.
 * - `install`: the pinned Bun and Node, and the locked dependencies.
 * - `siblings`: the sibling clones beside the checkout that docs:check reads.
 * - `approval`: the owner's `approved: list growth` label of the pull requests whose growth the run tests.
 * - `stack-ports`: no new connection takes a port of the stack, a minute before it starts.
 * - `stack-environment`: the stack's environment file, starting the stack only when it is missing.
 * - `stack`: a fresh stack with every committed migration, published on loopback only.
 * - `env`: .env.local pointed at the stack.
 * - `playwright`, `playwright-packages`: the host Chromium, then its missing system packages.
 */
export const PREPARE_STEPS = [
  'install',
  'siblings',
  'approval',
  'stack-ports',
  'stack-environment',
  'stack',
  'env',
  'playwright',
  'playwright-packages',
] as const;
export type PrepareStep = (typeof PREPARE_STEPS)[number];

/** The tools CI pins: scripts/ci/prepare.ts refuses others, and the actions' versions and cache keys name the same. */
export const CI_TOOLS = { bun: '1.4.4', nodeMajor: 22, supabaseCli: '2.121.0' } as const;

type CiJobSpec = {
  /** The job's name in ci.yml; a browser shard's name adds its number. */
  name: string;
  needs: readonly CiJob[];
  events: readonly CiEvent[];
  /** The steps of scripts/ci/prepare.ts the job takes before its body, in order. */
  prepare: readonly PrepareStep[];
  /** Its whole time, setup included, as ci.yml's `timeout-minutes`. */
  timeoutMinutes: number;
  /** Whether it reads GitHub with the run's token (GH_TOKEN): the queue's runs, open PRs' migrations, labels, a PR's body. */
  githubToken: boolean;
};

/** Owner decision D1 (werk-flow/werkflow-planning#503): browser groups run once per PR, in the integration run. */
const AFTER_REVIEW: readonly CiEvent[] = ['integration', 'main', 'full'];
/**
 * The device jobs run once per landing too, and never in a full run: release.yml ships only after a
 * green one, and the phone must not hold back a web release. nightly.yml runs them on main instead.
 */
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
  // Alone on its runner: beside the unit suite it held the build back until Fast took 14 minutes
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
    prepare: ['install', 'siblings', 'approval', 'stack-ports', 'stack-environment'],
    timeoutMinutes: 30,
    githubToken: true,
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
  // The phone app as a Release build, driven on an emulator and a simulator (mobile.yml runs the same
  // toolchain action and script nightly).
  android: {
    name: 'Android app',
    needs: ['plan'],
    events: LANDING,
    prepare: ['install'],
    timeoutMinutes: 45,
    githubToken: false,
  },
  ios: {
    name: 'iOS app',
    needs: ['plan'],
    events: LANDING,
    prepare: ['install'],
    timeoutMinutes: 60,
    githubToken: false,
  },
  // A shard serves the fast job's build, so it needs that job instead of polling for it. A run whose
  // lint failed cannot land, so it starts no shard either.
  browser: {
    name: 'Browser',
    needs: ['plan', 'lint', 'fast'],
    events: AFTER_REVIEW,
    prepare: ['install', 'stack-ports', 'stack', 'env', 'playwright', 'playwright-packages'],
    timeoutMinutes: 45,
    githubToken: false,
  },
  check: {
    name: 'Check',
    needs: ['plan', 'lint', 'fast', 'sql', 'components', 'invoices', 'android', 'ios', 'browser'],
    events: CI_EVENTS,
    prepare: ['install'],
    timeoutMinutes: 10,
    githubToken: true,
  },
};
