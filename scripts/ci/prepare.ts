import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CI_TOOLS, PREPARE_STEPS, type PrepareStep } from '../../lib/testing/ci/dag';
import type { Binding } from '../../lib/testing/ci/list-growth-approval';

// The environment a CI job takes before its body (lib/testing/ci/dag.ts names each job's steps). The
// composites of .github/actions call one step at a time between GitHub's caches.
// It acts on the checkout in the current directory, and imports nothing outside Node's modules and
// lib/testing/ci/dag.ts but erased types, so `install` runs before the dependencies exist.
// Usage: bun scripts/ci/prepare.ts <install|siblings|approval|stack-ports|stack-environment|stack|env|playwright|playwright-packages>
// It reads plain environment variables only:
//   GITHUB_ENV     A file. A step that sets a variable for the job body appends `KEY=value` to it.
//                  Without it, nothing is passed on.
//   GITHUB_OUTPUT  playwright: `missing` and `key` of Chromium's system packages, for the cache.
//   CI_EVENT, CI_PRS, GITHUB_REPOSITORY  approval (scripts/ci/job.ts names them).
//   SIBLING_REPOSITORIES_TOKEN  siblings: reads the private werkflow-business. Without it the clone
//                  is left out and docs:check says so. Only the clone sees it, never the job body.
//   MISSING, DEBS  playwright-packages: the packages `playwright` found missing,
//                  and the folder of their cached .deb files.

const PROJECT_LABEL = 'com.supabase.cli.project=werkflow-app';
const STACK_NETWORK = 'supabase_network_werkflow-app';
/** The stack's ports, 54321 to 54327, must sit outside the range outgoing connections take. */
const STACK_PORTS = { low: 54321, high: 54327 };
const STACK_ENVIRONMENT = '.env.local-stack-backup';
const SIBLINGS = { website: 'werkflow-website', business: 'werkflow-business' } as const;
const actions = process.env.GITHUB_ACTIONS === 'true';
const checkout = process.cwd();

function fail(message: string): never {
  console.error(`::error title=Prepare::${message}`);
  process.exit(1);
}

/** Runs a command in `cwd`, the checkout by default, with its output shown; a failure ends the step. */
function sh(
  command: string,
  args: readonly string[],
  env: Readonly<Record<string, string>> = {},
  cwd = checkout,
): void {
  const ran = spawnSync(command, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
  if (ran.status !== 0)
    fail(`${command} ${args.join(' ')} ended with ${ran.error?.message ?? ran.signal ?? ran.status}.`);
}

/** A command's trimmed output, or undefined when it failed. */
function read(command: string, args: readonly string[]): string | undefined {
  const ran = spawnSync(command, args, {
    cwd: checkout,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return ran.status === 0 ? ran.stdout.trim() : undefined;
}

/** Passes a variable to the job body. */
function exportVariable(name: string, value: string): void {
  if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `${name}=${value}\n`);
}

function install(): void {
  if (Bun.version !== CI_TOOLS.bun) fail(`Bun ${Bun.version} runs here; CI pins ${CI_TOOLS.bun}.`);
  const node = read('node', ['--version']);
  if (!node?.startsWith(`v${CI_TOOLS.nodeMajor}.`))
    fail(`Node ${node ?? 'is missing'} runs here; CI pins Node ${CI_TOOLS.nodeMajor}.`);
  sh(process.execPath, ['install', '--frozen-lockfile']);
}

/** The clones docs:check reads beside the checkout (docs/README.md, "Sibling repositories"). */
function siblings(): void {
  const parent = resolve(checkout, '..');
  // ci.yml clones them first with an inline step, so the tested commit's steps never hold the token:
  // each clone in place is kept, each missing one made. git runs beside the checkout, never in it, so no configuration of
  // the tested checkout reaches the process that holds the token.
  if (!existsSync(join(parent, SIBLINGS.website)))
    sh(
      'git',
      [
        'clone',
        '--quiet',
        '--depth',
        '1',
        `https://github.com/werk-flow/${SIBLINGS.website}`,
        join(parent, SIBLINGS.website),
      ],
      {},
      parent,
    );
  if (existsSync(join(parent, SIBLINGS.business))) return;
  const token = process.env.SIBLING_REPOSITORIES_TOKEN;
  if (!token) {
    console.info(
      '::warning::SIBLING_REPOSITORIES_TOKEN is not set, so docs:check cannot read the private werkflow-business clone.',
    );
    exportVariable('WERKFLOW_UNREADABLE_SIBLINGS', SIBLINGS.business);
    return;
  }
  // The token reaches git as configuration from the environment: not in the arguments, and not in the
  // clone's .git/config, which the job body could read.
  const header = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`;
  sh(
    'git',
    [
      'clone',
      '--quiet',
      '--depth',
      '1',
      `https://github.com/werk-flow/${SIBLINGS.business}`,
      join(parent, SIBLINGS.business),
    ],
    {
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: header,
    },
    parent,
  );
}

