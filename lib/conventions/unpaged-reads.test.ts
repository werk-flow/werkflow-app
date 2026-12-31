import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { CALL_REASON_ROOTS, callReasons } from './call-reasons';
import { listProductSources, parseProductSource, repositoryRoot } from './product-sources';
import {
  boundName,
  chainCalls,
  continuationCalls,
  enclosingFunction,
  organizationTables,
  setReturningFunctions,
  stringValue,
  unwrap,
  type ChainCall,
} from './query-chains';

// Tier 2 for complete reads (AGENTS.md "2. Performance and immediate
// feedback"). PostgREST stops a response at its row cap without an error, so
// a `.select()` on an organization-sized table without a page boundary loses
// rows silently once a company grows. Every read chain rooted at
// `.from('<table>')` on such a table is bounded when it, or the builder
// variable it is assigned to, calls `.range`, `.limit`, `.single`,
// `.maybeSingle`, `.eq('id', …)`, `.in('id', …)` or counts with
// `{ head: true }`, or when it runs inside the page callback of `readAllRows`,
// `readCompleteRows` or `readInBatches`. A builder returned by a local factory
// (`const base = () => admin.from(…)…`) is bounded when every call of the
// factory is. Few rows today bound nothing: the rows of one record or one day are
// paged too. A read that something else limits (a unique key, a limit the
// database enforces) says so in a comment directly above it:
// `// unpaged-read: <reason> — <why>`, with a reason from UNPAGED_READ_REASONS
// and one comment per read (call-reasons.ts).
//
// A `.rpc('<function>')` call whose generated `Returns` is an array is a
// set-returning read with the same cap. It is bounded the same way, or by a
// limit argument (`p_limit`, `p_page_size`), or it carries the same comment.

/**
 * Organization tables whose rows stay few per company: settings, policies,
 * people, catalogs of names, folders and templates, and one row per month.
 * The complete lists of the app's pickers are named in
 * docs/technical/realtime-and-caching.md ("Complete lists").
 */
const SMALL_ORGANIZATION_TABLES = new Set([
  'organization_settings',
  'organization_members',
  'organization_invites',
  'organization_join_requests',
  'account_deletion_requests',
  'organization_capabilities',
  'organization_closure_days',
  'organization_qualification_settings',
  'organization_responsibility_assignments',
  'organization_responsibility_configurations',
  'organization_responsibility_delegations',
  'organization_user_preferences',
  'employee_records',
  'teams',
  'team_memberships',
  'inventory_categories',
  'inventory_locations',
  'inventory_suppliers',
  'document_folders',
  'work_templates',
  'work_template_versions',
  'personnel_onboarding_templates',
  'personnel_onboarding_template_versions',
  'personnel_onboarding_template_items',
  'time_account_policies',
  'time_account_policy_versions',
  'time_account_policy_credit_rules',
  'time_account_policy_supplement_rules',
  'time_account_policy_warning_rules',
  // At most 500 rows: save_standby_working_time_rule refuses more.
  'standby_working_time_rules',
  // At most 500 rows: save_standby_allowance_rule refuses more.
  'standby_allowance_rules',
  'payroll_mapping_profiles',
  'payroll_mapping_versions',
  'payroll_code_mappings',
  'payroll_employee_mappings',
  'payroll_exports',
  'time_periods',
]);

const BOUNDING_METHODS = new Set(['range', 'limit', 'single', 'maybeSingle']);
const WRITE_METHODS = new Set(['insert', 'upsert', 'update', 'delete']);
const PAGED_READERS = new Set(['readAllRows', 'readCompleteRows', 'readInBatches']);

/** What may keep a read without a page boundary far under the row cap. Each comment names the fact. */
const UNPAGED_READ_REASONS = {
  'one-row': 'a unique key, or the function itself, answers with at most one row',
  'array-value': 'the function returns one array value, not a set of rows, so the row cap never cuts it',
  capped: 'the input schema or the database refuses more rows than the comment names',
  'outside-key': 'an outside system gives the key to one row, and no rule of the database repeats that',
  'small-table': 'the function reads a table of SMALL_ORGANIZATION_TABLES',
} as const;

type UnpagedRead = { key: string; line: number; chain: ts.Node };

