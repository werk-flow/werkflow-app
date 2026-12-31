import { execFileSync, spawnSync } from 'node:child_process';
import ts from 'typescript';
import { z } from 'zod';
import { casesWithoutReason, MINIMUM_REASON_LENGTH } from '../../conventions/register-reasons';
import { routeOfPage } from '../../conventions/route-groups';

// The ratchet behind every list the repository calls shrink-only: debt,
// assertion ceilings, and registries whose entries may leave but never join.
// An exception that is right for good is no debt: its register stays out of
// here, and its own test demands a reason (lib/conventions/register-reasons.ts).
// Each list's own test compares it with the current code only, so
// raising a file's assertions and its ceiling together, or adding a
// finding and its exception together, would pass it. This module compares
// each list with its version at the publication base instead: a new entry or
// a raised ceiling is refused, a removed entry or a lowered ceiling passes.
// lib/testing/publication/shrink-only-lists.test.ts runs it in every unit run
// against the merge base with main, so CI's unit job judges each pull request
// against the branch it merges into. Nothing waives a refusal: the code is fixed
// instead (testing.md, "Grow a shrink-only list").
// Lab references ratchet through scripts/lab-counts.ts instead. A list with
// `direction: 'grow'` ratchets the other way: entries may join, never leave,
// as the converted screen files of the drift guard (docs/technical/drift-guard.md).
// Code that moves takes its entries along: `movesWithFile` for debt that counts each case, `heldBack` for a
// converted file that is renamed or deleted, or a screen that is gone (`removedViews` says why when its page
// stays), and `heldBy` for an entry that lives as long as one file.

/** A list's entries: a key, with its ceiling where the entry carries one. */
export type ListEntries = ReadonlyMap<string, number | null>;

type Extractor =
  /** `reason`: only the entries that carry this reason; the file's others are no debt. */
  | { readonly kind: 'json'; readonly path: readonly string[]; readonly reason?: string }
  | { readonly kind: 'variable'; readonly name: string }
  | { readonly kind: 'numeric-exports' }
  | { readonly kind: 'sql-object'; readonly name: string };

export type ShrinkOnlyList = {
  readonly id: string;
  readonly file: string;
  /** A folder, with its closing slash, whose page files hold more of the list's entries (`pageEntries`). */
  readonly folder?: string;
  readonly extract: Extractor;
  /** `grow`: entries may join and never leave. Shrink-only when unnamed. */
  readonly direction?: 'grow';
  /** The file a grow-only entry stands for: the entry is its key alone, and leaves only when the file is deleted. */
  readonly heldBy?: (key: string) => string;
  /** The file whose list a grow-only entry started on: an entry that still stands there may not leave. */
  readonly startedOn?: string;
  /** The file that says, by its screen, why a view is gone although its page stays (`removedViewProblems`). */
  readonly removedViews?: string;
  /** The file whose COMPANY_SCREENS give each screen its route (`leftWithItsPage`). */
  readonly routes?: string;
  /**
   * An entry may follow its code into a new file (`movedEntries`) only where the check counts every case, as a
   * number per file or a numbered fingerprint: an entry that excuses a whole file, or a name however often it
   * occurs, could take a second case along unseen. Never set it on a list that guards the database, a
   * permission or money.
   */
  readonly movesWithFile?: true;
  /** A number that every new subject brings (a journey's clicks): its first one joins, and each only falls. */
  readonly firstCountJoins?: true;
};

/** Properties that explain an entry; editing them is not growth. */
const EXPLANATION_KEYS = new Set(['reason', 'reasons', 'bound']);

const variable = (
  id: string,
  file: string,
  name: string,
  rules: Pick<ShrinkOnlyList, 'direction' | 'heldBy'> = {},
): ShrinkOnlyList => ({ id, file, extract: { kind: 'variable', name }, ...rules });

