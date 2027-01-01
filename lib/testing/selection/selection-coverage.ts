import { REGISTRY_ROWS } from './ci-plan';
import type { prepareRepositoryPlan } from './repository-plan';
import { groupsForTarget } from './group-selection';
import type { TestGroup } from './test-groups';
import { SCRIPT_UNIT_COVERAGE } from './unit-script-inputs';

type SelectionException =
  | { kind: 'source'; id: string; reason: string }
  | { kind: 'group'; id: string; route: 'full' | 'cloud'; reason: string }
  | { kind: 'script'; id: string; owner: string; reason: string };

const WALL_CLOCK = 'CI full runs execute the steps untimed. The timing check needs a quiet machine.';
const SELECTION_EXCEPTIONS: readonly SelectionException[] = [
  { kind: 'group', route: 'full', id: 'audit:performance:calendar', reason: WALL_CLOCK },
  { kind: 'group', route: 'full', id: 'audit:performance:calendar-live', reason: WALL_CLOCK },
  { kind: 'group', route: 'full', id: 'audit:performance:field', reason: WALL_CLOCK },
  { kind: 'group', route: 'full', id: 'audit:performance:lists', reason: WALL_CLOCK },
  { kind: 'group', route: 'full', id: 'audit:performance:planning', reason: WALL_CLOCK },
  {
    kind: 'group',
    route: 'cloud',
    id: 'canary:providers',
    reason: 'Requires the cloud target and staging credentials.',
  },
  {
    kind: 'group',
    route: 'cloud',
    id: 'canary:security',
    reason: 'Requires the cloud target and staging credentials.',
  },
  {
    kind: 'script',
    id: 'scripts/boat/build-snapshot.ts',
    owner: 'Boat verification maintainer',
    reason: 'Provisions an image on Boat and persists a snapshot after remote validation.',
  },
  {
    kind: 'script',
    id: 'scripts/boat/install-cli.sh',
    owner: 'Boat verification maintainer',
    reason: 'Downloads a pinned vendor binary, checks its checksum and installs it into the operator’s home.',
  },
  {
    kind: 'script',
    id: 'scripts/boat/machine-speed.ts',
    owner: 'Boat verification maintainer',
    reason: 'Measures how fast a Boat machine was, for a report that no run depends on.',
  },
  {
    kind: 'script',
    id: 'scripts/boat/prepare-snapshot.sh',
    owner: 'Boat verification maintainer',
    reason: 'Provisions the snapshot on a fresh machine and edits that machine’s Docker and home state.',
  },
  {
    kind: 'script',
    id: 'scripts/boat/wipe-machine.sh',
    owner: 'Boat verification maintainer',
    reason: 'Answers older branches that still fetch it, with an exit code and no other effect.',
  },
  {
    kind: 'script',
    id: 'scripts/check-r2.ts',
    owner: 'Document storage maintainer',
    reason:
      'Tests the configured bucket endpoint and credentials by writing, reading and deleting a probe object.',
  },
  {
    kind: 'script',
    id: 'scripts/run-coderabbit-review.ts',
    owner: 'Review tooling maintainer',
    reason:
      'Starts the CodeRabbit CLI installed in the developer’s account, which sends the diff for review.',
  },
  {
    kind: 'script',
    id: 'scripts/setup-r2-cors.ts',
    owner: 'Document storage maintainer',
    reason: 'Reads and changes the configured R2 bucket’s CORS policy using an operator token.',
  },
  {
    kind: 'script',
    id: 'scripts/staging/smoke.ts',
    owner: 'Staging verification maintainer',
    reason: 'Drives an authenticated staging journey with Playwright, including fixture setup and cleanup.',
  },
  {
    kind: 'script',
    id: 'scripts/stripe-sandbox.ts',
    owner: 'Billing verification maintainer',
    reason: 'Exercises real Stripe test-mode payments, webhooks and cleanup with an operator sandbox key.',
  },
  {
    kind: 'script',
    id: 'scripts/ci-cost.ts',
    owner: 'CI maintainer',
    reason: 'Prints what CI cost per merged pull request, on demand. No gate reads the figures.',
  },
  {
    kind: 'script',
    id: 'scripts/recovery/invoice-original-queue-entries.sql',
    owner: 'Document storage maintainer',
    reason:
      'Used during restore to identify invoice objects requiring review. The storage purge SQL tests do not execute this query yet.',
  },
  {
    kind: 'source',
    id: 'lib/testing/boat/machine-speed.ts',
    reason: 'Measures how fast a Boat machine was, for a report that no run depends on.',
  },
  {
    kind: 'source',
    id: 'lib/testing/publication/coderabbit-review-command.ts',
    reason: 'Builds the arguments of the CodeRabbit CLI for scripts/run-coderabbit-review.ts alone.',
  },
  {
    kind: 'source',
    id: 'lib/testing/workload-archive/planning-benchmark-workload.json',
    reason: 'Archived generated workload evidence for the opt-in planning benchmark.',
  },
  {
    kind: 'source',
    id: 'lib/testing/ci-cost/summary.ts',
    reason: 'Sums the figures scripts/ci-cost.ts prints. No gate reads them.',
  },
  {
    kind: 'source',
    id: 'lib/testing/runs/incident-mechanisms.ts',
    reason:
      'Checks that a Tier 1 or 2 prevention typed for a failed attempt names a mechanism. No gate reads that text: too strict, the command refuses; too lax, the note is weaker.',
  },
  {
    kind: 'source',
    id: 'lib/testing/runs/incident-record.ts',
    reason:
      'Checks that a prevention typed for a failed attempt names its tier. No gate reads that text: too strict, the command refuses; too lax, the note is weaker.',
  },
  {
    kind: 'source',
    id: 'lib/testing/runs/run-inventory.ts',
    reason: 'Formats the list of browser runs an operator prints. Cleanup and every gate read the manifests.',
  },
];