function bounds({ method, call }: ChainCall): boolean {
  if (BOUNDING_METHODS.has(method)) return true;
  if ((method === 'eq' || method === 'in') && stringValue(call.arguments[0]) === 'id') return true;
  if (method !== 'select') return false;
  const options = call.arguments[1] && unwrap(call.arguments[1]);
  return (
    options !== undefined &&
    ts.isObjectLiteralExpression(options) &&
    options.properties.some(
      (property) =>
        ts.isPropertyAssignment(property) &&
        ts.isIdentifier(property.name) &&
        property.name.text === 'head' &&
        property.initializer.kind === ts.SyntaxKind.TrueKeyword,
    )
  );
}

/** True when `node` sits inside an argument of a `readAllRows`, `readCompleteRows` or `readInBatches` call. */
function insidePagedReader(node: ts.Node): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (
      ts.isCallExpression(current) &&
      ts.isIdentifier(current.expression) &&
      PAGED_READERS.has(current.expression.text) &&
      current.arguments.some((argument) => argument.pos <= node.pos && node.end <= argument.end)
    )
      return true;
  }
  return false;
}

/** Every use of the local name `name` in the file, without its declaration and property names. */
function references(source: ts.SourceFile, name: string): ts.Identifier[] {
  const found: ts.Identifier[] = [];
  ts.forEachChild(source, function visit(node) {
    if (ts.isIdentifier(node) && node.text === name) {
      const parent = node.parent;
      const declaration =
        (ts.isVariableDeclaration(parent) || ts.isFunctionDeclaration(parent)) && parent.name === node;
      const member =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        (ts.isPropertyAssignment(parent) && parent.name === node);
      if (!declaration && !member) found.push(node);
    }
    ts.forEachChild(node, visit);
  });
  return found;
}

/** The name a function is declared or bound under. */
function declaredName(fn: ts.Node): string | undefined {
  if (ts.isFunctionDeclaration(fn) && fn.name) return fn.name.text;
  const holder = fn.parent;
  return holder && ts.isVariableDeclaration(holder) && ts.isIdentifier(holder.name)
    ? holder.name.text
    : undefined;
}

/** True when an enclosing function is a page callback: written inside a complete-read call or passed to one by name. */
function inPageCallback(node: ts.Node, source: ts.SourceFile): boolean {
  if (insidePagedReader(node)) return true;
  for (let fn = enclosingFunction(node); fn; fn = enclosingFunction(fn)) {
    const name = declaredName(fn);
    if (name !== undefined && references(source, name).some(insidePagedReader)) return true;
  }
  return false;
}

/** Calls the builder receives through the variables it flows into: `let query = …; const ordered = query.order(…); ordered.range(…)`. */
function builderCalls(top: ts.Expression, depth = 0): ChainCall[] {
  const name = boundName(top);
  const calls = continuationCalls(top);
  if (depth > 2) return calls;
  const followed = calls.flatMap(({ call }) => {
    const next = chainCalls(call).top;
    const nextName = boundName(next);
    return nextName !== undefined && nextName !== name ? builderCalls(next, depth + 1) : [];
  });
  return [...calls, ...followed];
}

function bounded(start: ts.Expression): boolean {
  const { calls, top } = chainCalls(start);
  return [...calls, ...builderCalls(top)].some(bounds);
}

/** True when the function returns the builder variable `name` itself. */
function returnsIdentifier(fn: ts.Node | undefined, name: string): boolean {
  if (!fn) return false;
  let found = false;
  ts.forEachChild(fn, function visit(node) {
    if (found || (ts.isFunctionLike(node) && node !== fn)) return;
    if (ts.isReturnStatement(node) && node.expression) {
      const returned = unwrap(node.expression);
      if (ts.isIdentifier(returned) && returned.text === name) found = true;
    }
    ts.forEachChild(node, visit);
  });
  return found;
}

/** The local factory whose returned builder is this chain: `const base = () => chain`, `return chain` or `return query`. */
function factoryOf(top: ts.Expression): ts.Node | undefined {
  let node: ts.Node = top;
  while (node.parent && (ts.isParenthesizedExpression(node.parent) || ts.isAsExpression(node.parent)))
    node = node.parent;
  const parent = node.parent;
  if (parent && ts.isArrowFunction(parent) && parent.body === node) return parent;
  if (parent && ts.isReturnStatement(parent)) return enclosingFunction(parent);
  const name = boundName(top);
  const fn = enclosingFunction(top);
  return name !== undefined && returnsIdentifier(fn, name) ? fn : undefined;
}

