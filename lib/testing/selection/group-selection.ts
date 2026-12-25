import { ADVISORY_GROUP_ID } from '../evidence/advisory-freshness';
import { DEPENDENCY_GATE_INPUTS } from '../publication/dependency-audit';
import { reportsOnBase } from './branch-changes';
import type { ChangeTrigger } from './change-triggers';
import { scopeEntryOwns, TEST_SCOPE_PREFIXES, type TestGroup } from './test-groups';

/** The registered groups the local or cloud verification plan can execute. */
export function groupsForTarget(groups: readonly TestGroup[], target: 'local' | 'cloud'): TestGroup[] {
  return groups.filter((group) => (target === 'cloud' ? group.kind === 'canary' : group.kind !== 'canary'));
}

type SelectableGroup = {
  id: string;
  kind: string;
  /** A browser group's spec files and the test support they import. */
  executionInputs?: readonly string[];
  scopes?: readonly string[];
  /** A browser group's `changeTrigger`; a group without one keeps the scope selection. */
  trigger?: ChangeTrigger | undefined;
  /** A layout sweep's rendered product files (surface-closure.ts): a change to one selects the sweep. */
  renderedFiles?: readonly string[] | undefined;
};

/** Why a group is in the plan, and the changed files that put it there. */
type GroupSelection = { reason: string; changedFiles: readonly string[] };

const MEASURED_GROUP_PREFIX = 'audit:performance:';
/**
 * The visual references (tests/audit/visual/references.spec.ts) compare every page family's pixels
 * and exact text, and almost any file can move them: a page, a shared control, a reader or label
 * under lib/, a public asset, a migration behind a read, a dependency, the CSS toolchain. So every
 * changed file selects the group except test code and the files below, which render nothing in a
 * test run (vercel.json configures only the hosting); a new kind of input selects it until it is
 * listed here. An import closure from the pages missed
 * deleted routes and assets loaded by URL, and widened to every file at its first unresolved import
 * anyway. #694 changed the offer header through its page and reader, its queue run selected no
 * reference, and main turned red.
 */
const VISUAL_REFERENCE_GROUP = 'audit:visual';
const RENDERS_NOTHING =
  /^(?:(?:docs|scripts|ci|eslint-rules|\.github|\.claude|\.agents|\.codex|\.t3|supabase\/tests|lib\/docs)\/|(?:bunfig\.toml|eslint\.config\.mjs|knip\.ts|\.prettierrc\.json|\.prettierignore|\.editorconfig|\.coderabbit\.yaml|\.gitattributes|\.gitignore|t3\.json|vercel\.json|package-lock\.json)$)|\.md$/;
/**
 * What judges the lab counts, with their references: a change to it runs both lab groups. #1475 set a
 * reference from an older build, its queue run selected no lab group, and every later one failed.
 */
const LAB_GATE = /^lib\/testing\/lab-[\w-]+\.(?:ts|json)$/;
/** The browser groups that prove the runner itself: a runner or tooling change runs them. */
export const RUNNER_PILOTS: ReadonlySet<string> = new Set(['golden:p1-24a', 'audit:wave-3:p1-24a']);
const ORCHESTRATION_INPUTS =
  /^lib\/testing\/(selection\/(group-selection|test-groups)|evidence\/(group-(qualification|evidence)|campaign-summary|browser-group-evidence)|runner\/(group-(schedule|recovery)|verification-lifecycle|prepared-plan|run-policy|playwright-discovery|backend-health)|publication\/release-breaker|runs\/run-retention|local-stack\/(owned-world-lifecycle|local-stack-startup))\.ts$/;

/**
 * What a changed auth or dependency file selects in change mode besides the
 * critical journeys, which every row also selects. Every matching row applies,
 * whatever the group's `changeTrigger`.
 * Decision 0007, amendments 2026-10-01 and 2026-10-29.
 */