const SOURCE_TREE = /^(app|components|hooks|lib|public|supabase)\//;
const SCRIPT_TREE = /^(scripts|\.github|\.claude\/hooks)\//;
const CODE = /\.(?:[cm]?[jt]sx?|sh|sql)$/;
const LIB_TEST = /^lib\/.*\.(test|spec)\.[cm]?[jt]sx?$/;

function sourcePath(path: string): boolean {
  if (LIB_TEST.test(path) || /(?:^|\/)\.gitignore$|\.mdx?$/.test(path)) return false;
  return (
    SOURCE_TREE.test(path) ||
    (SCRIPT_TREE.test(path) && (CODE.test(path) || /^(?:scripts|\.github\/scripts)\//.test(path))) ||
    ((path.startsWith('eslint-rules/') || !path.includes('/')) && CODE.test(path))
  );
}

function exceptionProblems(
  exceptions: readonly SelectionException[],
  tracked: ReadonlySet<string>,
  groups: readonly TestGroup[],
  plan: Awaited<ReturnType<typeof prepareRepositoryPlan>>,
  selected: ReadonlySet<string>,
  coveredPaths: ReadonlySet<string>,
): string[] {
  const full = new Set(plan({ files: [] }, 'Coverage full run').plan.browser.map(({ id }) => id));
  const cloud = new Set(groupsForTarget(groups, 'cloud').map(({ id }) => id));
  return exceptions.flatMap((entry) => {
    if (entry.kind !== 'group')
      return tracked.has(entry.id) && !coveredPaths.has(entry.id)
        ? []
        : [
            `Stale exception for ${entry.id}. The path is covered or absent. Remove it from SELECTION_EXCEPTIONS.`,
          ];
    const route = entry.route === 'full' ? full : cloud;
    if (!route.has(entry.id))
      return [
        `Test group ${entry.id} is absent from its ${entry.route} plan. Fix the route or remove its stale entry from SELECTION_EXCEPTIONS.`,
      ];
    return selected.has(entry.id)
      ? [
          `Test group ${entry.id} has a concrete selecting path. Remove its stale entry from SELECTION_EXCEPTIONS.`,
        ]
      : [];
  });
}

/** Check one-file diffs through the CI planner and collect group reachability in the same pass. */
export function selectionCoverageProblems(input: {
  paths: readonly string[];
  groups: readonly TestGroup[];
  plan: Awaited<ReturnType<typeof prepareRepositoryPlan>>;
  exceptions?: readonly SelectionException[];
}): string[] {
  const exceptions = input.exceptions ?? SELECTION_EXCEPTIONS;
  const problems: string[] = [];
  const nonStatic = new Set(input.groups.filter((group) => group.kind !== 'static').map((group) => group.id));
  const sourcesExcepted = new Set(exceptions.filter((entry) => entry.kind !== 'group').map(({ id }) => id));
  const groupsExcepted = new Set(exceptions.filter((entry) => entry.kind === 'group').map(({ id }) => id));
  const unreachable = new Set(input.groups.map(({ id }) => id).filter((id) => !groupsExcepted.has(id)));
  const selected = new Set<string>();
  const coveredPaths = new Set<string>();
  const tracked = new Set(input.paths);
  const mappedScripts = new Set(SCRIPT_UNIT_COVERAGE.map(({ path }) => path));
  const groupFiles = input.groups.flatMap((group) => group.files.filter((file) => tracked.has(file)));
  for (const file of new Set([...groupFiles, ...tracked])) {
    const source =
      (sourcePath(file) || (input.plan.jobInputs.has(file) && CODE.test(file))) && !sourcesExcepted.has(file);
    if (!source && !sourcesExcepted.has(file) && !unreachable.size && !groupsExcepted.size) continue;
    const { plan, fast } = input.plan({
      files: [file],
      rowChanges: Object.hasOwn(REGISTRY_ROWS, file) ? [file] : [],
    });
    const direct = [...plan.pathSelections, ...fast.pathSelections, ...fast.static, ...fast.lint];
    for (const id of direct) {
      selected.add(id);
      unreachable.delete(id);
    }
    const script = SCRIPT_TREE.test(file);
    const concrete = direct.some((id) => nonStatic.has(id));
    if (input.plan.jobInputs.has(file) || mappedScripts.has(file) || (!script && concrete))
      coveredPaths.add(file);
    if (!source || coveredPaths.has(file)) continue;
    const rejection =
      plan.tooling.browser || plan.tooling.everyGroup || Object.keys(plan.tooling.fast).length
        ? 'tooling rule only'
        : concrete
          ? 'no checked script record or job input'
          : plan.browser.length || fast.sql.length || fast.components.length
            ? 'fallback only'
            : 'static gates or unconditional unit suite only';
    const registry = script
      ? 'SCRIPT_UNIT_COVERAGE, a job that executes it, or SELECTION_EXCEPTIONS'
      : 'the group’s execution inputs or SCRIPT_UNIT_COVERAGE with its unit test';
    problems.push(`No test group covers ${file} (${rejection}). Declare ${file} in ${registry}.`);
  }
  for (const id of unreachable)
    problems.push(
      `Test group ${id} is unreachable by concrete selection. Declare a tracked input in getTestGroups or its verified route in SELECTION_EXCEPTIONS.`,
    );
  return [
    ...problems,
    ...exceptionProblems(exceptions, tracked, input.groups, input.plan, selected, coveredPaths),
  ];
}