/** True when every use of the factory pages or bounds the builder it returns. */
function factoryBounded(factory: ts.Node, source: ts.SourceFile): boolean {
  const name = declaredName(factory);
  if (name === undefined) return false;
  const uses = references(source, name);
  return (
    uses.length > 0 &&
    uses.every(
      (use) =>
        insidePagedReader(use) ||
        (ts.isCallExpression(use.parent) && use.parent.expression === use && bounded(use.parent)),
    )
  );
}

function functionName(node: ts.Node): string {
  for (let current = enclosingFunction(node); current; current = enclosingFunction(current)) {
    if (ts.isMethodDeclaration(current) && current.name) return current.name.getText();
    const name = declaredName(current);
    if (name !== undefined) return name;
    const parent = current.parent;
    if (parent && ts.isPropertyAssignment(parent)) return parent.name.getText();
  }
  return '<module>';
}

function unpagedReads(file: string, text: string, tables: ReadonlySet<string>): UnpagedRead[] {
  const source = parseProductSource(file, text);
  const found: UnpagedRead[] = [];
  ts.forEachChild(source, function visit(node) {
    ts.forEachChild(node, visit);
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    if (node.expression.name.text !== 'from') return;
    const receiver = node.expression.expression;
    if (ts.isPropertyAccessExpression(receiver) && receiver.name.text === 'storage') return;
    const table = stringValue(node.arguments[0]);
    if (table === undefined || !tables.has(table)) return;
    const { calls, top } = chainCalls(node);
    const own = [...calls, ...builderCalls(top)];
    if (own.some(({ method }) => WRITE_METHODS.has(method))) return;
    if (!own.some(({ method }) => method === 'select')) return;
    if (own.some(bounds) || inPageCallback(node, source)) return;
    const factory = factoryOf(top);
    if (factory !== undefined && factoryBounded(factory, source)) return;
    found.push({
      key: `${file}::${functionName(node)}::${table}`,
      line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      chain: top,
    });
  });
  return found;
}

const LIMIT_ARGUMENT = /(?:^|_)(?:limit|page_size)$/;