export const CORE_SELECTION: readonly { name: string; pattern: RegExp; groups: readonly string[] }[] = [
  {
    name: 'Authentication and session boundary',
    pattern:
      /^(proxy\.ts$|lib\/auth\/|app\/auth\/|app\/\(auth\)\/|components\/auth\/|lib\/data\/cached\.ts$|hooks\/use-sign-out\.ts$)/,
    groups: ['audit:security:account'],
  },
  {
    // What tests/audit/support/caller-identity-live.ts drives. #1402 changed the server client, its queue run
    // did not select the group, and the nightly turned red.
    name: 'Caller identity',
    pattern:
      /^(lib\/auth\/identity-errors\.ts$|lib\/supabase\/(server|session-guard|fetch-with-timeout|admin)\.ts$|lib\/security\/same-origin\.ts$|lib\/data\/(cached|read-request-cache)\.ts$|lib\/org\/(action|page)-context\.ts$|lib\/field-sync\/caller\.ts$)/,
    groups: ['audit:security:caller-identity'],
  },
  {
    name: 'Dependencies or backend environment',
    // A patch under patches/ rewrites a dependency at install (package.json, patchedDependencies).
    pattern: /^(package\.json|bun\.lock|patches\/.+|<environment>)$/,
    groups: ['audit:security:account', 'audit:security:caller-identity'],
  },
];

function isRunnerInput(file: string): boolean {
  return (
    ORCHESTRATION_INPUTS.test(file) ||
    ['tests/golden/support/fixtures.ts', 'tests/audit/support/fixtures.ts'].includes(file) ||
    /^scripts\/(verify|run-playwright|playwright-preflight|campaign-summary|realtime-probe|test-server)\.ts$/.test(
      file,
    )
  );
}

/** Pilot proof includes orchestration inputs even when the browser never imports them. */
export function runnerPilotInputs(groupId: string, files: readonly string[]): string[] {
  return RUNNER_PILOTS.has(groupId) ? files.filter(isRunnerInput) : [];
}

/**
 * Test support a module loads by directory at run time, which no import names, such as the open
 * acceptance sets, one file each (tests/audit/support/acceptance-sets.ts). A group that executes
 * the module executes every file of the directory, and a changed path under it selects that
 * group, a deleted file included.
 */
export const RUNTIME_LOADED_SUPPORT: Readonly<Record<string, string>> = {
  'tests/audit/support/acceptance-sets.ts': 'tests/audit/support/acceptance-sets/',
  // One file per converted page of the drift guard.
  'lib/testing/drift/converted.ts': 'lib/testing/drift/converted/',
  // Playwright reads each visual reference, image and text, by its path.
  'tests/audit/visual/references.spec.ts': 'tests/audit/visual/references.spec.ts-snapshots/',
};

type IndexedGroup = SelectableGroup & { inputs: ReadonlySet<string>; rendered: ReadonlySet<string> };

function executes(group: IndexedGroup, file: string): boolean {
  return (
    group.inputs.has(file) ||
    Object.entries(RUNTIME_LOADED_SUPPORT).some(
      ([loader, directory]) => file.startsWith(directory) && group.inputs.has(loader),
    )
  );
}

export function isTestInput(file: string): boolean {
  return (
    file.startsWith('tests/') ||
    file.startsWith('lib/testing/') ||
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(file) ||
    /^playwright(?:\.[a-z-]+)?\.config\.ts$/.test(file)
  );
}

/** Application code, schema and assets: what a browser journey exercises but its proof does not fingerprint. */
function isProductFile(file: string): boolean {
  if (isTestInput(file) || file.startsWith('lib/docs/') || file.startsWith('supabase/tests/')) return false;
  return (
    /^(app|components|hooks|lib|packages|public|styles|types|supabase)\//.test(file) ||
    /^(proxy|middleware|instrumentation|instrumentation-client|next\.config|postcss\.config)\.[cm]?[jt]s$/.test(
      file,
    ) ||
    // The fonts app/layout.tsx loads by path; fonts/build.py writes them.
    /^fonts\/[^/]+\.woff2$/.test(file) ||
    // A patch rewrites a dependency at install, so a pass on the old patch says nothing about the new one.
    file.startsWith('patches/')
  );
}

