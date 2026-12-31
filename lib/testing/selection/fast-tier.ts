import { compile } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';
import { existsSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { ADVISORY_GROUP_ID } from '../evidence/advisory-freshness';
import { UNKNOWN_IMPORT_DEPENDENCY } from '../evidence/group-evidence';
import { changedDependencyInputs } from '../publication/dependency-audit';
import type { SpecFiles } from './contract-inputs';
import { SCRIPT_UNIT_COVERAGE } from './unit-script-inputs';

/** A component, unit, SQL or static group as the fast tier sees it. */
export type FastTierGroup = { id: string; kind: string; files: readonly string[] };

/** The cheap groups a CI run executes beside its browser shards, with the reason for each. */
export type FastTierPlan = {
  components: string[];
  unit: string[];
  sql: string[];
  /** The static gates except `static:lint`, which runs in its own job. */
  static: string[];
  lint: string[];
  reasons: Record<string, string>;
  /** The diff is text alone, so Fast runs the text gates and the unit tests that read a changed file, and no build. */
  textOnly: boolean;
  /** Groups with a concrete selecting input, including a file the unit suite exercises. */
  pathSelections: ReadonlySet<string>;
  /** Why the component areas run whole though this diff alone would not keep them so, or undefined. */
  wholeAreas: string | undefined;
};

const LINT = 'static:lint';
const UNIT_SCRIPT_PATHS = new Set(SCRIPT_UNIT_COVERAGE.map(({ path }) => path));
/**
 * The static gates a text-only diff runs: `docs:check`, and `test:coverage`, which reads the flow
 * catalog.
 */
const TEXT_GATES = ['static:docs', 'static:coverage'];
/**
 * Prose no build, bundle, database, formatter or component reads: Markdown anywhere, and plain text
 * and images under `docs/` and `.claude/`. Any other file is code, whatever its folder: a workflow, a
 * hook, a setting and a generated file always take the whole fast tier. A skill or AGENTS.md is text:
 * it steers agents, never the product, and the unit tests that read one still run.
 */
export function isDocsFile(file: string): boolean {
  return (
    /\.mdx?$/.test(file) ||
    ((file.startsWith('docs/') || file.startsWith('.claude/')) && /\.(?:txt|png|jpe?g|gif|webp)$/.test(file))
  );
}

/**
 * Whether a diff is text alone: documentation files, none of which Tailwind scans (it reads Markdown
 * under its sources too). An unreadable diff or an unknown scan is not.
 */
export function isTextOnly(
  changed: readonly string[] | undefined,
  tailwindScans: ((file: string) => boolean) | undefined,
): boolean {
  return (
    tailwindScans !== undefined &&
    changed !== undefined &&
    changed.length > 0 &&
    changed.every((file) => isDocsFile(file) && !tailwindScans(file))
  );
}

/** What the browser planner reads of a diff: nothing of a text-only one, wherever its files lie. */
export function browserPlannedFiles(
  changed: readonly string[] | undefined,
  tailwindScans: ((file: string) => boolean) | undefined,
): readonly string[] | undefined {
  return isTextOnly(changed, tailwindScans) ? [] : changed;
}

/**
 * Modules whose one unresolved import is gitignored private code under `vendor/`, which no diff can
 * change and no CI checkout holds; the contract bundle swaps it for a stand-in. Every other
 * unresolved import counts as unknown (fast-tier.test.ts holds the exception to its import).
 */
export const UNTRACKED_IMPORTS: Readonly<Record<string, string>> = {
  'lib/inventory/wholesaler-reader.ts': '@/vendor/wholesaler-reader/src/index',
};

const repositoryPath = (repositoryRoot: string, path: string): string =>
  relative(repositoryRoot, path).split(sep).join('/');
const inRepository = (root: string): boolean => root !== '' && root !== '..' && !root.startsWith('../');
/** Whether `root` holds `file`; the repository root, or a root above it, holds every file. */
const holds = (root: string, file: string): boolean =>
  !inRepository(root) || file === root || file.startsWith(`${root}/`);

/**
 * Whether Tailwind scans a repository file for class names under `stylesheet` (the text of
 * `app/globals.css`), as the contract runner compiles and scans it. A scanned file, Markdown
 * included, can change the stylesheet every contract renders with, even outside the bundle (a
 * class name built at run time). Tailwind's installed scanner says which files it reads: an explicit
 * file inside an excluded directory, for one, and the rule differs between Tailwind versions. A file the change deleted counts as scanned when any
 * source's fixed path holds it, whatever the exclusions. Undefined, so every file counts as
 * scanned, when automatic detection stays on or the stylesheet does not compile.
 */
export async function tailwindScan(
  stylesheet: string,
  repositoryRoot: string,
): Promise<((file: string) => boolean) | undefined> {
  let compiled: Awaited<ReturnType<typeof compile>>;
  try {
    compiled = await compile(stylesheet, { base: join(repositoryRoot, 'app'), onDependency() {} });
  } catch (error) {
    // -- Undefined conservatively treats every file as scanned, so no affected checks are omitted.
    console.warn(
      `[fast-tier] app/globals.css does not compile, so every file counts as scanned: ${error instanceof Error ? error.message : error}`,
    );
    return undefined;
  }
  if (compiled.root !== 'none') return undefined;
  const scanned = new Set(
    new Scanner({ sources: compiled.sources }).files.map((file) => repositoryPath(repositoryRoot, file)),
  );
  const sourceRoots = compiled.sources
    .filter((source) => !source.negated)
    .map((source) => {
      const glob = source.pattern.search(/[*?{}[\]]/);
      const fixed =
        glob < 0 ? source.pattern : source.pattern.slice(0, source.pattern.lastIndexOf('/', glob) + 1);
      return repositoryPath(repositoryRoot, resolve(source.base, fixed));
    });
  return (file) =>
    scanned.has(file) ||
    (!existsSync(join(repositoryRoot, file)) && sourceRoots.some((root) => holds(root, file)));
}

/** What running `roots` loads through imports, product code included, and whether an import was unresolved. */
export function closure(
  graph: ReadonlyMap<string, readonly string[]>,
  roots: readonly string[],
): { files: Set<string>; unresolved: boolean } {
  const files = new Set<string>();
  let unresolved = false;
  const pending = [...roots];
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (files.has(file)) continue;
    files.add(file);
    for (const dependency of graph.get(file) ?? []) {
      if (dependency !== UNKNOWN_IMPORT_DEPENDENCY) pending.push(dependency);
      else if (!Object.hasOwn(UNTRACKED_IMPORTS, file)) unresolved = true;
    }
  }
  return { files, unresolved };
}

