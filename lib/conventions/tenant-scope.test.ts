import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import {
  organizationOrigin,
  originScope as moduleOriginScope,
  returnedExpressions,
  type Origin,
  type OriginScope,
} from './organization-origin';
import { listProductSources, repositoryRoot } from './product-sources';
import { heldValue, isOwnBinding, leavesOut, shownOrganization } from './rpc-arguments';
import { commentsAbove, lineComments, type LineComment } from './source-comments';
import {
  chainCalls,
  continuationCalls,
  functionOrganizationArguments,
  organizationTables,
  stringValue,
  unwrap,
  type ChainCall,
} from './query-chains';

// Tier 2 for tenant scoping of service-role queries (AGENTS.md "3. Security").
// The admin client bypasses RLS, so a query on a table with an
// `organization_id` column is scoped only by its own filter. In product code
// under lib/ and app/, every such query passes when its builder chain
//   1. filters `.eq('organization_id', …)`, `.in('organization_id', …)`,
//      `.match({ organization_id })` or `.filter('organization_id', 'eq', …)`,
//   2. inserts or upserts rows that each name `organization_id`, or
//   3. carries a `// tenant-scope: <reason> — <why>` comment directly above
//      the chain, with a reason from TENANT_SCOPE_REASONS.
// A receiver counts as the admin client unless it is provably the caller's
// RLS client (a binding of `createSupabaseServerClient()` or the browser
// client), so an unknown client is treated as privileged. An annotation that
// excuses no unfiltered query fails too, so the comments describe the code, and
// one annotation excuses one call: a second caller states its own reason.
// A privileged `.rpc(...)` passes the function's organization argument (from
// the generated types). Literal arguments are read, spreads included
// (lib/conventions/rpc-arguments.ts), and no annotation excuses one that leaves
// the organization out. It carries an annotation when its arguments cannot be
// read, with a reason from UNREADABLE_ARGUMENT_REASONS, or when the function
// takes no organization. An annotation is a real `//` comment of its own call:
// one inside an argument belongs to what is nested there. The organization
// value of a filter or an rpc must derive from a resolved context, a
// resolver's argument or a scoped read (lib/conventions/organization-origin.ts),
// never from a Server Action's raw parameter.

/** The closed set of reasons an unfiltered admin query may carry. */
const TENANT_SCOPE_REASONS = {
  'by-id-then-verified': "reads a row by id and compares its organization with the caller's before using it",
  'child-of-verified-parent':
    'filters by the id of a parent row whose organization the server already verified',
  'own-user-row': "reads or writes the signed-in user's own row (profile, membership list, preferences)",
  'cross-organization-by-design':
    "spans organizations on purpose, for example the signed-in user's memberships or a global lookup",
  'built-from-context':
    "passes rpc arguments this file cannot show, built from the resolved context's organization",
} as const;

/** The reasons for arguments the scan cannot read of a function that takes an organization. */
const UNREADABLE_ARGUMENT_REASONS = ['built-from-context', 'cross-organization-by-design'];

/** Shorter than this, an explanation names no fact about the call. */
const MINIMUM_EXPLANATION_LENGTH = 30;

const ORGANIZATION_ARGUMENT_NAMES = ['p_organization_id', 'p_org_id', 'organization_id', 'org_id'];

const ANNOTATION = /^\/\/\s*tenant-scope:\s*([a-z-]+)\s*(?:[—–-]+\s*(.*))?$/;