/** The feature scopes whose declared prefixes own a file. */
function scopeOwners(file: string): string[] {
  return Object.entries(TEST_SCOPE_PREFIXES)
    .filter(([, entries]) => entries.some((entry) => scopeEntryOwns(entry, file)))
    .map(([scope]) => scope);
}

/** Facts shared by all browser groups considering the same changed file. */
function browserInput(
  file: string,
  sharedSupport: ReadonlySet<string>,
): {
  file: string;
  testInput: boolean;
  runner: boolean;
  sharedSupport: boolean;
  rows: typeof CORE_SELECTION;
  product: string | undefined;
  owners: string[];
} {
  const testInput = isTestInput(file);
  const productFile = isProductFile(file);
  const rows = testInput ? [] : CORE_SELECTION.filter((entry) => entry.pattern.test(file));
  return {
    file,
    testInput,
    runner: isRunnerInput(file),
    sharedSupport: testInput && !file.endsWith('.spec.ts') && sharedSupport.has(file),
    rows,
    product: rows[0]?.name ?? (productFile ? 'product code' : undefined),
    owners: productFile ? scopeOwners(file) : [],
  };
}

function browserSelection(input: ReturnType<typeof browserInput>, group: IndexedGroup): string | undefined {
  const trigger = group.trigger ?? 'scope';
  const criticalSupport =
    trigger === 'critical' && input.sharedSupport ? 'Critical journey: test support changed' : undefined;
  const ownSupport =
    input.testInput && executes(group, input.file) ? 'Test execution dependency changed' : undefined;
  // A shared fixture also runs the integration pilots; besides them only the critical journeys run,
  // and a lab group that imports it, because its counts are measured through the fixture.
  if (input.runner) return trigger === 'product' ? ownSupport : criticalSupport;
  if (trigger === 'product' && LAB_GATE.test(input.file)) return 'Lab counts: their gate changed';
  if (input.testInput) return ownSupport ?? criticalSupport;
  if (input.product && trigger === 'critical') return `Critical journey: ${input.product} changed`;
  if (input.product && trigger === 'product') return `Lab counts: ${input.product} changed`;
  const row = input.rows.find((entry) => entry.groups.includes(group.id));
  if (row) return `Core set: ${row.name}`;
  if (trigger !== 'scope') return undefined;
  return input.owners.some((owner) => group.scopes?.includes(owner))
    ? `Permission test, declared scope: ${input.owners.join(', ')}`
    : undefined;
}

/**
 * Chooses what a change must check. Release mode selects every group. Change
 * mode selects the cheap gates and the browser groups each `changeTrigger`
 * names: the critical journeys for any product, migration, dependency or
 * shared test support change, the lab groups for the same except shared test
 * support and for their own gate, permission groups by declared scope, the core table, and any group
 * whose own test code changed. When a browser group's latest result
 * failed or was blocked, it selects those browser groups and the groups whose
 * own test code changed instead (repair mode), unless the merge base is new.
 */
type GroupSelectionRequest = {
  mode: 'change' | 'release';
  changedFiles: readonly string[];
  /**
   * The changed registries whose change stays inside their rows (`REGISTRY_ROWS`, ci-plan.ts). Such a
   * change selects the runner pilots and no group that merely imports the registry.
   */
  rowChanges?: readonly string[];
  unresolvedGroupIds: readonly string[];
  /**
   * No automatic plan ran on the current merge base with main, so no plan covers the rest of the
   * branch there: the unresolved groups run beside the change's own groups, never instead of them.
   */
  newBase?: boolean;
};

export function groupSelections(
  input: GroupSelectionRequest & {
    groups: readonly SelectableGroup[];
  },
): Map<string, GroupSelection> {
  return prepareGroupSelections(input.groups)(input);
}

/** Index execution inputs once for repeated CI diff plans. */
export function prepareGroupSelections(
  groups: readonly SelectableGroup[],
): (input: GroupSelectionRequest) => Map<string, GroupSelection> {
  const indexed = groups.map((group) => ({
    ...group,
    inputs: new Set(group.executionInputs),
    rendered: new Set(group.renderedFiles),
  }));
  const sharedSupport = new Set(groups.filter(isBrowser).flatMap((group) => group.executionInputs ?? []));
  return (input) => selectGroups(input, indexed, sharedSupport);
}

