import ts from 'typescript';
import {
  organizationOrigin,
  originScope as moduleOriginScope,
  returnedExpressions,
  type Origin,
  type OriginScope,
} from './organization-origin';
import { heldValue, isOwnBinding, leavesOut, shownOrganization } from './rpc-arguments';
import { commentsAbove, lineComments, type LineComment } from './source-comments';
import { chainCalls, continuationCalls, stringValue, unwrap, type ChainCall } from './query-chains';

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
export const MAY_QUERY = /\brpc\b|[.[]\s*['"`(]*from\b|tenant-scope:/;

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

/** What the scan of one file reads and collects. */
interface Scan {
  file: string;
  source: ts.SourceFile;
  tables: ReadonlySet<string>;
  functions: ReadonlyMap<string, string | null>;
  comments: LineComment[];
  annotations: Annotation[];
  findings: TenantFinding[];
  originScope: OriginScope;
}

/** What is wrong with the annotation that excuses a call, or undefined when it excuses it. */
function reviewedReason(
  { annotations, comments }: Scan,
  top: ts.Expression,
  call: ts.CallExpression,
  unreadableArguments = false,
): string | undefined {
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
}

/** The findings of one `.rpc(…)` call. */
function scanRpc(scan: Scan, node: ts.CallExpression, receiver: ts.Expression): void {
  const { file, source, functions, findings, originScope } = scan;
  if (isRlsClient(receiver)) return;
  const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const name = stringValue(node.arguments[0] && unwrap(node.arguments[0]));
  const table = `rpc ${name ?? '<runtime name>'}`;
  if (name !== undefined && functions.get(name) === null) {
    const problem = reviewedReason(scan, chainCalls(node).top, node);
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
      : reviewedReason(scan, chainCalls(node).top, node, shown.passed === 'unknown');
  if (problem)
    findings.push({
      file,
      line,
      table,
      problem: `does not visibly pass its organization and has ${problem}`,
    });
}

/** The findings of one `.from(…)` chain. */
function scanTable(scan: Scan, node: ts.CallExpression, name: ts.Node, receiver: ts.Expression): void {
  const { file, source, tables, findings, originScope } = scan;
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
  const problem = reviewedReason(scan, top, node);
  if (problem) findings.push({ file, line, table, problem: `no organization filter and ${problem}` });
}

export function scanTenantScope(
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
  const originScope = moduleOriginScope(source);
  const scan: Scan = { file, source, tables, functions, comments, annotations, findings, originScope };

  ts.forEachChild(source, function visit(node) {
    ts.forEachChild(node, visit);
    const called = ts.isCallExpression(node) ? calledMember(node) : undefined;
    if (!ts.isCallExpression(node) || !called) return;
    if (called.method === 'rpc') scanRpc(scan, node, called.receiver);
    if (called.method === 'from') scanTable(scan, node, called.name, called.receiver);
  });
  return { findings, annotations };
}