export const SHRINK_ONLY_LISTS: readonly ShrinkOnlyList[] = [
  {
    id: 'interaction audit breaches',
    file: 'lib/testing/interaction-audit/baseline.json',
    extract: { kind: 'json', path: [] },
  },
  {
    id: 'skeleton geometry route exclusions',
    file: 'lib/testing/skeleton-geometry/excluded-routes.json',
    extract: { kind: 'json', path: [] },
  },
  {
    id: 'skeleton geometry breaches',
    file: 'lib/testing/skeleton-geometry/baseline.json',
    extract: { kind: 'json', path: [] },
  },
  ...['pills', 'darkColors'].map(
    (kind): ShrinkOnlyList => ({
      id: `UI status styles ${kind}`,
      file: 'eslint-rules/ui-status-style-ratchet.json',
      extract: { kind: 'json', path: [kind] },
      movesWithFile: true,
    }),
  ),
  ...['boxes', 'headings', 'nestedCards'].map(
    (kind): ShrinkOnlyList => ({
      id: `UI composition ${kind}`,
      file: 'eslint-rules/ui-composition-ratchet.json',
      extract: { kind: 'json', path: [kind] },
      movesWithFile: true,
    }),
  ),
  // Rule 7 of the drift guard (lib/testing/drift/screen-table.ts): a page file takes its screens off it. The
  // next list keeps every page file's screens, so none comes back.
  {
    id: 'unconverted screens',
    file: 'lib/testing/drift/unconverted-screens.json',
    extract: { kind: 'json', path: [] },
  },
  // Rule 1 of the drift guard (eslint-rules/ui-rules.mjs, ui/pattern-parts-only): the files a converted
  // screen is held to only grow, and the breaches they still carry only shrink.
  {
    id: 'converted screen files',
    file: 'lib/testing/drift/converted-files.json',
    folder: 'lib/testing/drift/converted/',
    extract: { kind: 'json', path: [] },
    direction: 'grow',
    startedOn: 'lib/testing/drift/unconverted-screens.json',
    removedViews: 'lib/testing/drift/removed-views.json',
    routes: 'tests/audit/support/company/screens.ts',
  },
  {
    id: 'pattern parts exceptions',
    file: 'eslint-rules/pattern-parts-ratchet.json',
    extract: { kind: 'json', path: [] },
    movesWithFile: true,
  },
  {
    id: 'filled primary actions',
    file: 'lib/ui/primary-actions-baseline.json',
    extract: { kind: 'json', path: [] },
  },
  // Clicks per daily journey (lib/testing/journey-clicks.ts): a reference may only fall. Under any
  // name, the lowest count of a role's flow only falls (lib/testing/journey-successors.ts).
  {
    id: 'journey clicks',
    file: 'lib/testing/journey-clicks.json',
    extract: { kind: 'json', path: [] },
    firstCountJoins: true,
  },
  // Only the writes that should become optimistic are debt; one that waits for another reason may join.
  {
    id: 'pending-only writes that should be optimistic',
    file: 'lib/conventions/pending-only-writes.json',
    extract: { kind: 'json', path: [], reason: 'baseline' },
  },
  {
    id: 'create placement breaches',
    file: 'lib/conventions/create-placement-baseline.json',
    extract: { kind: 'json', path: [] },
  },
  {
    id: 'lab shifts after usable',
    file: 'lib/testing/lab-shift-baseline.json',
    extract: { kind: 'json', path: [] },
  },
  {
    id: 'domain status mappings',
    file: 'lib/ui/status-map-baseline.json',
    extract: { kind: 'json', path: [] },
  },
  {
    id: 'forbidden action breaches',
    file: 'lib/ui/forbidden-action-baseline.json',
    extract: { kind: 'json', path: [] },
  },
  variable(
    'reviewed-set action gaps',
    'lib/conventions/reviewed-set-actions.test.ts',
    'EXISTING_REVIEWED_SET_GAPS',
  ),
  {
    id: 'live view table gaps',
    file: 'lib/conventions/live-view-table-gaps.json',
    extract: { kind: 'json', path: [] },
  },
  {
    id: 'unpinned test clocks',
    file: 'eslint-rules/unpinned-clock-ratchet.json',
    extract: { kind: 'json', path: [] },
    movesWithFile: true,
  },
  {
    id: 'type assertion ratchet',
    file: 'eslint-rules/type-assertion-ratchet.json',
    extract: { kind: 'json', path: [] },
    movesWithFile: true,
  },
  {
    id: 'whole-page lookup ratchet',
    file: 'eslint-rules/visible-page-lookup-ratchet.json',
    extract: { kind: 'json', path: [] },
    movesWithFile: true,
  },
  {
    id: 'missing boundary fixtures',
    file: 'lib/security/boundary-coverage-exceptions.json',
    extract: { kind: 'json', path: ['missing'] },
  },
  {
    id: 'unclaimed retry keys',
    file: 'lib/conventions/unclaimed-retry-keys.json',
    extract: { kind: 'json', path: [] },
  },
  {
    id: 'unchecked member reads',
    file: 'lib/conventions/unchecked-member-reads.json',
    extract: { kind: 'json', path: [] },
  },
  variable(
    'reviewed member reads',
    'lib/conventions/effective-member-checks.test.ts',
    'MEMBER_READ_EXEMPTIONS',
  ),
  variable(
    'reviewed unclaimed retry keys',
    'lib/conventions/database-function-races.test.ts',
    'RETRY_KEY_EXEMPTIONS',
  ),
  variable(
    'client refresh visibility breaches',
    'lib/conventions/read-error-visibility.test.ts',
    'EXISTING_CLIENT_VISIBILITY_BREACHES',
  ),
  variable(
    'failed reads answered as absence',
    'lib/conventions/read-error-visibility.test.ts',
    'FAILED_READS_ANSWERED_AS_ABSENCE',
  ),
  variable('reads without a body', 'lib/conventions/read-error-visibility.test.ts', 'BODYLESS_READS'),
  variable(
    'legacy SQL business dates',
    'lib/conventions/database-business-dates.test.ts',
    'LEGACY_BUSINESS_DATES',
  ),
  variable('known duplicate helpers', 'lib/conventions/duplicate-helpers.test.ts', 'KNOWN_DUPLICATE_HELPERS'),
  variable('known renamed copies', 'lib/conventions/duplicate-helpers.test.ts', 'KNOWN_RENAMED_COPIES'),
  variable('known erased copies', 'lib/conventions/duplicate-helpers.test.ts', 'KNOWN_ERASED_COPIES'),
  variable('known duplicate types', 'lib/conventions/duplicate-helpers.test.ts', 'KNOWN_DUPLICATE_TYPES'),
  variable('known renamed types', 'lib/conventions/duplicate-helpers.test.ts', 'KNOWN_RENAMED_TYPES'),
  variable(
    'action result shape exceptions',
    'lib/conventions/action-failure-shape.test.ts',
    'REVIEWED_RESULT_EXCEPTIONS',
  ),
  variable('delayed refresh sites', 'lib/realtime/debounce-ownership.test.ts', 'DELAYED_REFRESH_SITES'),
  variable('unlimited rate-limit sites', 'lib/security/rate-limit-inventory.test.ts', 'REVIEWED_UNLIMITED'),
  variable('closed-history count reads', 'lib/attention/count-volume.test.ts', 'HISTORY_READS'),
  {
    id: 'legacy definer breaches',
    file: 'supabase/tests/security_boundaries.sql',
    extract: { kind: 'sql-object', name: 'legacy_definer_breaches' },
  },
  // The browser journeys every product change runs. A journey leaves only together with its golden group.
  variable('critical journeys', 'lib/testing/selection/change-triggers.ts', 'CRITICAL_JOURNEYS', {
    direction: 'grow',
    heldBy: (key) => {
      const group = /^golden:(.+)$/.exec(key)?.[1];
      if (!group) throw new Error(`"${key}" is no golden group, so no spec file can hold it.`);
      return `tests/golden/${group}.spec.ts`;
    },
  }),
  variable('role denial groups', 'lib/testing/selection/change-triggers.ts', 'ROLE_DENIAL_GROUPS'),
  variable('interval files', 'eslint.config.mjs', 'intervalAllowList'),
  variable('derived-state effects', 'eslint.config.mjs', 'derivedStateEffectExceptions'),
  // What WerkFlow KI's flows may send (check 1 of werk-flow/werkflow-planning#20).
  variable('KI transfer ceilings', 'lib/ai/live/transfer-budget.test.ts', 'TRANSFER_CEILINGS'),
  {
    id: 'browser wait registry',
    file: 'tests/golden/support/timeouts.ts',
    extract: { kind: 'numeric-exports' },
  },
];