/**
 * The owner's approval for shrink-only lists to grow (docs/technical/testing.md, "Grow a shrink-only
 * list"), read now, so a rerun after a label change sees it. Each list names the label its growth
 * needs (`approval` in lib/testing/publication/shrink-only-lists.ts): `approved: list growth`, or
 * `approved: context growth` for the agent context budget. A run is approved when its growth carries
 * every label it needs. A pull request run takes its own PR's labels; a PR with a growth label is
 * measured against the merge base with origin/main, the gate's base. An integration run tests main
 * plus every PR it serves, and the gate measures their growth from main, so an approval may cover
 * only its own PR: the run is approved only when every commit above that merge base that grows a
 * list against its parent belongs to a PR with the labels its growth needs. A commit grows a list
 * as the gate counts growth, except that a list its parent lacks counts each entry as added, and a
 * list it removes counts as growth too: a rename is a delete plus an add, so moving a list aside or
 * back is growth. A list that merge base lacks is new, as the gate counts it, so no commit grows it.
 * A commit that only shrinks a list, or edits its file elsewhere, needs no approval. GitHub's
 * records name each growing commit's PR (lib/testing/ci/list-growth-approval.ts); a growing commit
 * they do not bind keeps the gate strict unless main has taken it since the checkout, and an
 * unreadable answer fails the step.
 */
