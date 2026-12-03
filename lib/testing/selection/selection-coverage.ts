import { REGISTRY_ROWS } from './ci-plan';
import type { prepareRepositoryPlan } from './repository-plan';
import type { TestGroup } from './test-groups';

type SelectionException =
  | { kind: 'source' | 'group'; id: string; reason: string }
  | { kind: 'script'; id: string; owner: string; reason: string };

const WALL_CLOCK = 'CI full runs execute the steps untimed. The timing check needs a quiet machine.';
const SELECTION_EXCEPTIONS: readonly SelectionException[] = [
  { kind: 'group', id: 'audit:performance:calendar', reason: WALL_CLOCK },
  { kind: 'group', id: 'audit:performance:calendar-live', reason: WALL_CLOCK },
  { kind: 'group', id: 'audit:performance:field', reason: WALL_CLOCK },
  { kind: 'group', id: 'audit:performance:lists', reason: WALL_CLOCK },
  { kind: 'group', id: 'audit:performance:planning', reason: WALL_CLOCK },
  {
    kind: 'group',
    id: 'canary:providers',
    reason: 'Requires the explicit cloud target and DEV provider credentials.',
  },
  { kind: 'group', id: 'canary:security', reason: 'Requires the explicit cloud target and DEV credentials.' },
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
    id: 'scripts/boat/prepare-snapshot.sh',
    owner: 'Boat verification maintainer',
    reason: 'Provisions the snapshot on a fresh machine and edits that machine’s Docker and home state.',
  },
  {
    kind: 'script',
    id: 'scripts/boat/wipe-machine.sh',
    owner: 'Boat verification maintainer',
    reason:
      'Wipes an isolated Boat machine using its recorded baseline. The unit test covers fetching the script, and the wipe requires the remote image.',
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
    id: 'scripts/sync-dev-auth-from-prod.ts',
    owner: 'Supabase environments maintainer',
    reason:
      'Uses the Management API to compare the live auth settings and reconcile DEV under operator control.',
  },
];

const SOURCE = /^(app|components|lib|supabase|scripts)\//;
const LIB_TEST = /^lib\/.*\.(test|spec)\.[cm]?[jt]sx?$/;

/** Check one-file diffs through the CI planner and collect group reachability in the same pass. */
export function selectionCoverageProblems(input: {
  paths: readonly string[];
  groups: readonly TestGroup[];
  plan: Awaited<ReturnType<typeof prepareRepositoryPlan>>;
}): string[] {
  const problems: string[] = [];
  const nonStatic = new Set(input.groups.filter((group) => group.kind !== 'static').map((group) => group.id));
  const sourcesExcepted = new Set(
    SELECTION_EXCEPTIONS.filter((entry) => entry.kind === 'source' || entry.kind === 'script').map(
      (entry) => entry.id,
    ),
  );
  const groupsExcepted = new Set(
    SELECTION_EXCEPTIONS.filter((entry) => entry.kind === 'group').map((entry) => entry.id),
  );
  const unreachable = new Set(input.groups.map((group) => group.id).filter((id) => !groupsExcepted.has(id)));
  const tracked = new Set(input.paths);
  const groupFiles = input.groups.flatMap((group) => group.files.filter((file) => tracked.has(file)));
  for (const file of new Set([...groupFiles, ...tracked])) {
    const source = SOURCE.test(file) && !LIB_TEST.test(file) && !sourcesExcepted.has(file);
    if (!source && !unreachable.size) continue;
    // Exercise registry changes without relying on the wider tooling selection for logic edits.
    const { plan, fast } = input.plan({
      files: [file],
      rowChanges: Object.hasOwn(REGISTRY_ROWS, file) ? [file] : [],
    });
    const direct = [...plan.pathSelections, ...fast.pathSelections, ...fast.static, ...fast.lint];
    for (const id of direct) unreachable.delete(id);
    if (!source) continue;

    const toolingSelectedTests =
      (plan.tooling.browser && plan.browser.length) ||
      (plan.tooling.fast.ui && fast.components.length) ||
      (plan.tooling.fast.sql && fast.sql.length) ||
      (plan.tooling.everyGroup && (plan.browser.length || fast.sql.length || fast.components.length));
    if (!direct.some((id) => nonStatic.has(id)) && !toolingSelectedTests)
      problems.push(
        `No test group selects ${file}. Add a group input or change trigger that covers this path, or add a supported exception in SELECTION_EXCEPTIONS.`,
      );
  }
  for (const id of unreachable)
    problems.push(
      `Test group ${id} is unreachable. Add a tracked input or change trigger that selects it, or document its full-run trigger in SELECTION_EXCEPTIONS.`,
    );
  return problems;
}