/**
 * The contract runner, the fixtures it bundles and their stand-ins. The build finds fixtures by file
 * name and puts stand-ins in place of app modules, and a spec opens its fixture by name, so no import
 * leads to them: whatever any of them reaches can break any area. The merge queue then compares the
 * builds before and after the change and keeps the specs whose own fixture differs
 * (component-specs.ts).
 */
const isContractHarness = (file: string): boolean =>
  file.startsWith('tests/ui-contracts/') && !file.endsWith('.spec.ts');
/** What the SQL job runs besides the assertions: the SQL runner, the generated types' check, the advisors and the demo seeder. */
const SQL_HARNESS = [
  'scripts/run-sql-assertions.ts',
  'scripts/generate-supabase-types.ts',
  'scripts/check-local-advisors.ts',
  'scripts/seed-demo-data.ts',
];
/** Fast-tier entry points beyond the groups' own test files. */
export const fastTierGraphRoots = (files: Iterable<string>): string[] => [
  ...[...files].filter(isContractHarness),
  ...SQL_HARNESS,
];

const GENERATED_TYPES = 'packages/database-types/database.types.ts';
/** The registries whose rows define the SQL groups and the component areas (ci-plan.ts, `REGISTRY_ROWS`). */
const GROUP_REGISTRIES = ['lib/testing/selection/test-groups.ts', 'lib/testing/selection/component-areas.ts'];
/** The registry whose rows are the SQL groups' file lists; its rows change only which SQL assertions run. */
const SQL_FILE_LISTS = 'lib/testing/selection/sql-file-lists.ts';

/**
 * Which component, unit, SQL and static groups a CI run needs for its diff, as `test:verify`
 * decides locally from their inputs. It fails open: an unreadable diff or a full run
 * (`fullReason`) takes every group, and a tooling input every group of the kinds its jobs run
 * (`everyGroupOf`). Component areas run for their own specs and what
 * those load, and all of them for a change the contract runner or bundle reaches, any stylesheet or
 * file Tailwind scans, the contracts' support, or an unresolved import. SQL groups run for their own files, and all of them for any other
 * change under `supabase/`, the generated types or the SQL job's scripts. The unit suite runs in
 * every plan with code, because its convention tests read the repository at run time, as do Lint and
 * the static gates, except the dependency audit: only a full run, an unreadable diff and a change to
 * its inputs ask for new advisories (`changedDependencyInputs`). A diff of text alone (`isTextOnly`) runs the gates
 * that read text and the unit tests that read a changed file (scripts/ci/text-tests.ts).
 */