async function approval(): Promise<void> {
  const event = process.env.CI_EVENT;
  if (event !== 'pr' && event !== 'integration') return;
  const repository = process.env.GITHUB_REPOSITORY;
  if (!repository || !/^[^/\s]+\/[^/\s]+$/.test(repository))
    fail('The approval needs GITHUB_REPOSITORY as owner/name.');
  // After `install`: the parser needs the dependencies.
  const {
    approvalLabel,
    committedFileText,
    GROWTH_APPROVAL_LABELS,
    listEntries,
    renamedFiles,
    SHRINK_ONLY_LISTS,
    shrinkOnlyProblems,
    touchesList,
  } = await import('../../lib/testing/publication/shrink-only-lists');
  /** The labels the change from `base` to `head` needs: one per list it grows. */
  const neededLabels = (
    base: string,
    head: string,
    lists: typeof SHRINK_ONLY_LISTS,
    againstParent: boolean,
  ): Set<string> => {
    const renamed = renamedFiles(checkout, base, head);
    return new Set(
      lists
        .filter(
          (list) =>
            shrinkOnlyProblems(
              (file) => committedFileText(checkout, base, file),
              (file) => committedFileText(checkout, head, file),
              { renamed, againstParent },
              [list],
            ).length > 0,
        )
        .map(approvalLabel),
    );
  };
  const mergeBase = (): string =>
    read('git', ['merge-base', 'HEAD', 'origin/main']) ??
    fail('The merge base with origin/main cannot be read.');
  /** The labels the PR's change from `base` needs, measured in the lists its files touch. */
  const pullRequestNeeds = (base: string): Set<string> => {
    const changed = new Set(
      (
        read('git', ['diff', '--name-only', '--no-renames', base, 'HEAD']) ??
        fail(`The files changed since ${base} cannot be read.`)
      ).split('\n'),
    );
    const touched = SHRINK_ONLY_LISTS.filter((list) => touchesList(list, changed));
    return neededLabels(base, 'HEAD', touched, false);
  };
  let result: boolean;
  if (event === 'pr') {
    const { pullRequestsOf } = await import('../../lib/testing/ci/measurement');
    const named = pullRequestsOf(process.env.CI_PRS);
    if ('unreadable' in named) fail(named.unreadable);
    const labelled = named.flatMap((pr) => {
      const labels = read('gh', [
        'api',
        '--paginate',
        `repos/${repository}/issues/${pr}/labels`,
        '--jq',
        '.[].name',
      ]);
      if (labels === undefined) fail(`The labels of #${pr} cannot be read.`);
      const names = labels.split('\n');
      return GROWTH_APPROVAL_LABELS.some((label) => names.includes(label)) ? [names] : [];
    });
    // Only a PR that carries a growth label needs its growth measured, and only in the lists it touches.
    const needed = labelled.length ? pullRequestNeeds(mergeBase()) : new Set<string>();
    result = labelled.some((names) => [...needed].every((label) => names.includes(label)));
  } else {
    const { readCommitBinding, readQueueBindings, readQueueRange } = await import(
      '../../lib/testing/ci/list-growth-approval'
    );
    const base = mergeBase();
    const line = readQueueRange(base, (...args) => read('git', args));
    if ('unreadable' in line) fail(line.unreadable);
    // A list main lacks is new to the gate, which starts its baseline at the run's tip: no commit
    // grows it. A list main holds is measured per commit, so one moved aside and restored is growth.
    const held = SHRINK_ONLY_LISTS.filter(
      (list) => listEntries(list, committedFileText(checkout, base, list.file)) !== null,
    );
    // Without rename detection a moved file lists its old and its new path: both touch the list.
    const growing = line.flatMap(({ head: commit, base: parent }) => {
      const changed = new Set(
        (
          read('git', ['diff', '--name-only', '--no-renames', parent, commit]) ??
          fail(`The files ${commit} changed cannot be read.`)
        ).split('\n'),
      );
      if (!SHRINK_ONLY_LISTS.some((list) => touchesList(list, changed))) return [];
      const touched = held.filter((list) => touchesList(list, changed));
      const needed = neededLabels(parent, commit, touched, true);
      if (!needed.size) console.info(`${commit.slice(0, 9)} touches a shrink-only list and grows none`);
      return needed.size ? [{ commit, needed }] : [];
    });
    const api = (...args: string[]): string | undefined => read('gh', ['api', ...args]);
    const queue = growing.length ? readQueueBindings(repository, api) : new Map<string, Binding>();
    if ('unreadable' in queue) fail(queue.unreadable);
    result = growing.length > 0;
    for (const { commit, needed } of growing) {
      const binding = readCommitBinding(repository, commit, queue, api);
      if (binding && 'unreadable' in binding) fail(binding.unreadable);
      if (!binding) {
        // An entry that lands leaves the queue seconds before GitHub names its PR (run 51834175828).
        // Main holds it by then, so measure again from there; the gate takes the same new base.
        read('git', ['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main']);
        if (mergeBase() !== base) return approval();
      }
      const approved = binding !== undefined && [...needed].every((label) => binding.labels.includes(label));
      console.info(
        `${commit.slice(0, 9)} grows a shrink-only list: ${binding ? `#${binding.pr}, ${approved ? 'approved' : 'not approved'}` : 'no pull request binds it'}`,
      );
      if (!approved) result = false;
    }
  }
  exportVariable('SHRINK_ONLY_GROWTH_APPROVED', String(result));
  console.info(`growth approved = ${result}`);
}