/** A file without these words calls no client, in whatever form. */
const MAY_QUERY = /\brpc\b|[.[]\s*['"`(]*from\b|tenant-scope:/;

const RLS_CLIENT_FACTORIES = new Set([
  'createSupabaseServerClient',
  'createSupabaseBrowserClient',
  'createBrowserClient',
  'createClient',
]);

const ORGANIZATION_FILTERS = new Set(['eq', 'in', 'match', 'filter']);

type TenantFinding = { file: string; line: number; table: string; problem: string };

function propertyNames(node: ts.Expression): string[] {
  if (!ts.isObjectLiteralExpression(node)) return [];
  return node.properties.flatMap((property) => {
    if (ts.isShorthandPropertyAssignment(property)) return [property.name.text];
    if (ts.isPropertyAssignment(property)) {
      const name = property.name;
      return [ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : name.getText()];
    }
    return [];
  });
}

/** True when every row of an insert payload names `organization_id`, after anything that could replace it. */
function payloadNamesOrganization(payload: ts.Expression, depth = 0): boolean {
  const node = unwrap(payload);
  if (depth > 4) return false;
  if (ts.isArrayLiteralExpression(node)) {
    return (
      node.elements.length > 0 &&
      node.elements.every((element) =>
        payloadNamesOrganization(ts.isSpreadElement(element) ? element.expression : element, depth + 1),
      )
    );
  }
  if (ts.isConditionalExpression(node)) {
    return (
      payloadNamesOrganization(node.whenTrue, depth + 1) &&
      payloadNamesOrganization(node.whenFalse, depth + 1)
    );
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const method = node.expression.name.text;
    const callback = node.arguments[0];
    if (
      (method === 'map' || method === 'flatMap') &&
      callback &&
      (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
    ) {
      return returnedExpressions(callback.body).every((returned) =>
        payloadNamesOrganization(returned, depth + 1),
      );
    }
    if (method === 'filter' || method === 'slice' || method === 'concat') {
      const added = method === 'concat' ? node.arguments : [];
      return [node.expression.expression, ...added].every((rows) =>
        payloadNamesOrganization(ts.isSpreadElement(rows) ? rows.expression : rows, depth + 1),
      );
    }
  }
  if (ts.isIdentifier(node)) {
    const held = isOwnBinding(node) ? heldValue(node, ['organization_id']) : undefined;
    return held !== undefined && payloadNamesOrganization(held, depth + 1);
  }
  return shownOrganization(node, ['organization_id']).passed === 'always';
}

function filtersOrganization({ method, call }: ChainCall): boolean {
  if (!ORGANIZATION_FILTERS.has(method)) return false;
  const [first, second] = call.arguments;
  if (method === 'match')
    return first !== undefined && propertyNames(unwrap(first)).includes('organization_id');
  if (stringValue(first) !== 'organization_id') return false;
  return method !== 'filter' || stringValue(second) === 'eq' || stringValue(second) === 'in';
}

/** True when the receiver is provably the caller's RLS client. */
function isRlsClient(receiver: ts.Expression): boolean {
  const node = unwrap(receiver);
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
    return RLS_CLIENT_FACTORIES.has(node.expression.text);
  }
  const held = ts.isIdentifier(node) ? heldValue(node, []) : undefined;
  return held !== undefined && isRlsClient(held);
}

type Annotation = LineComment & { reason: string; explanation: string; used: boolean };

/** Whether the comment stands inside an argument of a call on the chain, and so belongs to what is nested there. */
function insideArgument(pos: number, call: ts.CallExpression): boolean {
  for (let current: ts.Expression = call; ; current = current.expression) {
    if (ts.isCallExpression(current)) {
      if (current.arguments.some((argument) => argument.pos <= pos && pos < argument.end)) return true;
    } else if (!ts.isPropertyAccessExpression(current) && !ts.isElementAccessExpression(current)) {
      if (!ts.isParenthesizedExpression(current) && !ts.isNonNullExpression(current)) return false;
    }
  }
}

/**
 * The annotation of one call: in the unbroken comment lines directly above
 * its statement, or on the chain itself, outside every argument.
 */
function annotationOf(
  annotations: readonly Annotation[],
  comments: readonly LineComment[],
  top: ts.Expression,
  call: ts.CallExpression,
): Annotation | undefined {
  const above = new Set(commentsAbove(comments, top).map(({ pos }) => pos));
  const chainStart = Math.max(chainAnchor(top).getStart(), top.pos);
  return (
    annotations.findLast(({ pos }) => above.has(pos)) ??
    annotations.find(({ pos }) => pos >= chainStart && pos < call.getEnd() && !insideArgument(pos, call))
  );
}

/** The expression a chain hangs from: the statement-level start used to look for an annotation. */
function chainAnchor(top: ts.Expression): ts.Node {
  let current: ts.Node = top;
  while (
    current.parent &&
    (ts.isAwaitExpression(current.parent) ||
      ts.isParenthesizedExpression(current.parent) ||
      ts.isVariableDeclaration(current.parent) ||
      ts.isVariableDeclarationList(current.parent) ||
      ts.isReturnStatement(current.parent) ||
      ts.isExpressionStatement(current.parent) ||
      ts.isVariableStatement(current.parent) ||
      (ts.isBinaryExpression(current.parent) && current.parent.right === current))
  ) {
    current = current.parent;
  }
  return current;
}

/** The values an organization filter compares with. */
function organizationFilterValues(chainCall: ChainCall): ts.Expression[] {
  if (!filtersOrganization(chainCall)) return [];
  const { method, call } = chainCall;
  if (method === 'match') {
    const filter = call.arguments[0] && unwrap(call.arguments[0]);
    return shownOrganization(filter, ['organization_id']).values;
  }
  const value = call.arguments[method === 'filter' ? 2 : 1];
  return value ? [value] : [];
}

/** The function a call names, also as `(admin.rpc)(…)` and `admin['rpc'](…)`, and what it is called on. */
function calledMember(
  call: ts.CallExpression,
): { method: string; name: ts.Node; receiver: ts.Expression } | undefined {
  const callee = unwrap(call.expression);
  if (ts.isPropertyAccessExpression(callee))
    return { method: callee.name.text, name: callee.name, receiver: callee.expression };
  if (!ts.isElementAccessExpression(callee)) return undefined;
  const name = callee.argumentExpression;
  const method = stringValue(unwrap(name));
  return method === undefined ? undefined : { method, name, receiver: callee.expression };
}

/** Why an organization value is not trusted, or undefined when it derives from the resolved context. */
function untrustedOrigin(value: ts.Expression, scope: OriginScope): string | undefined {
  const origin: Origin = organizationOrigin(value, scope);
  if (origin.kind === 'trusted' || origin.kind === 'parameter') return undefined;
  if (origin.kind === 'action-parameter') {
    return `organization value \`${value.getText()}\` is the Server Action's raw parameter ${origin.name}; resolve it with resolveActionContextFor first or use the context's orgId`;
  }
  return `organization value \`${value.getText()}\` does not derive from a resolved context or a loaded row (${origin.text.slice(0, 60)})`;
}

function scanTenantScope(
  file: string,
  text: string,
  tables: ReadonlySet<string>,
  functions: ReadonlyMap<string, string | null> = new Map(),
): { findings: TenantFinding[]; annotations: Annotation[] } {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const comments = text.includes('tenant-scope:') ? lineComments(source) : [];
  const findings: TenantFinding[] = [];
  const annotations = comments.flatMap((comment): Annotation[] => {
    const match = ANNOTATION.exec(comment.text);
    if (!match) return [];
    return [{ ...comment, reason: match[1] ?? '', explanation: (match[2] ?? '').trim(), used: false }];
  });
  const originScope: OriginScope = moduleOriginScope(source);

  /** What is wrong with the annotation that excuses a call, or undefined when it excuses it. */
  const reviewedReason = (
    top: ts.Expression,
    call: ts.CallExpression,
    unreadableArguments = false,
  ): string | undefined => {
    const annotation = annotationOf(annotations, comments, top, call);
    if (!annotation) return 'no tenant-scope annotation';
    if (annotation.used) return 'a tenant-scope annotation that already excuses another call';
    annotation.used = true;
    const { reason, explanation } = annotation;
    if (!Object.hasOwn(TENANT_SCOPE_REASONS, reason)) return `unknown tenant-scope reason "${reason}"`;
    if (unreadableArguments && !UNREADABLE_ARGUMENT_REASONS.includes(reason))
      return `tenant-scope ${reason}, but arguments the scan cannot read need ${UNREADABLE_ARGUMENT_REASONS.join(' or ')}`;
    if (reason === 'built-from-context' && !unreadableArguments)
      return 'tenant-scope built-from-context, which is only for arguments the scan cannot read';
    if (explanation.length < MINIMUM_EXPLANATION_LENGTH)
      return `tenant-scope ${reason} needs a "— why" explanation of ${MINIMUM_EXPLANATION_LENGTH} or more characters`;
    return undefined;
  };

  const scanRpc = (node: ts.CallExpression, receiver: ts.Expression): void => {
    if (isRlsClient(receiver)) return;
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    const name = stringValue(node.arguments[0] && unwrap(node.arguments[0]));
    const table = `rpc ${name ?? '<runtime name>'}`;
    if (name !== undefined && functions.get(name) === null) {
      const problem = reviewedReason(chainCalls(node).top, node);
      if (problem)
        findings.push({ file, line, table, problem: `takes no organization argument and has ${problem}` });
      return;
    }
    // A runtime name is checked against every organization argument name.
    const argumentNames =
      name === undefined ? ORGANIZATION_ARGUMENT_NAMES : [functions.get(name) ?? 'p_organization_id'];
    const shown = shownOrganization(node.arguments[1], argumentNames);
    const untrusted = shown.values.flatMap((value) => untrustedOrigin(value, originScope) ?? []);
    findings.push(...untrusted.map((problem) => ({ file, line, table, problem })));
    if (untrusted.length > 0 || shown.passed === 'always') return;
    const problem =
      name !== undefined && leavesOut(shown)
        ? `no ${argumentNames.join()} among its arguments`
        : reviewedReason(chainCalls(node).top, node, shown.passed === 'unknown');
    if (problem)
      findings.push({
        file,
        line,
        table,
        problem: `does not visibly pass its organization and has ${problem}`,
      });
  };

  ts.forEachChild(source, function visit(node) {
    ts.forEachChild(node, visit);
    const called = ts.isCallExpression(node) ? calledMember(node) : undefined;
    if (!ts.isCallExpression(node) || !called) return;
    const { method: calledMethod, name, receiver } = called;
    if (calledMethod === 'rpc') {
      scanRpc(node, receiver);
      return;
    }
    if (calledMethod !== 'from') return;
    if (ts.isPropertyAccessExpression(receiver) && receiver.name.text === 'storage') return;
    if (ts.isIdentifier(receiver) && /^(Array|Buffer|Object|Uint8Array)$/.test(receiver.text)) return;
    const tableArgument = node.arguments[0];
    if (!tableArgument) return;
    // A table chosen at runtime is treated as an organization table.
    const literalTable = stringValue(tableArgument);
    const table = literalTable ?? `<${tableArgument.getText(source)}>`;
    if ((literalTable !== undefined && !tables.has(literalTable)) || isRlsClient(receiver)) return;
    const { calls, top } = chainCalls(node);
    const allCalls = [...calls, ...continuationCalls(top)];
    const line = source.getLineAndCharacterOfPosition(name.getStart(source)).line + 1;
    const scoped =
      allCalls.some(filtersOrganization) ||
      allCalls.some(
        ({ method, call }) =>
          (method === 'insert' || method === 'upsert') &&
          call.arguments[0] !== undefined &&
          payloadNamesOrganization(call.arguments[0]),
      );
    for (const value of allCalls.flatMap(organizationFilterValues)) {
      const problem = untrustedOrigin(value, originScope);
      if (problem) findings.push({ file, line, table, problem });
    }
    if (scoped) return;
    const problem = reviewedReason(top, node);
    if (problem) findings.push({ file, line, table, problem: `no organization filter and ${problem}` });
  });
  return { findings, annotations };
}

test('every admin query on an organization table is filtered or carries a reviewed reason', () => {
  const tables = organizationTables();
  expect(tables.size).toBeGreaterThan(50);
  const functions = functionOrganizationArguments();
  expect([...functions.values()].filter((argument) => argument !== null).length).toBeGreaterThan(100);
  const unscoped: string[] = [];
  const stale: string[] = [];
  for (const file of listProductSources(['lib', 'app'])) {
    const text = readFileSync(resolve(repositoryRoot, file), 'utf8');
    if (!MAY_QUERY.test(text)) continue;
    const { findings, annotations } = scanTenantScope(file, text, tables, functions);
    for (const finding of findings) {
      unscoped.push(`${finding.file}:${finding.line} ${finding.table}: ${finding.problem}`);
    }
    for (const annotation of annotations) {
      if (!annotation.used) stale.push(`${file}:${annotation.line + 1}`);
    }
  }
  expect(
    unscoped,
    "Add .eq('organization_id', <authorized org id>) to the chain (it only narrows), or, when the row is scoped another way, a `// tenant-scope: <reason> — <why>` comment above it with a reason from TENANT_SCOPE_REASONS. In arguments and inserted rows, name the organization after every spread, which could replace it.",
  ).toEqual([]);
  expect(stale, 'These tenant-scope annotations excuse no unfiltered admin query; remove them.').toEqual([]);
});

const fixtureTables = new Set(['jobs', 'time_entries']);

function fixtureFindings(code: string): string[] {
  return scanTenantScope('lib/fixture.ts', code, fixtureTables).findings.map((finding) => finding.problem);
}

test('the scan rejects an unfiltered admin query and accepts the reviewed forms', () => {
  expect(
    fixtureFindings(`async function f(admin) { await admin.from('jobs').delete().eq('id', id); }`),
  ).toHaveLength(1);
  expect(
    fixtureFindings(
      `async function f(admin, orgId) { await admin.from('jobs').delete().eq('id', id).eq('organization_id', orgId); }`,
    ),
  ).toEqual([]);
  expect(
    fixtureFindings(
      `async function f(admin, orgId) { let query = admin.from('jobs').select('id'); query = query.eq('organization_id', orgId); }`,
    ),
  ).toEqual([]);
  expect(
    fixtureFindings(
      `async function f(admin) { await admin.from('jobs').insert({ id, organization_id: orgId }); }`,
    ),
  ).toEqual([]);
  expect(
    fixtureFindings(
      `async function f(admin) { await admin.from('jobs').insert(rows.map((row) => ({ ...row, organization_id }))); }`,
    ),
  ).toEqual([]);
  expect(fixtureFindings(`async function f(admin) { await admin.from('jobs').insert(rows); }`)).toHaveLength(
    1,
  );
  expect(fixtureFindings(`async function f(admin) { await admin.from('profiles').select('id'); }`)).toEqual(
    [],
  );
  expect(
    fixtureFindings(
      `async function f() { const supabase = await createSupabaseServerClient(); await supabase.from('jobs').select('id'); }`,
    ),
  ).toEqual([]);
  expect(
    fixtureFindings(
      `async function f(client) { await client.from('jobs').select('id').eq('jobs.organization_id', orgId); }`,
    ),
  ).toHaveLength(1);
});

test("another function's client of the same name does not make a parameter the caller's own", () => {
  expect(
    fixtureFindings(
      `async function read(supabase) { await supabase.from('jobs').select('id'); }\nasync function page() { const supabase = await createSupabaseServerClient(); await supabase.from('jobs').select('id'); await read(supabase); }`,
    ),
  ).toEqual(['no organization filter and no tenant-scope annotation']);
});

test('annotations need a reason from the closed set and an explanation, and go stale when filtered', () => {
  expect(
    fixtureFindings(
      `async function f(admin) {\n  // tenant-scope: by-id-then-verified — the job's organization is compared below\n  const { data } = await admin.from('jobs').select('organization_id').eq('id', id);\n}`,
    ),
  ).toEqual([]);
  expect(
    fixtureFindings(
      `async function f(admin) {\n  // tenant-scope: trusted — because\n  await admin.from('jobs').select('id');\n}`,
    ),
  ).toEqual(['no organization filter and unknown tenant-scope reason "trusted"']);
  expect(
    fixtureFindings(
      `async function f(admin) {\n  // tenant-scope: own-user-row\n  await admin.from('jobs').select('id');\n}`,
    ),
  ).toHaveLength(1);
  const { annotations } = scanTenantScope(
    'lib/fixture.ts',
    `async function f(admin, orgId) {\n  // tenant-scope: own-user-row — the caller's own row\n  await admin.from('jobs').select('id').eq('organization_id', orgId);\n}`,
    fixtureTables,
  );
  expect(annotations.map((annotation) => annotation.used)).toEqual([false]);
});

const fixtureFunctions = new Map<string, string | null>([
  ['close_job', 'p_organization_id'],
  ['withdraw_own_request', null],
]);

function actionFindings(body: string, helpers = ''): string[] {
  const code = `'use server';\n${helpers}\nexport async function save(rawInput) {\n${body}\n}`;
  return scanTenantScope('lib/fixture.ts', code, fixtureTables, fixtureFunctions).findings.map(
    (finding) => `${finding.table}: ${finding.problem.split(';')[0]}`,
  );
}

test('planted origin violations: an organization value must come from the resolved context', () => {
  const parse = 'const parsed = inputSchema.safeParse(rawInput); if (!parsed.success) return;';
  const context = 'const auth = await resolveActionContext(); if (!auth.success) return auth;';
  const admin = 'const admin = createSupabaseAdminClient();';
  expect(
    actionFindings(
      `${parse} ${context} ${admin} await admin.rpc('close_job', { p_organization_id: auth.context.orgId, p_job_id: parsed.data.jobId });`,
    ),
  ).toEqual([]);
  expect(
    actionFindings(
      `${parse} ${context} ${admin} await admin.rpc('close_job', { p_organization_id: parsed.data.organizationId });`,
    ),
  ).toEqual([
    "rpc close_job: organization value `parsed.data.organizationId` is the Server Action's raw parameter rawInput",
  ]);
  expect(
    actionFindings(
      `${parse} const auth = await resolveActionContextFor(parsed.data.organizationId); if (!auth.success) return auth; ${admin} await admin.rpc('close_job', { p_organization_id: parsed.data.organizationId });`,
    ),
  ).toEqual([]);
  expect(actionFindings(`${context} ${admin} await admin.rpc('close_job', { p_job_id: rawInput });`)).toEqual(
    [
      'rpc close_job: does not visibly pass its organization and has no p_organization_id among its arguments',
    ],
  );
  expect(
    actionFindings(
      `${context} await createSupabaseAdminClient().rpc('withdraw_own_request', { p_id: rawInput });`,
    ),
  ).toEqual(['rpc withdraw_own_request: takes no organization argument and has no tenant-scope annotation']);
  expect(
    actionFindings(
      `${context} ${admin} await admin.from('jobs').update({ done: true }).eq('organization_id', rawInput.organizationId);`,
    ),
  ).toEqual([
    "jobs: organization value `rawInput.organizationId` is the Server Action's raw parameter rawInput",
  ]);
});

test('each call of a function without an organization argument states its own reason', () => {
  const call = "await admin.rpc('withdraw_own_request', { p_id: rawInput });";
  const reason = '// tenant-scope: own-user-row — the function refuses an actor who is not the author';
  const problems = (body: string): string[] =>
    actionFindings(`const admin = createSupabaseAdminClient();\n${body}`);
  const has = (problem: string): string =>
    `rpc withdraw_own_request: takes no organization argument and has ${problem}`;
  expect(problems(`${reason}\n${call}`)).toEqual([]);
  expect(problems(`${reason}\n${call}\n${reason}\n${call}`)).toEqual([]);
  expect(problems(call)).toEqual([has('no tenant-scope annotation')]);
  // The reason of the first caller never covers a second one, in the next statement or in the same line.
  expect(problems(`${reason}\n${call}\n${call}`)).toEqual([has('no tenant-scope annotation')]);
  expect(problems(`${reason}\n${call} ${call}`)).toEqual([has('no tenant-scope annotation')]);
  expect(
    problems(`// tenant-scope: reviewed — the function refuses an actor who is not the author\n${call}`),
  ).toEqual([has('unknown tenant-scope reason "reviewed"')]);
  expect(problems(`// tenant-scope: own-user-row — the own request\n${call}`)).toEqual([
    has('tenant-scope own-user-row needs a "— why" explanation of 30 or more characters'),
  ]);
  // Once a function takes an organization, no comment excuses a visible call that leaves it out.
  expect(problems(`${reason}\nawait admin.rpc('close_job', { p_job_id: rawInput });`)).toEqual([
    'rpc close_job: does not visibly pass its organization and has no p_organization_id among its arguments',
  ]);
});

const HAS_NO_ORGANIZATION =
  'rpc close_job: does not visibly pass its organization and has no p_organization_id among its arguments';

test('planted arguments: a comment excuses only arguments the scan cannot read', () => {
  const problems = (args: string, name = "'close_job'", reason = 'built-from-context'): string[] =>
    actionFindings(
      `const auth = await resolveActionContext(); if (!auth.success) return auth;\nconst admin = createSupabaseAdminClient();\n// tenant-scope: ${reason} — the helper sets the organization of the resolved context\nawait admin.rpc(${name}${args});`,
    );
  // A page cursor is all that these spreads can add: the function took an organization later.
  for (const args of [
    '',
    ', { p_limit: 100, ...(after === null ? {} : { p_after: after }) }',
    ', { p_limit: 100, ...(after !== undefined && { p_after: after }) }',
    ", rpcArgs('close_job', { p_limit: 100, ...{ p_after: after } })",
  ])
    expect(problems(args)).toEqual([HAS_NO_ORGANIZATION]);
  expect(problems(', { p_job_id: rawInput }', "('close_job' as const)")).toEqual([HAS_NO_ORGANIZATION]);
  // One side of a condition is not every path, and a value the scan cannot follow stays unread: here the comment is the reason.
  for (const args of [
    ', { ...(auth.context.isManagerOrAbove && { p_organization_id: auth.context.orgId }) }',
    ', { ...rawInput }',
    ', { [key]: rawInput }',
    ', prepared.arguments',
    ', builtArguments(auth.context)',
  ]) {
    expect(problems(args)).toEqual([]);
    expect(problems(args, "'close_job'", 'own-user-row')).toEqual([
      'rpc close_job: does not visibly pass its organization and has tenant-scope own-user-row, but arguments the scan cannot read need built-from-context or cross-organization-by-design',
    ]);
  }
});

test('planted overrides: no helper, branch or changed object hides a raw organization', () => {
  const own = '// tenant-scope: own-user-row — the function refuses an actor who is not the author\n';
  const built =
    '// tenant-scope: built-from-context — helper adds the resolved organization to these arguments\n';
  const call = (args: string): string => `await admin.rpc('close_job', ${args});`;
  const args = 'args(auth.context.orgId, rawInput)';
  const raw = "rpc close_job: organization value `rawInput` is the Server Action's raw parameter rawInput";
  const unread = 'rpc close_job: does not visibly pass its organization and has no tenant-scope annotation';
  const cases: [problem: string, body: string, helper?: string][] = [
    [
      unread,
      call(args),
      'function args(org, x) { return { p_organization_id: org, ...(x ? { p_organization_id: x } : {}) }; }',
    ],
    [
      unread,
      call(`{ ...${args} }`),
      'function args(org, x) { if (x) return; return { p_organization_id: org }; }',
    ],
    [unread, `const args = (org) => ({ p_organization_id: org }); ${call('args(rawInput)')}`],
    [
      unread,
      call(args),
      'function args(org, x) { const a = { p_organization_id: org }; if (x) a.p_organization_id = x; return a; }',
    ],
    [
      'rpc close_job: does not visibly pass its organization and has tenant-scope own-user-row, but arguments the scan cannot read need built-from-context or cross-organization-by-design',
      `${own}${call('args()')}`,
      'function args() { return { p_organization_id: undefined }; }',
    ],
    [raw, `let a = { p_organization_id: rawInput };\n${built}${call('a')}`],
    [
      raw,
      `const tenant = { p_organization_id: rawInput }; const payload = { ...tenant, p_job_id: id };\n${built}${call("rpcArgs('close_job', { ...payload })")}`,
    ],
    [unread, `const a = { ...b }; const b = { ...a };\n${call('a')}`],
    [
      raw,
      `const inner = () => { const a = { p_organization_id: auth.context.orgId }; }; const a = { p_organization_id: rawInput };\n${built}${call("rpcArgs('close_job', a)")}`,
    ],
    [
      HAS_NO_ORGANIZATION,
      `const cursor = after !== undefined && { p_after: after };\n${built}${call('{ p_limit: 100, ...cursor }')}`,
    ],
    [
      raw,
      `${built}${call('{ p_organization_id: auth.context.orgId, ...(rawInput ? { p_organization_id: rawInput } : {}) }')}`,
    ],
    [raw, `${built}${call('{ ...rest, ...(rest && { p_organization_id: rawInput }) }')}`],
  ];
  for (const [problem, body, helper] of cases)
    expect(
      actionFindings(
        `const auth = await resolveActionContext(); if (!auth.success) return auth;\nconst admin = createSupabaseAdminClient();\n${body}`,
        helper,
      ),
    ).toEqual([problem]);
});

test('planted replacements: the organization is the last word of its arguments', () => {
  const problems = (body: string, helper?: string): string[] =>
    actionFindings(
      `const auth = await resolveActionContext(); if (!auth.success) return auth;\nconst admin = createSupabaseAdminClient();\n${body}`,
      helper,
    );
  const own = 'p_organization_id: auth.context.orgId';
  const unread = 'rpc close_job: does not visibly pass its organization and has no tenant-scope annotation';
  for (const body of [
    `await admin.rpc('close_job', { ${own}, ...rawInput });`,
    `await admin.rpc('close_job', { ${own}, ...targetColumns(rawInput) });`,
    `await admin.rpc('close_job', rpcArgs('close_job', { ${own}, ...(rawInput && { ...rawInput }) }));`,
    `await admin.rpc('close_job', { ${own}, [key]: rawInput });`,
    `const args = { ${own} }; await admin.rpc('close_job', { ...args, ...rawInput });`,
    `const args = { ${own} }; args.p_organization_id = rawInput; await admin.rpc('close_job', args);`,
    `const args = { ${own} }; args[key] = rawInput; await admin.rpc('close_job', args);`,
    `let args = { ${own} }; if (rawInput) args = rawInput; await admin.rpc('close_job', args);`,
    `const args = { ${own} }; ({ id: args.p_organization_id } = rawInput); await admin.rpc('close_job', args);`,
    `let args = { ${own} }; [args] = [rawInput]; await admin.rpc('close_job', rpcArgs('close_job', args));`,
    `let args = { ${own} }; for (args of rawInput) await admin.rpc('close_job', args);`,
    `const extra = { p_job_id: 1 }; extra.p_organization_id = rawInput; await admin.rpc('close_job', { ${own}, ...extra });`,
    `const args = { ${own} }; const draft = args; draft.p_organization_id = rawInput; await admin.rpc('close_job', args);`,
    `const args = rawInput; const send = () => { if (preview) { const args = { ${own} }; return show(args); } return run(() => admin.rpc('close_job', args)); }; await send();`,
    `let args = { ${own} }; const change = () => { ({ args, ...args } = rawInput); }; await admin.rpc('close_job', args);`,
    `const args = { ${own} }; const draft = args; draft[key] = rawInput; await admin.rpc('close_job', preview ? { ${own} } : args);`,
    `const args = { ${own} }; for (const draft of [args]) draft[key] = rawInput; await admin.rpc('close_job', args);`,
    `const args = { ${own} }; [args].forEach((draft) => { draft[key] = rawInput; }); await admin.rpc('close_job', args);`,
    // Which of two objects is passed, and what changed it before, stays a reviewer's question.
    `await admin.rpc('close_job', rawInput ? { ${own}, p_job_id: rawInput } : { ${own} });`,
    // A function that runs later reads what the outer variable holds then.
    `const args = { ${own} }; const draft = args; draft[key] = rawInput; const send = () => admin.rpc('close_job', args); await send();`,
  ])
    expect(problems(body)).toEqual([unread]);
  for (const body of [
    `await admin.rpc('close_job', { ...rawInput, [key]: rawInput, ${own} });`,
    `const args = { ...rawInput, ${own} }; await admin.rpc('close_job', { ...args, p_job_id: rawInput });`,
    `await admin.rpc('close_job', { ${own}, ...(after ? { p_after: after } : {}) });`,
    `await admin.rpc('close_job', { 'p_organization_id': auth.context.orgId, p_job_id: rawInput });`,
    `const args = { ${own}, p_job_id: 1 }; args.p_job_id = rawInput; await admin.rpc('close_job', args);`,
    `const show = (args) => { args = rawInput; }; const args = { ${own} }; await admin.rpc('close_job', args);`,
    // A new value for another name leaves the first object as it is.
    `const args = { ${own} }; let draft = args; if (rawInput) draft = { p_job_id: 1 }; await admin.rpc('close_job', args);`,
  ])
    expect(problems(body)).toEqual([]);
  // Nor does a comment excuse a missing organization that a nested function reads.
  expect(
    problems(
      `const args = { p_job_id: 1 }; const send = () => {\n// tenant-scope: built-from-context — the helper sets the organization of the resolved context\nreturn admin.rpc('close_job', args); }; await send();`,
    ),
  ).toHaveLength(1);
  // A write in another function of the file changes an object of that function.
  expect(
    problems(
      `const args = { ${own} }; await admin.rpc('close_job', args);`,
      'function rename(draft, x) { draft.p_organization_id = x; }',
    ),
  ).toEqual([]);
  // A write that cannot supply the organization leaves its absence visible: no comment excuses it.
  for (const write of ['args.p_job_id = 2', 'args = { p_job_id: 2 }'])
    expect(
      problems(
        `let args = { p_job_id: 1 }; ${write};\n// tenant-scope: built-from-context — the helper sets the organization of the resolved context\nawait admin.rpc('close_job', args);`,
      ),
    ).toEqual([HAS_NO_ORGANIZATION]);
  // The organization itself is no longer the trusted value once its binding is written again.
  const replaced = (name: string): string =>
    `rpc close_job: organization value \`${name}\` does not derive from a resolved context or a loaded row (${name}, which is written again)`;
  expect(
    problems(
      `let p_organization_id = auth.context.orgId; p_organization_id = rawInput; await admin.rpc('close_job', { p_organization_id });`,
    ),
  ).toEqual([replaced('p_organization_id')]);
  expect(
    problems(
      `let id = rawInput; const own = await resolveActionContextFor(id); if (!own.success) return own; id = rawInput.other; await admin.rpc('close_job', { p_organization_id: id });`,
    ),
  ).toEqual([replaced('id')]);
  expect(
    problems(
      `const context = auth.context; context.orgId = rawInput; await admin.rpc('close_job', { p_organization_id: context['orgId'] });`,
    ),
  ).toEqual([replaced('context').replace('`context`', "`context['orgId']`")]);
  for (const later of ['[key]: rawInput', 'p_organization_id() {}'])
    expect(
      problems(
        `const args = { ${own}, ${later} }; await admin.rpc('close_job', { p_organization_id: args.p_organization_id });`,
      ),
    ).toEqual([
      'rpc close_job: organization value `args.p_organization_id` does not derive from a resolved context or a loaded row (p_organization_id of an object literal)',
    ]);
  // A raw spread wins over a parameter that answers for itself.
  expect(
    problems(
      `await Promise.all([auth.context.orgId].map((orgId) => { const row = { organization_id: orgId, ...rawInput }; return admin.rpc('close_job', { p_organization_id: row.organization_id }); }));`,
    ),
  ).toEqual([
    "rpc close_job: organization value `row.organization_id` is the Server Action's raw parameter rawInput",
  ]);
  // An element of a raw list is raw, however its member is read; one of a trusted list is not.
  const eachRow = (list: string, read: string): string[] =>
    problems(
      `await Promise.all(${list}.map((item) => { const row = { organization_id: auth.context.orgId, ...item }; return admin.rpc('close_job', { p_organization_id: ${read} }); }));`,
    );
  for (const read of ["row['organization_id']", 'row.organization_id'])
    expect(eachRow('rawInput', read)).toEqual([
      `rpc close_job: organization value \`${read}\` is the Server Action's raw parameter rawInput`,
    ]);
  expect(eachRow('[auth.context]', 'row.organization_id')).toEqual([]);
  // A callback the scan does not know may receive anything, so its spread may replace the organization.
  expect(
    problems(
      `await each(rawInput, (item) => { const row = { organization_id: auth.context.orgId, ...item }; return admin.rpc('close_job', { p_organization_id: row['organization_id'] }); });`,
    ),
  ).toEqual([
    "rpc close_job: organization value `row['organization_id']` does not derive from a resolved context or a loaded row (an object literal)",
  ]);
  // A trusted spread that lacks the member leaves the raw value before it.
  expect(
    problems(
      `const input = { organization_id: rawInput, ...auth.context }; await admin.rpc('close_job', { p_organization_id: input['organization_id'] });`,
    ),
  ).toEqual([
    "rpc close_job: organization value `input['organization_id']` is the Server Action's raw parameter rawInput",
  ]);
  // The variable of the inner block is the one the call reads.
  expect(
    problems(
      `const id = auth.context.orgId; if (rawInput) { const id = rawInput; await admin.rpc('close_job', rawInput ? { p_organization_id: id } : { ${own} }); }`,
    ),
  ).toEqual(["rpc close_job: organization value `id` is the Server Action's raw parameter rawInput"]);
  // An insert's row is read the same way.
  const row = 'organization_id: auth.context.orgId';
  for (const body of [
    `await admin.from('jobs').insert({ ${row}, ...rawInput });`,
    `await admin.from('jobs').insert({ ${row}, [String('organization_id')]: rawInput });`,
    `await admin.from('jobs').insert({ organization_id() {} });`,
    `await admin.from('jobs').upsert({ set organization_id(value) {} });`,
    `let row = { ${row} }; row = { title: 'x' }; await admin.from('jobs').insert(row);`,
    `const rows = [{ ${row} }]; for (const row of rows) row.organization_id = rawInput; await admin.from('jobs').insert(rows);`,
    `const rows = [{ ${row} }]; const change = () => { rows[0].organization_id = rawInput; }; await admin.from('jobs').insert(rows);`,
    `const rows = [{ ${row} }]; await admin.from('jobs').insert(rows.concat({ ${row}, ...rawInput }));`,
    `const one = { ${row} }, two = { ${row} }; for (const draft of [one, two]) draft[key] = rawInput; await admin.from('jobs').insert(preview ? one : two);`,
    `const rows = [{ ${row} }]; const save = () => admin.from('jobs').insert(rows); await save();`,
    `const base = { ${row} }; await admin.from('jobs').insert(rawInput.map((title) => ({ title, ...base })));`,
  ])
    expect(problems(body)).toEqual(['jobs: no organization filter and no tenant-scope annotation']);
  for (const body of [
    `await admin.from('jobs').insert({ ...rawInput, ${row} });`,
    `await admin.from('jobs').insert({ ...rawInput, 'organization_id': auth.context.orgId });`,
    `const rows = [{ ${row} }]; rows[0].title = 'x'; await admin.from('jobs').insert(rows);`,
    `const rows = [{ ${row} }]; await admin.from('jobs').insert(rows.concat([{ ${row} }], ...[rows]));`,
    `const base = { ${row} }; await admin.from('jobs').insert(rawInput.map((title) => ({ title, ...base, ${row} })));`,
  ])
    expect(problems(body)).toEqual([]);
});

test('planted callees: a wrapped or quoted call is still a call', () => {
  const none = 'rpc withdraw_own_request: takes no organization argument and has no tenant-scope annotation';
  for (const callee of ['(admin.rpc)', "admin['rpc']", '(admin["rpc"])', 'admin[`rpc`]', 'admin.rpc!']) {
    const call = `await ${callee}('withdraw_own_request', { p_id: rawInput });`;
    expect(actionFindings(call)).toEqual([none]);
    expect(MAY_QUERY.test(call)).toBe(true);
  }
  for (const callee of ['(admin.from)', "admin['from']", "(admin['from'])", 'admin\n  .from']) {
    const call = `await ${callee}('jobs').select('id');`;
    expect(actionFindings(call)).toEqual(['jobs: no organization filter and no tenant-scope annotation']);
    expect(MAY_QUERY.test(call)).toBe(true);
  }
});

test('planted comments: only a real comment of the call itself is its reason', () => {
  const text = 'tenant-scope: own-user-row — the function refuses an actor who is not the author';
  const none = 'rpc withdraw_own_request: takes no organization argument and has no tenant-scope annotation';
  const call = "await admin.rpc('withdraw_own_request', { p_id: rawInput });";
  // A name that every object inherits is no reason.
  expect(
    actionFindings(
      `// tenant-scope: constructor — the function refuses an actor who is not the author\n${call}`,
    ),
  ).toEqual([
    'rpc withdraw_own_request: takes no organization argument and has unknown tenant-scope reason "constructor"',
  ]);
  // The comment of a scoped query inside the arguments is stale there and excuses nothing around it.
  expect(
    actionFindings(
      `const auth = await resolveActionContext(); if (!auth.success) return auth;\nawait admin.rpc('withdraw_own_request', {\n  p_id: await first(\n    // ${text}\n    admin.from('jobs').select('id').eq('organization_id', auth.context.orgId),\n  ),\n});`,
    ),
  ).toEqual([none]);
  // Nor does the comment of a scoped query excuse the next one in its line.
  expect(
    actionFindings(
      `const auth = await resolveActionContext(); if (!auth.success) return auth;\nawait Promise.all([\n  // ${text}\n  admin.from('jobs').select('id').eq('organization_id', auth.context.orgId), admin.from('jobs').select('id'),\n]);`,
    ),
  ).toEqual(['jobs: no organization filter and no tenant-scope annotation']);
  // Text in a string or a template is no comment.
  expect(actionFindings(`const note = \`\n// ${text}\n\`; ${call}`)).toEqual([none]);
  expect(
    actionFindings(`await admin.rpc('withdraw_own_request', { p_id: rawInput, p_note: '// ${text}' });`),
  ).toEqual([none]);
  // Above a nested query it stands before the outer call's argument, and is stale there too.
  expect(
    actionFindings(
      `const auth = await resolveActionContext(); if (!auth.success) return auth;\nawait admin.rpc('withdraw_own_request',\n// ${text}\nawait admin.from('jobs').select('id').eq('organization_id', auth.context.orgId).then(({ data }) => ({ p_id: data[0].id })));`,
    ),
  ).toEqual([none]);
  // Beside the call on its own chain it is.
  expect(
    actionFindings(`await admin\n  // ${text}\n  .rpc('withdraw_own_request', { p_id: rawInput });`),
  ).toEqual([]);
});

test('planted origin cases: rows, local helpers and their callers', () => {
  const admin = 'const admin = createSupabaseAdminClient();';
  const unscopedRow =
    "\n// tenant-scope: by-id-then-verified — the job's organization must be resolved before use\nconst { data: job } = await admin.from('jobs').select('organization_id').eq('id', rawInput).single();\n";
  expect(
    actionFindings(
      `${admin} ${unscopedRow} await admin.rpc('close_job', { p_organization_id: job.organization_id });`,
    ),
  ).toEqual([
    "rpc close_job: organization value `job.organization_id` does not derive from a resolved context or a loaded row (an unscoped read of 'jobs')",
  ]);
  expect(
    actionFindings(
      `${admin} ${unscopedRow} const auth = await resolveActionContextFor(job.organization_id); if (!auth.success) return auth; await admin.rpc('close_job', { p_organization_id: job.organization_id });`,
    ),
  ).toEqual([]);
  const helper =
    "async function close(admin, { orgId }) { await admin.from('jobs').delete().eq('organization_id', orgId); }";
  expect(
    actionFindings(
      `const auth = await resolveActionContext(); if (!auth.success) return auth; await close(createSupabaseAdminClient(), { orgId: auth.context.orgId });`,
      helper,
    ),
  ).toEqual([]);
  expect(actionFindings(`await close(createSupabaseAdminClient(), { orgId: rawInput });`, helper)).toEqual([
    "jobs: organization value `orgId` is the Server Action's raw parameter rawInput",
  ]);
});

test('planted verifier cases: only a verifier of the same binding, called before the use, vouches', () => {
  const parse = 'const parsed = inputSchema.safeParse(rawInput); if (!parsed.success) return;';
  const admin = 'const admin = createSupabaseAdminClient();';
  const verify =
    'const auth = await resolveActionContextFor(parsed.data.organizationId); if (!auth.success) return auth;';
  const rpc = "await admin.rpc('close_job', { p_organization_id: parsed.data.organizationId });";
  const raw =
    "rpc close_job: organization value `parsed.data.organizationId` is the Server Action's raw parameter rawInput";
  expect(actionFindings(`${parse} ${verify} ${admin} ${rpc}`)).toEqual([]);
  // A block-scoped `parsed` shadows the verified one: same text, another binding.
  expect(
    actionFindings(
      `${parse} ${verify} ${admin} { const parsed = { data: { organizationId: rawInput } }; ${rpc} }`,
    ),
  ).toEqual([raw]);
  // The verifier runs after the value is used.
  expect(actionFindings(`${parse} ${admin} ${rpc} ${verify}`)).toEqual([raw]);
  // A resolver that does not verify its argument vouches for nothing.
  expect(
    actionFindings(
      `${parse} const auth = await requireAuth(parsed.data.organizationId); if (!auth.success) return auth; ${admin} ${rpc}`,
    ),
  ).toEqual([raw]);
  // A local helper that passes its own first parameter to a verifier verifies too.
  expect(
    actionFindings(
      `${parse} const auth = await contextFor(parsed.data.organizationId); if (!auth.success) return auth; ${admin} ${rpc}`,
      'async function contextFor(organizationId) { return resolveActionContextFor(organizationId); }',
    ),
  ).toEqual([]);
});

test('planted user scopes: a user_id filter scopes rows only with a trusted user id', () => {
  const admin = 'const admin = createSupabaseAdminClient();';
  const read = (userId: string): string =>
    `const { data: member } = await admin.from('organization_members').select('organization_id').eq('user_id', ${userId}).single(); await admin.rpc('close_job', { p_organization_id: member.organization_id });`;
  expect(
    actionFindings(
      `const user = await getAuthenticatedUser(); if (!user) return; ${admin} ${read('user.id')}`,
    ),
  ).toEqual([]);
  expect(
    actionFindings(
      `const auth = await resolveActionContext(); if (!auth.success) return auth; ${admin} ${read('auth.context.userId')}`,
    ),
  ).toEqual([]);
  expect(actionFindings(`${admin} ${read('rawInput')}`)).toEqual([
    "rpc close_job: organization value `member.organization_id` is the Server Action's raw parameter rawInput",
  ]);
});

test('an overloaded database function contributes the Args of every variant', () => {
  const types = ts.createSourceFile(
    'database.types.ts',
    [
      'export type Database = { public: { Functions: {',
      '  single: { Args: { p_id: string }; Returns: undefined };',
      '  overloaded: | { Args: { p_id: string }; Returns: undefined } | { Args: { p_org_id: string; p_id: string }; Returns: undefined };',
      '  split_args: { Args: { p_id: string } | { organization_id: string }; Returns: undefined };',
      '} } };',
    ].join('\n'),
    ts.ScriptTarget.Latest,
    true,
  );
  expect(Object.fromEntries(functionOrganizationArguments(types))).toEqual({
    single: null,
    overloaded: 'p_org_id',
    split_args: 'organization_id',
  });
});