type FastTierDiff = {
  /** The whole diff, the files of `lintOnly` among them. */
  changedFiles: readonly string[] | undefined;
  /** Dependency files that moved only lint or type packages: they select the static gates alone. */
  lintOnly: readonly string[];
  /** Why this is a full run, or undefined; `fullReason` also names a diff that takes every group. */
  fullRun: string | undefined;
  fullReason: string | undefined;
  everyGroupOf: Readonly<Partial<Record<'ui' | 'sql' | 'static', string>>>;
  rowChanges: readonly string[];
};

type FastTierInputs = {
  subprocessInputs?: readonly string[];
  groups: readonly FastTierGroup[];
  graph: ReadonlyMap<string, readonly string[]>;
  /** `tailwindScan` of `app/globals.css`; undefined counts every file as scanned. */
  tailwindScans: ((file: string) => boolean) | undefined;
  /**
   * What each contract spec loads besides its imports (`readSpecFiles`), asked for only when a diff
   * needs it. It gets the changed files, for a spec can also load one the diff deleted. Undefined when
   * the specs cannot be read.
   */
  specFiles: (changed: readonly string[]) => ReadonlyMap<string, SpecFiles | undefined> | undefined;
};

/** Reuse the import closures when planning more than one diff against a tree. */
export function prepareFastTier(input: FastTierInputs): (diff: FastTierDiff) => FastTierPlan {
  const componentHarness = closure(input.graph, [...input.graph.keys()].filter(isContractHarness));
  const sqlHarness = closure(input.graph, SQL_HARNESS);
  const componentAreas = input.groups
    .filter((group) => group.kind === 'ui')
    .map((group) => ({ group, imports: closure(input.graph, group.files) }));
  const unitInputs = closure(input.graph, [
    ...input.groups.filter((group) => group.kind === 'unit').flatMap((group) => group.files),
    ...(input.subprocessInputs ?? []),
  ]).files;
  return (diff) =>
    planFastTier({ ...input, ...diff }, componentHarness, sqlHarness, componentAreas, unitInputs);
}

/** @internal One-off entry point for planner contract tests. */
export function fastTierPlan(input: FastTierInputs & FastTierDiff): FastTierPlan {
  return prepareFastTier(input)(input);
}

/** Asks the whole diff: a new lint or type package can carry an advisory too. */
const auditsPackages = ({ fullRun, changedFiles }: FastTierDiff): boolean =>
  fullRun !== undefined || changedFiles === undefined || changedDependencyInputs(changedFiles).length > 0;

function planFastTier(
  input: FastTierInputs & FastTierDiff,
  componentHarness: ReturnType<typeof closure>,
  sqlHarness: ReturnType<typeof closure>,
  componentAreas: readonly { group: FastTierGroup; imports: ReturnType<typeof closure> }[],
  unitInputs: ReadonlySet<string>,
): FastTierPlan {
  const reasons: Record<string, string> = {};
  const pathSelections = new Set<string>();
  let wholeAreas: string | undefined;
  const take: Take = (groups, reason, matched = true) => {
    for (const group of groups) {
      reasons[group.id] ??= reason;
      if (matched) pathSelections.add(group.id);
    }
  };
  const ofKind = (kind: string): FastTierGroup[] => input.groups.filter((group) => group.kind === kind);
  const changed = input.changedFiles?.filter((file) => !input.lintOnly.includes(file));
  const lint = input.groups.filter((group) => group.id === LINT);
  const gates = ofKind('static').filter(
    (group) => group.id !== LINT && (auditsPackages(input) || group.id !== ADVISORY_GROUP_ID),
  );
  const unitFile = changed?.find(
    (file) => unitInputs.has(file) || UNIT_SCRIPT_PATHS.has(file) || file === 'bunfig.toml',
  );
  const scans = input.tailwindScans;
  const textOnly =
    input.fullReason === undefined &&
    Object.keys(input.everyGroupOf).length === 0 &&
    isTextOnly(changed, scans);
  if (textOnly) {
    const textGates = gates.filter((group) => TEXT_GATES.includes(group.id));
    take(textGates, 'Only text changed', false);
    return {
      components: [],
      unit: [],
      sql: [],
      static: textGates.map((group) => group.id),
      lint: [],
      reasons,
      textOnly,
      pathSelections,
      wholeAreas,
    };
  }
  if (unitFile) take(ofKind('unit'), `Unit tests or their inputs changed (${unitFile})`);
  else take(ofKind('unit'), 'Unit suite: its convention tests read the repository at run time', false);
  take(lint, 'Lint runs in every plan with code', false);
  if (changed === undefined || input.fullReason !== undefined) {
    const reason = input.fullReason ?? 'The diff against the base could not be read';
    for (const kind of ['ui', 'sql']) take(ofKind(kind), reason, false);
    take(gates, reason, false);
  } else {
    for (const [kind, reason] of Object.entries(input.everyGroupOf))
      take(kind === 'static' ? gates : ofKind(kind), reason, false);
    take(gates, 'Static gates run in every plan with code', false);
    const restyled = changed.find((file) => !scans || scans(file));
    if (restyled) take(ofKind('ui'), `Tailwind scans it for class names (${restyled})`, scans !== undefined);
    // Otherwise documentation reaches no bundle, database or component, so only code changes select them.
    const code = changed.filter((file) => !isDocsFile(file));
    const registry = input.rowChanges.find((file) => GROUP_REGISTRIES.includes(file));
    selectComponents(componentAreas, componentHarness, code, registry, take);
    wholeAreas = selectReaders(ofKind('ui'), reasons, code, input.specFiles, take);
    const sqlRegistries = [registry, ...input.rowChanges.filter((file) => file === SQL_FILE_LISTS)];
    selectSql(ofKind('sql'), sqlHarness, code, sqlRegistries, take);
  }
  const selected = (kind: string): string[] =>
    input.groups.filter((group) => group.kind === kind && group.id in reasons).map((group) => group.id);
  return {
    components: selected('ui'),
    unit: selected('unit'),
    sql: selected('sql'),
    static: gates.filter((group) => group.id in reasons).map((group) => group.id),
    lint: lint.map((group) => group.id),
    reasons,
    textOnly,
    pathSelections,
    wholeAreas,
  };
}