/** The stack's environment file; the stack starts only when the checkout lacks it. */
function stackEnvironment(): void {
  if (!existsSync(join(checkout, STACK_ENVIRONMENT))) stack();
}

/** Every container of the project's stack, with its published ports. */
const stackContainers = (): string =>
  read('docker', ['ps', '--filter', `label=${PROJECT_LABEL}`, '--format', '{{.Names}} {{.Ports}}']) ??
  fail('docker cannot list the containers.');

/** Longer than the 60 s for which Linux keeps the port of a closed connection. */
const PORT_WAIT_SECONDS = 75;

/**
 * Keeps new connections off the stack's ports, which sit inside Linux's default range for outgoing
 * ones, then names each connection that still holds one and waits up to `waitSeconds` for it to go
 * (wait-for-free-ports.sh). GitHub's local-stack action runs this without a wait before the images
 * load, so the port of a closed connection is mostly free again by the time the stack starts.
 */
function stackPorts(waitSeconds: number): void {
  if (process.platform === 'linux') {
    const [low = 0, high = 0] = readFileSync('/proc/sys/net/ipv4/ip_local_port_range', 'utf8')
      .trim()
      .split(/\s+/)
      .map(Number);
    if (low <= STACK_PORTS.high && high >= STACK_PORTS.low)
      sh('sudo', ['sysctl', '-w', 'net.ipv4.ip_local_port_range=55000 65000']);
  }
  sh('bash', [
    resolve(import.meta.dir, '../../.github/actions/local-stack/wait-for-free-ports.sh'),
    ...[STACK_PORTS.low, STACK_PORTS.high, waitSeconds].map(String),
  ]);
}

/**
 * A fresh stack at this checkout's migrations, published on loopback only, its edge runtime ready,
 * and its environment recorded.
 */
function stack(): void {
  const cli = read('supabase', ['--version']);
  if (cli !== CI_TOOLS.supabaseCli)
    fail(`Supabase CLI ${cli ?? 'is missing'}; CI pins ${CI_TOOLS.supabaseCli}.`);
  if (stackContainers())
    fail('A stack of the project runs already, so this job would test against another schema.');
  stackPorts(PORT_WAIT_SECONDS);
  // The runner's own connections can sit on a stack port, and a bind on 0.0.0.0 then fails with
  // "address already in use". Those use the host's network address, so a bind on loopback cannot
  // clash with them, and nothing outside the host reads the stack. The CLI reuses this network.
  const binding = read('docker', [
    'network',
    'inspect',
    STACK_NETWORK,
    '--format',
    '{{index .Options "com.docker.network.bridge.host_binding_ipv4"}}',
  ]);
  if (binding !== undefined && binding !== '127.0.0.1') sh('docker', ['network', 'rm', STACK_NETWORK]);
  if (binding !== '127.0.0.1')
    sh('docker', [
      'network',
      'create',
      '--label',
      PROJECT_LABEL,
      '--opt',
      'com.docker.network.bridge.host_binding_ipv4=127.0.0.1',
      STACK_NETWORK,
    ]);
  // Studio and imgproxy serve people, not tests. Every image comes from GitHub's registry: public ECR
  // rate-limits anonymous pulls. The variable stays on the CLI: the build identity fingerprints every
  // SUPABASE_ variable the test runner sees.
  sh('supabase', ['start', '--exclude', 'studio,imgproxy'], { SUPABASE_INTERNAL_IMAGE_REGISTRY: 'ghcr.io' });
  // A CLI that names its network differently would ignore the one above and bind every address again,
  // which shows only as a rare failed start. This fails every start instead.
  const everyAddress = stackContainers()
    .split('\n')
    .filter((line) => /(0\.0\.0\.0|\[::\]):/.test(line));
  if (everyAddress.length)
    fail(
      `A stack port is published on every address, so a runner connection can block the next start: ${everyAddress.join('; ')}`,
    );
  // A fresh edge runtime boots its functions after the stack reports ready; the script owns the
  // bounded wait, the one start of an exited runtime, and the evidence it prints.
  sh('bash', [resolve(import.meta.dir, '../../.github/actions/local-stack/wait-for-edge-runtime.sh')]);
  recordEnvironment();
}