function isBrowser(group: SelectableGroup): boolean {
  return group.kind === 'golden' || group.kind === 'audit';
}

function selectGroups(
  input: GroupSelectionRequest,
  groups: readonly IndexedGroup[],
  sharedSupport: ReadonlySet<string>,
): Map<string, GroupSelection> {
  const selections = new Map<string, GroupSelection>();
  const rowChanges = input.rowChanges ?? [];
  const contentChanges = input.changedFiles.filter((file) => !rowChanges.includes(file));
  const repairing =
    !input.newBase &&
    groups.some(
      (group) =>
        isBrowser(group) && group.trigger !== 'release-only' && input.unresolvedGroupIds.includes(group.id),
    );
  const browserInputs = contentChanges.map((file) => browserInput(file, sharedSupport));
  const runnerChanges = browserInputs.filter((file) => file.runner).map((file) => file.file);
  for (const group of groups) {
    if (input.mode === 'release') {
      selections.set(group.id, { reason: 'Release coverage', changedFiles: [] });
    } else if (group.trigger === 'release-only') {
      // The author of a sweep or a capture gets feedback on the change; a wall-clock group never runs in it.
      const testChanges = ownTestChanges(group, contentChanges);
      // A layout sweep also runs when a page, tab or dialog it audits, or a file only a few sweeps render,
      // changed; the visual references when any file but test code, docs and tooling changed.
      const surfaceChanges = contentChanges.filter((file) =>
        group.id === VISUAL_REFERENCE_GROUP
          ? !isTestInput(file) && !RENDERS_NOTHING.test(file)
          : group.rendered.has(file),
      );
      // A pass counts only on the current content of every file that selected the group, product files included.
      if (testChanges.length && !group.id.startsWith(MEASURED_GROUP_PREFIX))
        selections.set(group.id, {
          reason: 'Test execution dependency changed',
          changedFiles: [...testChanges, ...surfaceChanges],
        });
      else if (surfaceChanges.length)
        selections.set(group.id, { reason: 'Audited surface changed', changedFiles: surfaceChanges });
    } else if (group.id === ADVISORY_GROUP_ID) {
      // Every change plan carries an advisory result; the plan reuses a pass under 24 hours old
      // (lib/testing/evidence/advisory-freshness.ts), so a new advisory surfaces within a day.
      const changedFiles = input.changedFiles.filter((file) =>
        DEPENDENCY_GATE_INPUTS.some((dependency) => dependency === file),
      );
      selections.set(
        group.id,
        changedFiles.length
          ? { reason: 'Dependency inputs changed', changedFiles }
          : input.unresolvedGroupIds.includes(group.id)
            ? { reason: 'Unresolved result', changedFiles: [] }
            : { reason: 'Advisory check; a pass stays reusable for 24 hours', changedFiles: [] },
      );
    } else if (group.kind === 'static') {
      selections.set(group.id, { reason: 'Current policy check', changedFiles: [] });
    } else if (!isBrowser(group)) {
      selections.set(group.id, { reason: 'Cheap gate; runs when its inputs changed', changedFiles: [] });
    } else if (input.unresolvedGroupIds.includes(group.id)) {
      selections.set(group.id, { reason: 'Repair: latest result failed or was blocked', changedFiles: [] });
    } else if (repairing) {
      // A repair absorbs shared product changes into its baseline, but never a group's own test code:
      // until 2026-10-16 a spec rewritten during a repair became baseline without ever running.
      const testChanges = ownTestChanges(group, contentChanges);
      if (testChanges.length)
        selections.set(group.id, { reason: 'Test execution dependency changed', changedFiles: testChanges });
    } else {
      // A pilot also ran on the rows, whatever else selects it: `passedSinceSelection` compares both.
      const pilot = RUNNER_PILOTS.has(group.id);
      const selecting =
        pilot && runnerChanges.length
          ? runnerChanges.map((file) => ({ file, reason: 'Runner integration pilot' }))
          : browserInputs.flatMap((file) => {
              const reason = browserSelection(file, group);
              return reason === undefined ? [] : [{ file: file.file, reason }];
            });
      if (pilot) selecting.push(...rowChanges.map((file) => ({ file, reason: 'Runner integration pilot' })));
      const [first] = selecting;
      if (first)
        selections.set(group.id, { reason: first.reason, changedFiles: selecting.map(({ file }) => file) });
    }
  }
  return selections;
}