/** True when the call's argument object passes a row limit. */
function passesLimit(call: ts.CallExpression): boolean {
  const args = call.arguments[1] && unwrap(call.arguments[1]);
  return (
    args !== undefined &&
    ts.isObjectLiteralExpression(args) &&
    args.properties.some(
      (property) =>
        property.name !== undefined && LIMIT_ARGUMENT.test(property.name.getText().replace(/['"]/g, '')),
    )
  );
}

/** Calls of a set-returning function without a page boundary, a limit argument or a page callback. */
function unpagedRpcReads(file: string, text: string, functions: ReadonlySet<string>): UnpagedRead[] {
  const source = parseProductSource(file, text);
  const found: UnpagedRead[] = [];
  ts.forEachChild(source, function visit(node) {
    ts.forEachChild(node, visit);
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    if (node.expression.name.text !== 'rpc') return;
    const name = stringValue(node.arguments[0]);
    if (name === undefined || !functions.has(name)) return;
    if (passesLimit(node) || bounded(node) || inPageCallback(node, source)) return;
    const { top } = chainCalls(node);
    const factory = factoryOf(top);
    if (factory !== undefined && factoryBounded(factory, source)) return;
    found.push({
      key: `${file}::${functionName(node)}::rpc:${name}`,
      line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      chain: top,
    });
  });
  return found;
}

function organizationSizedTables(): Set<string> {
  return new Set([...organizationTables()].filter((table) => !SMALL_ORGANIZATION_TABLES.has(table)));
}

/**
 * Every unpaged read of the file that no reason of its own excuses, and every
 * reason that excuses no such read.
 */
function unexplainedReads(
  file: string,
  text: string,
  tables: ReadonlySet<string>,
  functions: ReadonlySet<string>,
): string[] {
  const reasons = callReasons(parseProductSource(file, text), 'unpaged-read', UNPAGED_READ_REASONS);
  const reads = [...unpagedReads(file, text, tables), ...unpagedRpcReads(file, text, functions)];
  const problems = reads.flatMap(({ key, line, chain }) => {
    const problem = reasons.problemAt(chain);
    return problem === null ? [] : [`${file}:${line} the read of ${key.split('::')[2]} ${problem}`];
  });
  const unused = reasons
    .unused()
    .map((line) => `${file}:${line} excuses no unpaged read; remove the comment`);
  return [...problems, ...unused];
}

test('every read of an organization-sized table or a set-returning function is bounded or says why not', () => {
  const tables = organizationSizedTables();
  expect(tables.has('clients') && tables.has('jobs') && tables.has('projects')).toBe(true);
  const functions = setReturningFunctions();
  expect(functions.size).toBeGreaterThan(5);
  const problems = listProductSources(CALL_REASON_ROOTS['unpaged-read']).flatMap((file) => {
    const text = readFileSync(resolve(repositoryRoot, file), 'utf8');
    return /\.from\(|\.rpc\(|unpaged-read:/.test(text) ? unexplainedReads(file, text, tables, functions) : [];
  });
  expect(
    problems,
    'PostgREST stops at 1,000 rows without an error. Read through readCompleteRows or readAllRows, add .range or .limit, pass a limit argument, or use a server search. Only a read that something else bounds says so above it.',
  ).toEqual([]);
});

test('every small-table exception names an organization table', () => {
  const tables = organizationTables();
  expect([...SMALL_ORGANIZATION_TABLES].filter((table) => !tables.has(table))).toEqual([]);
});

const plantedTables = new Set(['projects', 'jobs']);
const planted = (code: string): string[] =>
  unpagedReads('lib/planted.ts', code, plantedTables).map((read) => read.key);

test('the scan reports the silently truncated read and accepts the bounded forms', () => {
  // The Mitarbeiter detail read before the pickers package: every project of the company in one request.
  expect(
    planted(
      `async function load(admin, id) { return admin.from('projects').select('*').eq('organization_id', id).order('created_at'); }`,
    ),
  ).toEqual(['lib/planted.ts::load::projects']);
  expect(
    planted(
      `async function load(admin, id) { return readCompleteRows((from, to) => admin.from('projects').select('*').eq('organization_id', id).order('id').range(from, to), LIST_ROW_CAP); }`,
    ),
  ).toEqual([]);
  expect(
    planted(
      `async function load(admin, id, q) { let query = admin.from('jobs').select('id').eq('organization_id', id); if (q) query = query.ilike('title', q); const ordered = query.order('id'); return ordered.range(0, 50); }`,
    ),
  ).toEqual([]);
  expect(
    planted(
      `async function load(admin, id, ids) { const base = () => admin.from('jobs').select('id').eq('organization_id', id); return Promise.all([base().range(0, 50), readInBatches(ids, (batch) => base().in('id', batch))]); }`,
    ),
  ).toEqual([]);
  // A factory with one unbounded use is reported at its chain.
  expect(
    planted(
      `async function load(admin, id) { const base = () => admin.from('jobs').select('id').eq('organization_id', id); await base().range(0, 50); return base(); }`,
    ),
  ).toEqual(['lib/planted.ts::base::jobs']);
  expect(
    planted(
      `async function load(admin, id) { const read = (from, to) => { const query = admin.from('jobs').select('id').eq('organization_id', id); return (x ? query.eq('status', x) : query).range(from, to); }; return readCompleteRows(read, 10); }`,
    ),
  ).toEqual([]);
  expect(
    planted(
      `async function count(admin, id) { return admin.from('jobs').select('id', { count: 'exact', head: true }).eq('organization_id', id); }`,
    ),
  ).toEqual([]);
  expect(
    planted(
      `async function one(admin, id) { return admin.from('jobs').select('*').eq('id', id).eq('organization_id', org); }`,
    ),
  ).toEqual([]);
  expect(
    planted(
      `async function write(admin, id) { return admin.from('jobs').update({ title: 'x' }).eq('organization_id', id).select('id'); }`,
    ),
  ).toEqual([]);
});

test('each unpaged read states its own reason, and no reason stands without one', () => {
  const WHY = 'the save function refuses a project with more than 200 rows';
  const reason = `// unpaged-read: capped — ${WHY}`;
  const problems = (...lines: string[]): string[] =>
    unexplainedReads(
      'lib/planted.ts',
      ['async function load(admin, id) {', ...lines, '}'].join('\n'),
      plantedTables,
      new Set(['list_rows']),
    );
  const jobs = "await admin.from('jobs').select('id').eq('project_id', id);";
  const rows = "await admin.rpc('list_rows', { p_id: id });";
  expect(problems(reason, jobs, reason, rows)).toEqual([]);
  // The second read of the same table in the same function was excused with the first.
  expect(problems(reason, jobs, jobs)).toEqual([
    'lib/planted.ts:4 the read of jobs has no "// unpaged-read: <reason> — <why>" comment directly above it',
  ]);
  // A reason belongs to the read it stands before, not to the next one in its line, bounded or not.
  const second =
    'the read of rpc:list_rows has no "// unpaged-read: <reason> — <why>" comment directly above it';
  expect(problems(reason, `${jobs} ${rows}`)).toEqual([`lib/planted.ts:3 ${second}`]);
  const byId = "admin.from('jobs').select('*').eq('id', id)";
  expect(
    problems('return Promise.all([', reason, `${byId}, admin.rpc('list_rows', { p_id: id }),`, ']);'),
  ).toEqual([`lib/planted.ts:4 ${second}`, 'lib/planted.ts:3 excuses no unpaged read; remove the comment']);
  expect(
    problems(reason, `const a = await ${byId}, b = await admin.rpc('list_rows', { p_id: id });`),
  ).toEqual([`lib/planted.ts:3 ${second}`, 'lib/planted.ts:2 excuses no unpaged read; remove the comment']);
  // Text in a template literal is no comment.
  expect(problems('return `', reason, "${JSON.stringify(await admin.from('jobs').select('*'))}`;")).toEqual([
    'lib/planted.ts:4 the read of jobs has no "// unpaged-read: <reason> — <why>" comment directly above it',
  ]);
  expect(problems(`// unpaged-read: reviewed — ${WHY}`, jobs)[0]).toContain(
    'unknown unpaged-read reason "reviewed"',
  );
  expect(problems('// unpaged-read: capped — one project', rows)).toEqual([
    'lib/planted.ts:3 the read of rpc:list_rows needs a "— <why>" of 30 or more characters',
  ]);
  expect(problems(reason, "await admin.from('jobs').select('id').limit(5);")).toEqual([
    'lib/planted.ts:2 excuses no unpaged read; remove the comment',
  ]);
});

test('the rpc scan reports an unbounded set-returning call and accepts the bounded forms', () => {
  const functions = new Set(['list_rows']);
  const rpc = (code: string): string[] =>
    unpagedRpcReads('lib/planted.ts', code, functions).map((read) => read.key);
  expect(
    rpc(`async function load(admin, id) { return admin.rpc('list_rows', { p_organization_id: id }); }`),
  ).toEqual(['lib/planted.ts::load::rpc:list_rows']);
  // A scalar or single-row function is not a set read.
  expect(
    rpc(`async function load(admin, id) { return admin.rpc('count_rows', { p_organization_id: id }); }`),
  ).toEqual([]);
  expect(
    rpc(
      `async function load(admin, id) { return readCompleteRows((from, to) => admin.rpc('list_rows', { p_organization_id: id }).range(from, to), 10); }`,
    ),
  ).toEqual([]);
  // The page callback alone bounds a chain that carries no bound of its own.
  expect(
    rpc(
      `async function load(admin, id) { return readAllRows(() => admin.rpc('list_rows', { p_organization_id: id })); }`,
    ),
  ).toEqual([]);
  expect(
    rpc(
      `async function load(admin, id) { return admin.rpc('list_rows', { p_organization_id: id }).limit(50); }`,
    ),
  ).toEqual([]);
  expect(
    rpc(
      `async function load(admin, id) { return admin.rpc('list_rows', { p_organization_id: id, p_limit: 50 }); }`,
    ),
  ).toEqual([]);
  expect(
    rpc(`async function one(admin, id) { return admin.rpc('list_rows', { p_id: id }).single(); }`),
  ).toEqual([]);
});

test('set-returning functions come from the array Returns of the generated types', () => {
  const types = ts.createSourceFile(
    'types.ts',
    `export type Database = { public: { Functions: {
      list_rows: { Args: { p_organization_id: string }; Returns: { id: string }[] };
      count_rows: { Args: { p_organization_id: string }; Returns: number };
      overloaded: { Args: { a: string }; Returns: Json } | { Args: { b: string }; Returns: { id: string }[] };
    } } };`,
    ts.ScriptTarget.Latest,
    true,
  );
  expect([...setReturningFunctions(types)].sort()).toEqual(['list_rows', 'overloaded']);
});