/** What the ratchet and the design comparison read of a folder of page files, each by its path. */
export const PAGE_FILES = z.record(
  z.string(),
  z.object({ screens: z.array(z.string()), files: z.array(z.string()) }),
);

type Entries = Map<string, number | null>;

function addValue(entries: Entries, key: string, value: unknown): void {
  if (typeof value === 'number') entries.set(key, value);
  else entries.set(key, null);
  if (Array.isArray(value)) {
    for (const item of value) addValue(entries, `${key}#${itemKey(item)}`, null);
  } else if (value !== null && typeof value === 'object') {
    for (const [name, inner] of Object.entries(value)) {
      if (!EXPLANATION_KEYS.has(name)) addValue(entries, `${key}.${name}`, inner);
    }
  }
}

/** An array item's key: a string itself, an object the strings of its identifying properties. */
function itemKey(item: unknown): string {
  if (typeof item !== 'object' || item === null) return String(item);
  return Object.entries(item)
    .filter(([name, value]) => !EXPLANATION_KEYS.has(name) && typeof value === 'string')
    .map(([, value]) => String(value))
    .join('#');
}

/** A literal's plain value; anything computed counts as a string, so its key still counts. */
function literalValue(node: ts.Expression): unknown {
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node))
    return literalValue(node.expression);
  if (ts.isNumericLiteral(node)) return Number(node.text.replaceAll('_', ''));
  if (ts.isBinaryExpression(node)) return arithmetic(node);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literalValue);
  if (ts.isNewExpression(node) && node.arguments?.[0]) return literalValue(node.arguments[0]);
  if (ts.isObjectLiteralExpression(node)) {
    return Object.fromEntries(
      node.properties.flatMap((property) => {
        if (ts.isPropertyAssignment(property))
          return [[property.name.getText().replace(/^['"]|['"]$/g, ''), literalValue(property.initializer)]];
        if (ts.isShorthandPropertyAssignment(property)) return [[property.name.text, 'shorthand']];
        // A spread adds entries this extractor cannot list: its own key makes it growth.
        if (ts.isSpreadAssignment(property)) return [[`...${property.expression.getText()}`, 'spread']];
        return [];
      }),
    );
  }
  return node.getText();
}

/** `60 * 1000`: a ceiling written as arithmetic of literals; anything else counts as its text. */
function arithmetic(node: ts.BinaryExpression): unknown {
  const left = literalValue(node.left);
  const right = literalValue(node.right);
  if (typeof left !== 'number' || typeof right !== 'number') return node.getText();
  if (node.operatorToken.kind === ts.SyntaxKind.AsteriskToken) return left * right;
  if (node.operatorToken.kind === ts.SyntaxKind.PlusToken) return left + right;
  if (node.operatorToken.kind === ts.SyntaxKind.MinusToken) return left - right;
  return node.getText();
}

function parse(file: string, text: string): ts.SourceFile {
  const kind = file.endsWith('.mjs')
    ? ts.ScriptKind.JS
    : file.endsWith('x')
      ? ts.ScriptKind.TSX
      : ts.ScriptKind.TS;
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

/** The plain value of a variable's literal; undefined when the file declares no such variable. */
export function variableValue(file: string, text: string, name: string): unknown {
  let initializer: ts.Expression | undefined;
  ts.forEachChild(parse(file, text), function visit(node) {
    if (initializer) return;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
      initializer = node.initializer;
      return;
    }
    ts.forEachChild(node, visit);
  });
  return initializer && literalValue(initializer);
}

function variableEntries({ file, heldBy }: ShrinkOnlyList, text: string, name: string): Entries | null {
  const value = variableValue(file, text, name);
  // A computed list (`Object.freeze(...)`, a call) has no entries to read: it counts as no list.
  if (value === null || typeof value !== 'object') return null;
  const entries: Entries = new Map();
  if (Array.isArray(value)) for (const item of value) addValue(entries, itemKey(item), item);
  else for (const [key, inner] of Object.entries(value)) addValue(entries, key, heldBy ? null : inner);
  return entries;
}

function numericExports(file: string, text: string): Entries {
  const entries: Entries = new Map();
  for (const statement of parse(file, text).statements) {
    if (!ts.isVariableStatement(statement)) continue;
    if (!statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
    for (const declaration of statement.declarationList.declarations) {
      // Every exported constant counts; a value that is no literal number has no ceiling to compare.
      const value = declaration.initializer && literalValue(declaration.initializer);
      if (ts.isIdentifier(declaration.name))
        entries.set(declaration.name.text, typeof value === 'number' ? value : null);
    }
  }
  return entries;
}

const reasonOf = (entry: unknown): unknown =>
  typeof entry === 'object' && entry !== null && 'reason' in entry ? entry.reason : undefined;

function jsonEntries(text: string, path: readonly string[], reason?: string): Entries | null {
  let value: unknown = JSON.parse(text);
  for (const key of path) {
    if (value === null || typeof value !== 'object' || !(key in value)) return null;
    value = Object.entries(value).find(([name]) => name === key)?.[1];
  }
  if (value === null || typeof value !== 'object') return null;
  const entries: Entries = new Map();
  if (Array.isArray(value)) for (const item of value) addValue(entries, itemKey(item), item);
  else
    for (const [key, inner] of Object.entries(value))
      if (reason === undefined || reasonOf(inner) === reason) addValue(entries, key, inner);
  return entries;
}

/**
 * The keys of `<name> constant jsonb := jsonb_build_object('key', value, ...)` in a SQL file: the
 * first literal of every key argument. A key that is no literal counts by its text.
 */
function sqlObjectKeys(text: string, name: string): Entries | null {
  const opening = `${name} constant jsonb := jsonb_build_object(`;
  const start = text.indexOf(opening);
  if (start < 0) return null;
  const entries: Entries = new Map();
  let argument = 0;
  let argumentText = '';
  let depth = 0;
  const closeArgument = (): void => {
    const key = argumentText.trim();
    if (argument % 2 === 0 && key)
      entries.set(/^'(?:[^']|'')*'$/.test(key) ? key.slice(1, -1).replaceAll("''", "'") : key, null);
    argument += 1;
    argumentText = '';
  };
  for (let at = start + opening.length; at < text.length; at += 1) {
    const char = text[at] ?? '';
    if (char === "'") {
      // A SQL literal, with '' for a quote inside it.
      let end = at + 1;
      while (end < text.length && !(text[end] === "'" && text[end + 1] !== "'"))
        end += text[end] === "'" ? 2 : 1;
      argumentText += text.slice(at, end + 1);
      at = end;
    } else if (char === '(') {
      depth += 1;
      argumentText += char;
    } else if (char === ')' && depth === 0) {
      closeArgument();
      return entries;
    } else if (char === ')') {
      depth -= 1;
      argumentText += char;
    } else if (char === ',' && depth === 0) closeArgument();
    else argumentText += char;
  }
  return null;
}

/** The list's entries in one version of its file, or `null` when the file or the list is absent. */
export function listEntries(list: ShrinkOnlyList, text: string | null): ListEntries | null {
  if (text === null) return null;
  if (list.extract.kind === 'json') return jsonEntries(text, list.extract.path, list.extract.reason);
  if (list.extract.kind === 'numeric-exports') return numericExports(list.file, text);
  if (list.extract.kind === 'sql-object') return sqlObjectKeys(text, list.extract.name);
  return variableEntries(list, text, list.extract.name);
}

/**
 * The entries of the page files of a folder (lib/testing/drift/converted.ts), read as `folderText` gives
 * them: each screen with its files, keyed as in a file that lists files by screen.
 */
function pageEntries(text: string): Entries {
  const entries: Entries = new Map();
  for (const { screens, files } of Object.values(PAGE_FILES.parse(JSON.parse(text))))
    for (const screen of screens) addValue(entries, screen, files);
  return entries;
}

/** The entries of a list's file and of its folder, or `null` when the file or the list is absent. */
function entriesAt(list: ShrinkOnlyList, read: (path: string) => string | null): ListEntries | null {
  const entries = listEntries(list, read(list.file));
  const pages = entries && list.folder ? read(list.folder) : null;
  return entries && pages !== null ? new Map([...entries, ...pageEntries(pages)]) : entries;
}

/** A file, alone or with the fingerprint of one case and its number among equals: `a.tsx:<hash>:2`. */
const FILE_CASE = /^(.+?\.(?:tsx?|mjs))(?:(:[0-9a-f]{16}):\d+)?$/;

/** The file of an entry that counts one or more cases, and what it counts there; undefined for any other entry. */
function countedCase(key: string, value: number | null): { file: string; what: string } | undefined {
  const [, file, fingerprint] = FILE_CASE.exec(key) ?? [];
  if (file === undefined || (fingerprint === undefined) !== (value !== null)) return undefined;
  if (value !== null && !(Number.isInteger(value) && value > 0)) return undefined;
  return { file, what: fingerprint ?? 'count' };
}

/**
 * The new entries that only followed their code into a file the base lacks: the same case in the same
 * amount left another file of the list. A file the base has takes none, because one class stands in many
 * files, and a repaired entry would pay for an unrelated new one.
 */
function movedEntries(
  base: ListEntries,
  current: ListEntries,
  isNewFile: (file: string) => boolean,
): ReadonlySet<string> {
  const amount = (value: number | null | undefined): number =>
    value === undefined ? 0 : Math.max(0, value ?? 1);
  const left = new Map<string, number>();
  for (const [key, value] of base) {
    const held = countedCase(key, value);
    if (!held) continue;
    const gone = Math.max(0, amount(value) - amount(current.get(key)));
    left.set(held.what, (left.get(held.what) ?? 0) + gone);
  }
  const moved = new Set<string>();
  for (const [key, value] of current) {
    const joined = base.has(key) ? undefined : countedCase(key, value);
    if (!joined || !isNewFile(joined.file)) continue;
    const rest = (left.get(joined.what) ?? 0) - amount(value);
    if (rest < 0) continue;
    left.set(joined.what, rest);
    moved.add(key);
  }
  return moved;
}

const MOVE_REPAIR =
  ': fix it. An entry follows its code only into a file that is new in this pull request, while its old file’s entry falls by as much';

/**
 * Entries that joined the list or raised their ceiling since the base. A list
 * absent at the base is new and starts its own baseline.
 */
export function growthProblems(
  list: ShrinkOnlyList,
  base: ListEntries | null,
  current: ListEntries,
): string[] {
  if (base === null) return [];
  return [...current].flatMap(([key, value]) => {
    if (!base.has(key))
      return list.firstCountJoins && value !== null
        ? []
        : [`${list.id} (${list.file}) gained "${key}"${list.movesWithFile ? MOVE_REPAIR : ''}`];
    const ceiling = base.get(key);
    if (typeof ceiling === 'number' && typeof value !== 'number')
      return [
        `${list.id} (${list.file}) replaced the ceiling ${ceiling} of "${key}" with a value it cannot compare`,
      ];
    return typeof value === 'number' && typeof ceiling === 'number' && value > ceiling
      ? [`${list.id} (${list.file}) raised "${key}" from ${ceiling} to ${value}`]
      : [];
  });
}

type Changes = {
  /** Whether the base held the file and the current tree does not. */
  readonly isGone: (file: string) => boolean;
  /** The file a file of the base was renamed to. */
  readonly renamed: ReadonlyMap<string, string>;
  /** The entries that still stand on the list they started on; null for a list whose entries never leave. */
  readonly waiting: ListEntries | null;
  /** Why each removed view is gone, by its screen. */
  readonly reasons: Readonly<Record<string, string>>;
  /** Each screen's route at the base. */
  readonly routes: ReadonlyMap<string, string>;
};

/**
 * Whether the screen's page was deleted, or for a screen without a page any file of it. Screens that share their
 * files list each other's pages too: there the screen's route names its own.
 */
function leftWithItsPage(screen: string, base: ListEntries, { isGone, renamed, routes }: Changes): boolean {
  const files = [...base.keys()].flatMap((key) =>
    key.startsWith(`${screen}#`) ? [key.slice(screen.length + 1)] : [],
  );
  const pages = files.filter((path) => path.endsWith('/page.tsx'));
  const own = pages.length > 1 ? pages.filter((path) => routeOfPage(path) === routes.get(screen)) : pages;
  return (pages.length > 0 ? own : files).some((path) => isGone(path) && !renamed.has(path));
}

/**
 * Why an entry may not leave a grow-only list, or null when it may. A screen leaves once it is off the list it
 * started on too and its page was deleted (`leftWithItsPage`). A page that stays keeps all its screens, because
 * another role or state of it hides the missing one from every other check: a view that is really gone leaves
 * with a reason in the list's `removedViews`. `<screen>#<file>` leaves when the file is gone and git names no
 * successor; any other file stays with its screen, or with another one when its screen is gone.
 */
function heldBack(
  key: string,
  base: ListEntries,
  current: ListEntries,
  changes: Changes,
  { startedOn, removedViews }: ShrinkOnlyList,
): string | null {
  const { isGone, renamed, waiting, reasons } = changes;
  const [screen = '', file] = key.split('#');
  if (!waiting) return ': restore it';
  if (file === undefined) {
    if (waiting.has(screen)) return `, which ${startedOn} still names: a screen leaves both when it is gone`;
    return leftWithItsPage(screen, base, changes) || Object.hasOwn(reasons, screen)
      ? null
      : `, whose page was not deleted: restore it, or say in ${removedViews} why this role or state is gone`;
  }
  const successor = isGone(file) ? renamed.get(file) : file;
  if (successor === undefined) return null;
  const isListed = current.has(screen)
    ? current.has(`${screen}#${successor}`)
    : [...current.keys()].some((other) => other.endsWith(`#${successor}`));
  if (isListed) return null;
  return successor === file
    ? ', which was not deleted: list it again, under another screen if this one is gone'
    : `, which git sees renamed to "${successor}": list that file. If it is another one, delete and add in two pull requests`;
}

/** Whether the file an entry stands for is deleted; a renamed one keeps its entry under the new name. */
function leftWithItsFile(file: string, held: ReadonlySet<string>, changes: Changes): boolean {
  const successor = changes.renamed.get(file);
  return changes.isGone(file) && (successor === undefined || held.has(successor));
}

/**
 * Entries a grow-only list lost since the base, without those that may leave (`leftWithItsFile`, `heldBack`).
 * A list absent at the base is new and starts its own baseline.
 */
function lossProblems(
  list: ShrinkOnlyList,
  base: ListEntries | null,
  current: ListEntries,
  changes: Changes,
): string[] {
  if (base === null) return [];
  const { heldBy } = list;
  const held = new Set(heldBy && [...current.keys()].map(heldBy));
  return [...base.keys()].flatMap((key) => {
    if (current.has(key) || (heldBy && leftWithItsFile(heldBy(key), held, changes))) return [];
    const why = heldBy
      ? `: restore it, or list it under the new name when ${heldBy(key)} was renamed`
      : heldBack(key, base, current, changes, list);
    return why === null ? [] : [`${list.id} (${list.file}) lost "${key}"${why}`];
  });
}

const VIEW_REASONS = z.record(z.string(), z.string('A removed view needs its reason as text.'));
const SCREEN = z.object({ id: z.string(), route: z.string() });

/**
 * The route of each screen in one version of the company's screens. No check holds these to a readable shape, so
 * a screen that a call or a spread builds has no known route here, and never fails the comparison.
 */
function screenRoutes(file: string, text: string | null): ReadonlyMap<string, string> {
  const value = text === null ? null : variableValue(file, text, 'COMPANY_SCREENS');
  const screens: readonly unknown[] = Array.isArray(value) ? value : [];
  return new Map(
    screens.flatMap((screen): [string, string][] => {
      const { data } = SCREEN.safeParse(screen);
      return data && !Object.keys(screen ?? {}).some((key) => key.startsWith('...'))
        ? [[data.id, data.route]]
        : [];
    }),
  );
}

/**
 * What is wrong with the reasons for removed views. A reason holds exactly while its view is absent, so a view
 * that returns takes its reason away, and each removal needs a newly submitted explanation in the same diff.
 * Whether a reason is true is the reviewer's to judge (Tier 3): no register says which office role opens a page.
 */
function removedViewProblems(
  { id, removedViews }: ShrinkOnlyList,
  current: ListEntries,
  { reasons, waiting }: Changes,
): string[] {
  return [
    ...casesWithoutReason(reasons).map(
      (view) => `needs ${MINIMUM_REASON_LENGTH} or more characters that say why "${view}" is gone`,
    ),
    ...Object.keys(reasons)
      .filter((view) => current.has(view) || waiting?.has(view))
      .map((view) => `calls "${view}" gone, which is still a screen: delete that reason`),
  ].map((problem) => `${id} (${removedViews}) ${problem}`);
}

/** The merge base with main, the branch every pull request merges into: what the change adds to. */
export function publicationBase(repositoryRoot: string): string {
  return execFileSync('git', ['merge-base', 'HEAD', 'origin/main'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** The files git sees as renamed from a commit to `head` or the working tree, the new path by the old one. */
export function renamedFiles(
  repositoryRoot: string,
  base: string,
  head?: string,
): ReadonlyMap<string, string> {
  const fields = execFileSync(
    'git',
    [
      'diff',
      '--name-status',
      '--find-renames',
      '-l0',
      '--diff-filter=R',
      '-z',
      base,
      ...(head ? [head] : []),
    ],
    { cwd: repositoryRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).split('\0');
  // Each rename is three fields: its similarity, the old path and the new one.
  return new Map(
    fields.flatMap((field, index): [string, string][] =>
      index % 3 === 1 ? [[field, fields[index + 1] ?? '']] : [],
    ),
  );
}

/** A folder's JSON files as one JSON text: each one's content by its path. Null for a folder without any. */
export function folderText(files: readonly string[], read: (file: string) => string | null): string | null {
  const contents = files
    .filter((file) => file.endsWith('.json'))
    .map((file): [string, unknown] => [file, JSON.parse(read(file) ?? 'null')]);
  return contents.length ? JSON.stringify(Object.fromEntries(contents)) : null;
}

/**
 * A file's text in a commit, or null when the commit does not hold the path. A path that ends with a
 * slash is a folder of JSON files, read as `folderText` gives it.
 * Any other git failure throws, so a broken read never passes as a new list.
 */
export function committedFileText(repositoryRoot: string, commit: string, file: string): string | null {
  if (file.endsWith('/')) {
    const listed = spawnSync('git', ['ls-tree', '-z', '--name-only', commit, file], {
      cwd: repositoryRoot,
      encoding: 'utf8',
    });
    if (listed.status !== 0)
      throw new Error(
        `git ls-tree ${commit} ${file} failed: ${listed.error?.message ?? listed.stderr.trim()}`,
      );
    return folderText(listed.stdout.split('\0').filter(Boolean), (path) =>
      committedFileText(repositoryRoot, commit, path),
    );
  }
  const shown = spawnSync('git', ['show', `${commit}:${file}`], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    // The "path absent" message below is git's English text.
    env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
  });
  if (shown.status === 0) return shown.stdout;
  if (shown.status === 128 && /does not exist in|exists on disk, but not in/.test(shown.stderr)) return null;
  throw new Error(`git show ${commit}:${file} failed: ${shown.error?.message ?? shown.stderr.trim()}`);
}

/**
 * Every growth of a shrink-only list, and every loss of a grow-only one, between two versions of
 * the tree. An entry that moves with its code is neither (`movedEntries`, `heldBack`); `renamed` names the
 * files git sees as renamed, and every caller reads it, since a rename nobody names looks like a deletion.
 */
export function shrinkOnlyProblems(
  readBase: (file: string) => string | null,
  readCurrent: (file: string) => string | null,
  {
    renamed,
    exists = (file) => readCurrent(file) !== null,
  }: {
    renamed: ReadonlyMap<string, string>;
    /** Whether the current tree holds a file; a unit test may ask that of a file it may not read. */
    exists?: (file: string) => boolean;
  },
  lists: readonly ShrinkOnlyList[] = SHRINK_ONLY_LISTS,
): string[] {
  return lists.flatMap((list) => {
    const base = entriesAt(list, readBase);
    // A tree that never held the file (a probe repository) has nothing to ratchet.
    if (base === null && readCurrent(list.file) === null) return [];
    const current = entriesAt(list, readCurrent);
    if (current === null)
      return [`${list.id}: ${list.file} no longer holds the list; update SHRINK_ONLY_LISTS`];
    if (list.direction === 'grow') {
      const { startedOn, removedViews, routes } = list;
      const changes: Changes = {
        isGone: (file) => readBase(file) !== null && !exists(file),
        renamed,
        waiting: startedOn ? jsonEntries(readCurrent(startedOn) ?? '[]', []) : null,
        reasons: removedViews ? VIEW_REASONS.parse(JSON.parse(readCurrent(removedViews) ?? '{}')) : {},
        routes: routes ? screenRoutes(routes, readBase(routes)) : new Map(),
      };
      return [...lossProblems(list, base, current, changes), ...removedViewProblems(list, current, changes)];
    }
    const moved =
      base && list.movesWithFile
        ? movedEntries(base, current, (file) => readBase(file) === null && exists(file))
        : new Set<string>();
    return growthProblems(list, base, new Map([...current].filter(([key]) => !moved.has(key))));
  });
}