/** Writes the stack's URL and keys, the CLI's fixed defaults, for `env`. */
function recordEnvironment(): void {
  const status = read('supabase', ['status', '--output', 'env']) ?? fail('supabase status cannot be read.');
  const values = new Map(
    status.split('\n').flatMap((line) => {
      const match = /^([A-Z0-9_]+)="?(.*?)"?$/.exec(line.trim());
      return match?.[1] && match[2] !== undefined ? [[match[1], match[2]] as const] : [];
    }),
  );
  const value = (name: string): string => values.get(name) ?? fail(`supabase status names no ${name}.`);
  const text = [
    `NEXT_PUBLIC_SUPABASE_URL=${value('API_URL')}`,
    `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${value('PUBLISHABLE_KEY')}`,
    `SUPABASE_SECRET_KEY=${value('SECRET_KEY')}`,
    'NEXT_PUBLIC_SITE_URL=http://localhost:3000',
    'R2_ACCOUNT_ID=local',
    `R2_ACCESS_KEY_ID=${value('S3_PROTOCOL_ACCESS_KEY_ID')}`,
    `R2_SECRET_ACCESS_KEY=${value('S3_PROTOCOL_ACCESS_KEY_SECRET')}`,
    'R2_BUCKET_NAME=werkflow-documents-local',
    `R2_ENDPOINT=${value('STORAGE_S3_URL')}`,
    '',
  ].join('\n');
  writeFileSync(join(checkout, STACK_ENVIRONMENT), text);
}

/**
 * Points .env.local at the stack. The build identity hashes every byte of .env.local, so a random
 * secret there would make each shard's build its own: the app reads its one-time-code secret from
 * the job's environment instead.
 */
function env(): void {
  const secret = randomBytes(32).toString('hex');
  if (actions) console.info(`::add-mask::${secret}`);
  exportVariable('EMAIL_OTP_HASH_SECRET', secret);
  sh(process.execPath, ['run', 'env:local']);
}

const SYSTEM_PACKAGES = resolve(import.meta.dir, '../../.github/actions/playwright/system-packages.sh');

/** The host Chromium at the locked Playwright version, then the system packages it misses (Linux). */
function playwright(): void {
  sh(process.execPath, ['x', 'playwright', 'install', 'chromium']);
  if (process.platform === 'linux') sh('bash', [SYSTEM_PACKAGES, 'find']);
}

/** Installs the packages `playwright` found missing, from DEBS when they are there. */
function playwrightPackages(): void {
  if (process.platform !== 'linux' || !process.env.MISSING) return;
  sh('bash', [SYSTEM_PACKAGES, 'install'], {
    DEBS: process.env.DEBS || join(tmpdir(), 'playwright-debs'),
  });
}

const steps: Record<PrepareStep, () => void | Promise<void>> = {
  install,
  siblings,
  approval,
  // On a workstation the stack step moves the range itself, once it knows no other stack runs.
  'stack-ports': () => {
    if (actions) stackPorts(0);
  },
  'stack-environment': stackEnvironment,
  stack,
  env,
  playwright,
  'playwright-packages': playwrightPackages,
};

const [command, argument] = process.argv.slice(2);
const step = PREPARE_STEPS.find((candidate) => candidate === command);
if (step && argument === undefined) await steps[step]();
else fail(`Usage: bun scripts/ci/prepare.ts <${PREPARE_STEPS.join('|')}>`);