type Take = (groups: readonly FastTierGroup[], reason: string, matched?: boolean) => void;

function selectComponents(
  areas: readonly { group: FastTierGroup; imports: ReturnType<typeof closure> }[],
  harness: ReturnType<typeof closure>,
  changed: readonly string[],
  registry: string | undefined,
  take: Take,
): void {
  const groups = areas.map(({ group }) => group);
  const shared = changed.find(
    (file) =>
      harness.files.has(file) || isContractHarness(file) || file.endsWith('.css') || file === registry,
  );
  // An import loads a module, never documentation, so an unresolved one matters only beside a code change.
  if (harness.unresolved && changed.length)
    take(groups, 'The contract bundle has an unresolved import', false);
  if (shared) take(groups, `Contract bundle, runner, support or stylesheet changed (${shared})`);
  for (const { group, imports } of areas) {
    const file = changed.find((candidate) => imports.files.has(candidate));
    if (file) take([group], `Its specs or what they import changed (${file})`);
    else if (imports.unresolved && changed.length)
      take([group], 'Its specs have an unresolved import', false);
  }
}

/**
 * Selects the areas with a spec that loads a changed file by its path, or a path the code does not tell.
 * Neither says that a test covers the file: some specs name a folder that holds most of the repository.
 * Specs that cannot be read select every area, and the reason returned keeps them all whole.
 */
function selectReaders(
  areas: readonly FastTierGroup[],
  taken: Readonly<Record<string, string>>,
  changed: readonly string[],
  read: FastTierInputs['specFiles'],
  take: Take,
): string | undefined {
  const groups = areas.filter(({ id }) => !(id in taken));
  if (!groups.length || !changed.length) return undefined;
  const specFiles = read(changed);
  if (!specFiles) {
    const reason = 'The files the contract specs load could not be read';
    take(groups, reason, false);
    return reason;
  }
  for (const group of groups) {
    const specs = group.files.map((spec) => specFiles.get(spec));
    const file = changed.find((candidate) =>
      specs.some((spec) => spec?.modules.has(candidate) || spec?.data.has(candidate)),
    );
    if (file) take([group], `Its specs load it by its path (${file})`, false);
    else if (specs.some((spec) => !spec || spec.anything))
      take([group], 'One of its specs loads a path only its run knows', false);
  }
  return undefined;
}

function selectSql(
  groups: readonly FastTierGroup[],
  harness: ReturnType<typeof closure>,
  changed: readonly string[],
  registries: readonly (string | undefined)[],
  take: Take,
): void {
  if (harness.unresolved && changed.length)
    take(groups, "The SQL job's scripts have an unresolved import", false);
  for (const file of changed) {
    const owners = groups.filter((group) => group.files.includes(file));
    if (owners.length) take(owners, `Its assertions changed (${file})`);
    else if (
      file.startsWith('supabase/') ||
      file === GENERATED_TYPES ||
      registries.includes(file) ||
      harness.files.has(file)
    )
      take(groups, `Schema, generated types or the SQL job's scripts changed (${file})`);
  }
}