/** The changed spec and test support files a browser group executes. */
function ownTestChanges(group: IndexedGroup, changedFiles: readonly string[]): string[] {
  return changedFiles.filter((file) => isTestInput(file) && executes(group, file));
}

/**
 * The schedule tier of a browser group in a change plan: 0 when its own spec
 * or test support under tests/ changed, 1 otherwise. Harness code under
 * lib/testing/ moves every group, so it decides no order.
 */
export function changedTestTier(
  executionInputs: readonly string[] | undefined,
  changedFiles: readonly string[],
): 0 | 1 {
  return executionInputs?.some((file) => file.startsWith('tests/') && changedFiles.includes(file)) ? 0 : 1;
}

/**
 * The wall-clock groups (`audit:performance:*`) whose declared scopes own a
 * changed product file. A change plan never selects them: their medians follow
 * the machine's load, so they
 * run on a quiet machine with an explicit `--group`, which enforces their
 * deadlines. The plan names them for a run before the next release; CI's full
 * runs only run their steps, untimed (docs/technical/performance.md).
 */
export function measuredGroupsForChange(
  groups: readonly SelectableGroup[],
  changedFiles: readonly string[],
): { id: string; changedFiles: string[] }[] {
  return groups.flatMap((group) => {
    if (!group.id.startsWith(MEASURED_GROUP_PREFIX)) return [];
    const owned = changedFiles.filter(
      (file) => isProductFile(file) && scopeOwners(file).some((owner) => group.scopes?.includes(owner)),
    );
    return owned.length ? [{ id: group.id, changedFiles: owned }] : [];
  });
}

type BaselineReport = {
  status: 'running' | 'passed' | 'failed';
  scope: 'selected-groups' | 'all-required-groups';
  /** The merge base with origin/main the report ran on. */
  mergeBase?: string | undefined;
  selected: readonly string[];
  results: readonly { groupId: string; status: 'passed' | 'failed' | 'blocked' }[];
};

/**
 * The report whose snapshot the next change is compared with: the latest
 * passing automatic plan, or the explicit run that passed the last group an
 * automatic plan left unresolved. A verified repair is a new baseline, so
 * groups that share the repaired code are not selected again. Only reports on the current merge
 * base count, the plan an explicit run completes included.
 */
export function selectionBaseline<Report extends BaselineReport>(
  history: readonly Report[],
  mergeBase: string | undefined,
): Report | undefined {
  let baseline: Report | undefined;
  let pending = new Set<string>();
  for (const report of reportsOnBase(history, mergeBase)) {
    const passed = new Set(
      report.results.filter((result) => result.status === 'passed').map((result) => result.groupId),
    );
    if (report.scope === 'all-required-groups') {
      pending = new Set(report.selected.filter((groupId) => !passed.has(groupId)));
      if (report.status === 'passed') baseline = report;
      continue;
    }
    if (!pending.size) continue;
    for (const groupId of passed) pending.delete(groupId);
    if (!pending.size) baseline = report;
  }
  return baseline;
}

/**
 * A browser pass counts for a selection when it ran on the current content of
 * the files that selected the group. Release mode and explicit groups have no
 * selecting files, so every product file must match.
 */
export function passedSinceSelection(input: {
  then: Readonly<Record<string, string>>;
  now: Readonly<Record<string, string>>;
  selection: GroupSelection | undefined;
}): boolean {
  const files = input.selection?.changedFiles.length
    ? input.selection.changedFiles.filter((file) => file !== '<environment>')
    : [...new Set([...Object.keys(input.then), ...Object.keys(input.now)])].filter(isProductFile);
  return files.every((file) => input.then[file] === input.now[file]);
}
