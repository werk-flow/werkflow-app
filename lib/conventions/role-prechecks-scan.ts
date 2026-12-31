import ts from 'typescript';
import { resolveSpecifier } from './module-specifier';
import {
  definesExport,
  findUnpairedActionViews,
  withoutExtension,
  type RepositoryText,
  type UnpairedView,
} from './action-prechecks-scan';
import { parseProductSource } from './product-sources';
import { unwrap } from './query-chains';
import { MINIMUM_REASON_LENGTH } from './register-reasons';
import type { ExportReference } from '@/lib/ui/action-prechecks';
import type { RolePrecheck } from '@/lib/ui/role-prechecks';

// The pure scanner behind lib/conventions/role-prechecks.test.ts. It reads
// source texts only, so the test can plant a defect without touching the tree.
//
// A Server Action is guarded by a role rule when it reaches, through its own
// body and the lib/ functions it calls on every path, an `if` that refuses
// (returns a failure, throws or leaves the page) on the rule's predicate being
// false: `!canDoOfficeWork(role)` or `!context.isManagerOrAbove`, alone or as
// one alternative of `||`. A condition joined by `&&` is an object or state
// rule (own record, assigned work) and stays out of the role rule.

type FunctionKey = string;
type ModuleFacts = {
  readonly source: ts.SourceFile;
  /** Local name to the imported module (without extension) and export name. */
  readonly imports: ReadonlyMap<string, { readonly module: string; readonly name: string }>;
  readonly functions: ReadonlyMap<string, ts.Node>;
};

const SOURCE_FILE = /\.tsx?$/;
// A Büro-only comparison is part of the Büro-manages-employees rule (`bueroMayManage`), not a role rule of its own.
const ROLE_LITERALS = new Set(['admin', 'employee']);

/** React's `cache(fn)` is `fn` for each request, so the scan reads through it. */
function cachedFunction(initializer: ts.Expression | undefined): ts.Expression | undefined {
  return initializer &&
    ts.isCallExpression(initializer) &&
    ts.isIdentifier(initializer.expression) &&
    initializer.expression.text === 'cache' &&
    initializer.arguments.length === 1
    ? initializer.arguments[0]
    : initializer;
}

function moduleFacts(path: string, text: string): ModuleFacts {
  const source = parseProductSource(path, text);
  const imports = new Map<string, { module: string; name: string }>();
  const functions = new Map<string, ts.Node>();
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const target = resolveSpecifier(path, statement.moduleSpecifier.text);
      const bindings = statement.importClause?.namedBindings;
      if (target && bindings && ts.isNamedImports(bindings) && !statement.importClause?.isTypeOnly) {
        for (const element of bindings.elements) {
          if (!element.isTypeOnly)
            imports.set(element.name.text, {
              module: target,
              name: (element.propertyName ?? element.name).text,
            });
        }
      }
    }
    if (ts.isFunctionDeclaration(statement) && statement.name && statement.body)
      functions.set(statement.name.text, statement.body);
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const initializer = cachedFunction(declaration.initializer);
        if (
          ts.isIdentifier(declaration.name) &&
          initializer &&
          (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
        )
          functions.set(declaration.name.text, initializer.body);
      }
    }
  }
  return { source, imports, functions };
}

/** The operands of `operator` in a condition: `a || b || c` is three, anything else one. */
function operands(node: ts.Expression, operator: ts.SyntaxKind): ts.Expression[] {
  const inner = unwrap(node);
  if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === operator)
    return [...operands(inner.left, operator), ...operands(inner.right, operator)];
  return [inner];
}

/**
 * Whether `node` is the rule's predicate: `predicate(…)`, `x.field` or `field`.
 * The call resolves through the module's imports, so an alias still counts and a
 * same-named local function does not.
 */
function isRule(node: ts.Expression, rule: RolePrecheck, module: string, facts: ModuleFacts): boolean {
  const inner = unwrap(node);
  if (ts.isCallExpression(inner) && ts.isIdentifier(inner.expression)) {
    const local = inner.expression.text;
    const callee = facts.imports.get(local) ?? { module, name: local };
    return (
      callee.module === withoutExtension(rule.predicate.module) && callee.name === rule.predicate.exportName
    );
  }
  if (rule.contextField === null) return false;
  if (ts.isPropertyAccessExpression(inner)) return inner.name.text === rule.contextField;
  return ts.isIdentifier(inner) && inner.text === rule.contextField;
}

/** Whether `node` is the rule's predicate being false: `!predicate(…)`, `!x.field` or `!field`. */
function negatesRule(node: ts.Expression, rule: RolePrecheck, module: string, facts: ModuleFacts): boolean {
  return (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.ExclamationToken &&
    isRule(node.operand, rule, module, facts)
  );
}

const LEAVING_CALLS = new Set(['redirect', 'notFound', 'forbidden', 'unauthorized']);
/** A returned failure: a failed result, an error, or a refusal code handed to a local helper (`fail('not_authorized')`). */
const FAILURE = /success:\s*false|\berror:|'(?:not_authorized|forbidden)'/;

/**
 * Whether the branch refuses on every path: one of its own statements throws,
 * leaves the page, or returns a failure. A branch that refuses only after a
 * further check (an Admin-only document among others) is an object rule.
 */
function refuses(statement: ts.IfStatement, source: ts.SourceFile): boolean {
  const branch = statement.thenStatement;
  const steps = ts.isBlock(branch) ? branch.statements : [branch];
  return steps.some((step) => {
    if (ts.isThrowStatement(step)) return true;
    if (ts.isReturnStatement(step))
      return step.expression !== undefined && FAILURE.test(step.expression.getText(source));
    if (!ts.isExpressionStatement(step)) return false;
    const call = step.expression;
    return (
      ts.isCallExpression(call) && ts.isIdentifier(call.expression) && LEAVING_CALLS.has(call.expression.text)
    );
  });
}

/**
 * Whether a returned `condition ? value : failure` refuses by the rule: it is
 * `if (!condition) return failure`, so each `&&` operand of the condition
 * being the rule's predicate refuses by it.
 */
function refusesByChoice(
  choice: ts.ConditionalExpression,
  rule: RolePrecheck,
  module: string,
  facts: ModuleFacts,
): boolean {
  return (
    FAILURE.test(choice.whenFalse.getText(facts.source)) &&
    !FAILURE.test(choice.whenTrue.getText(facts.source)) &&
    operands(choice.condition, ts.SyntaxKind.AmpersandAmpersandToken).some((operand) =>
      isRule(operand, rule, module, facts),
    )
  );
}

const SHORT_CIRCUIT = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

/**
 * Whether the branch can return a success: `if (own) return { success: true, … }`.
 * What follows runs only on the other path, as `own || office` would. A
 * returned name or call (`return auth`, `return fail(auth.error)`) usually
 * passes a failure on, so only a literal result counts.
 */
function exitsWithSuccess(statement: ts.IfStatement): boolean {
  const branch = statement.thenStatement;
  return (ts.isBlock(branch) ? branch.statements : [branch]).some((step) => {
    if (!ts.isReturnStatement(step) || step.expression === undefined) return false;
    const value = unwrap(step.expression);
    const text = value.getText();
    return (
      /success:\s*true/.test(text) ||
      ((ts.isObjectLiteralExpression(value) || ts.isArrayLiteralExpression(value)) && !FAILURE.test(text))
    );
  });
}

/**
 * What a function does on every path: the `if` statements of its own
 * statement list (and of a `try` block), and the functions it calls outside
 * a branch, a loop, a short circuit or a callback. A guard runs
 * unconditionally (docs/technical/security.md), so a refusal inside another
 * branch, after an early success, or in a helper called only on one, guards
 * no action.
 */
function unconditionalSteps(body: ts.Node): {
  ifs: ts.IfStatement[];
  choices: ts.ConditionalExpression[];
  calls: Set<string>;
} {
  const ifs: ts.IfStatement[] = [];
  const choices: ts.ConditionalExpression[] = [];
  const calls = new Set<string>();
  const expression = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isConditionalExpression(node)) return expression(node.condition);
    if (ts.isBinaryExpression(node) && SHORT_CIRCUIT.has(node.operatorToken.kind))
      return expression(node.left);
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) calls.add(node.expression.text);
    ts.forEachChild(node, expression);
  };
  let exited = false;
  const statement = (node: ts.Node): void => {
    if (exited) return;
    if (ts.isBlock(node)) node.statements.forEach(statement);
    else if (ts.isTryStatement(node)) statement(node.tryBlock);
    else if (ts.isIfStatement(node)) {
      ifs.push(node);
      expression(node.expression);
      exited = exitsWithSuccess(node);
    } else if (
      ts.isReturnStatement(node) &&
      node.expression &&
      ts.isConditionalExpression(unwrap(node.expression))
    ) {
      const choice = unwrap(node.expression);
      if (ts.isConditionalExpression(choice)) choices.push(choice);
      expression(node.expression);
    } else if (
      ts.isIterationStatement(node, false) ||
      ts.isSwitchStatement(node) ||
      ts.isLabeledStatement(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node)
    )
      return;
    else expression(node);
  };
  if (ts.isBlock(body)) statement(body);
  else {
    const choice = ts.isExpression(body) ? unwrap(body) : body;
    if (ts.isConditionalExpression(choice)) choices.push(choice);
    expression(body);
  }
  return { ifs, choices, calls };
}

function ifStatements(node: ts.Node): ts.IfStatement[] {
  const found: ts.IfStatement[] = [];
  const visit = (child: ts.Node): void => {
    if (ts.isIfStatement(child)) found.push(child);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

class ReachIndex {
  private readonly modules = new Map<string, ModuleFacts | null>();
  private readonly direct = new Map<FunctionKey, ReadonlySet<string>>();
  private readonly callees = new Map<FunctionKey, readonly FunctionKey[]>();

  constructor(
    private readonly repository: RepositoryText,
    private readonly table: readonly RolePrecheck[],
  ) {}

  facts(module: string): ModuleFacts | null {
    const known = this.modules.get(module);
    if (known !== undefined) return known;
    const path = [`${module}.ts`, `${module}.tsx`, `${module}/index.ts`, module].find(
      (candidate) => SOURCE_FILE.test(candidate) && this.repository.has(candidate),
    );
    const facts = path === undefined ? null : moduleFacts(path, this.repository.get(path) ?? '');
    this.modules.set(module, facts);
    return facts;
  }

  private readonly stepsByKey = new Map<FunctionKey, ReturnType<typeof unconditionalSteps> | null>();

  private steps(key: FunctionKey): (ReturnType<typeof unconditionalSteps> & { facts: ModuleFacts }) | null {
    const [module = '', name = ''] = key.split('#');
    const facts = this.facts(module);
    let steps = this.stepsByKey.get(key);
    if (steps === undefined) {
      const body = facts?.functions.get(name);
      steps = body ? unconditionalSteps(body) : null;
      this.stepsByKey.set(key, steps);
    }
    return facts && steps ? { ...steps, facts } : null;
  }

  /** Rules the function refuses by in its own body. */
  private directRules(key: FunctionKey): ReadonlySet<string> {
    const known = this.direct.get(key);
    if (known) return known;
    const found = new Set<string>();
    const entry = this.steps(key);
    const [module = ''] = key.split('#');
    if (entry) {
      for (const statement of entry.ifs) {
        if (!refuses(statement, entry.facts.source)) continue;
        for (const rule of this.table) {
          if (
            operands(statement.expression, ts.SyntaxKind.BarBarToken).some((option) =>
              negatesRule(option, rule, module, entry.facts),
            )
          )
            found.add(rule.rule);
        }
      }
      for (const choice of entry.choices) {
        for (const rule of this.table)
          if (refusesByChoice(choice, rule, module, entry.facts)) found.add(rule.rule);
      }
    }
    this.direct.set(key, found);
    return found;
  }

  private calleesOf(key: FunctionKey): readonly FunctionKey[] {
    const known = this.callees.get(key);
    if (known) return known;
    const entry = this.steps(key);
    const [module = ''] = key.split('#');
    const found: FunctionKey[] = [];
    if (entry) {
      for (const name of entry.calls) {
        if (entry.facts.functions.has(name)) found.push(`${module}#${name}`);
        const imported = entry.facts.imports.get(name);
        if (imported?.module.startsWith('lib/')) found.push(`${imported.module}#${imported.name}`);
      }
    }
    this.callees.set(key, found);
    return found;
  }

  /** Rules a function refuses by, in its body or in a lib/ function it names. */
  rulesReached(start: FunctionKey): Set<string> {
    const rules = new Set<string>();
    const seen = new Set<FunctionKey>([start]);
    const queue = [start];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      for (const rule of this.directRules(next)) rules.add(rule);
      for (const callee of this.calleesOf(next)) {
        if (!seen.has(callee)) {
          seen.add(callee);
          queue.push(callee);
        }
      }
    }
    return rules;
  }
}

const EQUALITY = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken]);

/** `x === 'not_authorized'` (either side, `==` too): true exactly when the server refused. */
function isRefusalTest(node: ts.Expression): node is ts.BinaryExpression {
  return (
    ts.isBinaryExpression(node) &&
    EQUALITY.has(node.operatorToken.kind) &&
    [node.left, node.right].some((side) => {
      const inner = unwrap(side);
      return ts.isStringLiteralLike(inner) && inner.text === 'not_authorized';
    })
  );
}

/**
 * The refusal tests that make a page branch leave: `if (result.error === 'not_authorized') redirect(…)`.
 * Every condition of an `&&` option must hold whenever one single result is
 * refused, so that refusal alone makes the page leave. A negated test
 * (`!== 'not_authorized'`), a partner on another result or an unrelated flag,
 * or a branch that does not redirect or call `notFound` leaves nothing.
 */
function refusalTestsLeaving(statement: ts.IfStatement): ts.BinaryExpression[] {
  const branch = statement.thenStatement;
  const leaves = (ts.isBlock(branch) ? branch.statements : [branch]).some((step) => {
    const value = ts.isExpressionStatement(step) || ts.isReturnStatement(step) ? step.expression : undefined;
    return (
      value !== undefined &&
      ts.isCallExpression(value) &&
      ts.isIdentifier(value.expression) &&
      LEAVING_CALLS.has(value.expression.text)
    );
  });
  if (!leaves) return [];
  return operands(statement.expression, ts.SyntaxKind.BarBarToken).flatMap((option) => {
    const parts = operands(option, ts.SyntaxKind.AmpersandAmpersandToken);
    const tests = parts.filter(isRefusalTest);
    const [result, ...others] = new Set(tests.map(refusedResult));
    if (result === undefined || others.length > 0) return [];
    const holdsOnRefusal = parts.every((part) =>
      isRefusalTest(part) ? refusedResult(part) === result : impliedByRefusal(part, result),
    );
    return holdsOnRefusal ? tests : [];
  });
}

/** The result binding a refusal test reads: `result` in `result.error === 'not_authorized'`. */
function refusedResult(test: ts.BinaryExpression): string | undefined {
  const side = [test.left, test.right].map(unwrap).find((part) => !ts.isStringLiteralLike(part));
  if (side && ts.isPropertyAccessExpression(side) && ts.isIdentifier(side.expression))
    return side.expression.text;
  return side && ts.isIdentifier(side) ? side.text : undefined;
}

/**
 * Whether a partner of a refusal test holds whenever that result is a refusal:
 * `'error' in result`, `result.error`, `!result.success`, `result.success === false`
 * or `!== true`. Any other partner (an unrelated flag) can let a refused result
 * fall through, so the branch exempts nothing.
 */
function impliedByRefusal(node: ts.Expression, result: string | undefined): boolean {
  if (result === undefined) return false;
  const inner = unwrap(node);
  const isField = (part: ts.Expression, field: string): boolean => {
    const value = unwrap(part);
    return (
      ts.isPropertyAccessExpression(value) &&
      ts.isIdentifier(value.expression) &&
      value.expression.text === result &&
      value.name.text === field
    );
  };
  if (isField(inner, 'error')) return true;
  if (ts.isPrefixUnaryExpression(inner))
    return inner.operator === ts.SyntaxKind.ExclamationToken && isField(inner.operand, 'success');
  if (!ts.isBinaryExpression(inner)) return false;
  const { left, operatorToken, right } = inner;
  if (operatorToken.kind === ts.SyntaxKind.InKeyword)
    return (
      ts.isStringLiteralLike(left) &&
      left.text === 'error' &&
      ts.isIdentifier(unwrap(right)) &&
      unwrap(right).getText() === result
    );
  const [field, literal] = isField(left, 'success') ? [left, right] : [right, left];
  if (!isField(field, 'success')) return false;
  const kind = unwrap(literal).kind;
  return (
    (EQUALITY.has(operatorToken.kind) && kind === ts.SyntaxKind.FalseKeyword) ||
    ((operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken) &&
      kind === ts.SyntaxKind.TrueKeyword)
  );
}

function withoutAwait(node: ts.Expression): ts.Expression {
  const inner = unwrap(node);
  return ts.isAwaitExpression(inner) ? withoutAwait(inner.expression) : inner;
}

/** The read calls of `Promise.all([…])`, by position, or undefined for another expression. */
function promiseAllReads(node: ts.Expression): readonly ts.Expression[] | undefined {
  const argument = ts.isCallExpression(node) ? node.arguments[0] : undefined;
  return argument &&
    ts.isCallExpression(node) &&
    node.expression.getText() === 'Promise.all' &&
    ts.isArrayLiteralExpression(argument)
    ? argument.elements
    : undefined;
}

/**
 * The functions whose results a page's leaving refusal test checks: `read` in
 * `const result = await read(); if (result.error === 'not_authorized') redirect(…)`,
 * through destructuring and `Promise.all` positions. A read the page imports
 * but whose result no leaving branch checks exempts nothing.
 */
function checkedReads(source: ts.SourceFile): Set<string> {
  const reads = new Set<string>();
  const scopeOf = (node: ts.Node): ts.Node =>
    ts.isFunctionLike(node.parent) || ts.isSourceFile(node.parent) ? node.parent : scopeOf(node.parent);
  const producers = (scope: ts.Node): Map<string, ts.Expression> => {
    const found = new Map<string, ts.Expression>();
    const bind = (name: ts.BindingName, value: ts.Expression): void => {
      const inner = withoutAwait(value);
      if (ts.isIdentifier(name)) found.set(name.text, inner);
      else if (ts.isObjectBindingPattern(name)) name.elements.forEach((element) => bind(element.name, inner));
      else
        name.elements.forEach((element, position) => {
          if (ts.isBindingElement(element)) bind(element.name, promiseAllReads(inner)?.[position] ?? inner);
        });
    };
    const visit = (node: ts.Node): void => {
      if (node !== scope && ts.isFunctionLike(node)) return;
      if (ts.isVariableDeclaration(node) && node.initializer) bind(node.name, node.initializer);
      ts.forEachChild(node, visit);
    };
    visit(scope);
    return found;
  };
  for (const statement of ifStatements(source)) {
    const tests = refusalTestsLeaving(statement);
    if (tests.length === 0) continue;
    const declared = producers(scopeOf(statement));
    const visit = (node: ts.Node): void => {
      const producer = ts.isIdentifier(node) ? declared.get(node.text) : undefined;
      const call = producer && withoutAwait(producer);
      if (call && ts.isCallExpression(call) && ts.isIdentifier(call.expression))
        reads.add(call.expression.text);
      ts.forEachChild(node, visit);
    };
    tests.forEach(visit);
  }
  return reads;
}

/** What the server's refusal branches say about each rule. */
export type RoleRuleFacts = {
  /** Each rule's guarded Server Actions. */
  readonly guarded: ReadonlyMap<string, readonly ExportReference[]>;
  /**
   * Each rule's pages that read through a lib/ function refusing by it and
   * leave on its `not_authorized`: a refused role never sees what they render,
   * because the server's own predicate answered first.
   */
  readonly refusingPages: ReadonlyMap<string, readonly string[]>;
};

/**
 * The Server Actions a `'use server'` module exports. The test passes
 * lib/testing/server-action-inventory.ts#exportedActions; this module stays
 * free of command-only imports.
 */
type ActionLister = (path: string, source: ts.SourceFile) => readonly { readonly name: string }[];

export function analyzeRoleRules(
  repository: RepositoryText,
  table: readonly RolePrecheck[],
  listActions: ActionLister,
): RoleRuleFacts {
  const index = new ReachIndex(repository, table);
  const guarded = new Map<string, ExportReference[]>(table.map((rule) => [rule.rule, []]));
  const refusingPages = new Map<string, string[]>(table.map((rule) => [rule.rule, []]));
  for (const [path, text] of repository) {
    if (!SOURCE_FILE.test(path)) continue;
    if (path.startsWith('lib/') && text.includes('use server')) {
      const source = index.facts(withoutExtension(path))?.source;
      for (const action of source ? listActions(path, source) : []) {
        if (action.name.startsWith('inline:')) continue;
        for (const rule of index.rulesReached(`${withoutExtension(path)}#${action.name}`))
          guarded.get(rule)?.push({ module: path, exportName: action.name });
      }
    }
    if (path.startsWith('app/') && text.includes("'not_authorized'")) {
      const page = index.facts(withoutExtension(path));
      const rules = new Set<string>();
      for (const name of page ? checkedReads(page.source) : []) {
        const imported = page?.imports.get(name);
        const key = imported ? `${imported.module}#${imported.name}` : `${withoutExtension(path)}#${name}`;
        for (const rule of index.rulesReached(key)) rules.add(rule);
      }
      for (const rule of rules) refusingPages.get(rule)?.push(path);
    }
  }
  return { guarded, refusingPages };
}

function comparesRoleLiteral(node: ts.Node): boolean {
  let found = false;
  const isRole = (side: ts.Expression): boolean => {
    const inner = unwrap(side);
    const name = ts.isPropertyAccessExpression(inner)
      ? inner.name.text
      : ts.isIdentifier(inner)
        ? inner.text
        : '';
    return /(?:^r|R)ole$/.test(name);
  };
  const isLiteral = (side: ts.Expression): boolean =>
    ts.isStringLiteralLike(side) && ROLE_LITERALS.has(side.text);
  const visit = (child: ts.Node): void => {
    if (
      ts.isBinaryExpression(child) &&
      [
        ts.SyntaxKind.EqualsEqualsEqualsToken,
        ts.SyntaxKind.ExclamationEqualsEqualsToken,
        ts.SyntaxKind.EqualsEqualsToken,
        ts.SyntaxKind.ExclamationEqualsToken,
      ].includes(child.operatorToken.kind) &&
      ((isRole(child.left) && isLiteral(child.right)) || (isLiteral(child.left) && isRole(child.right)))
    )
      found = true;
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/**
 * Refusals that compare a role with a literal instead of asking a rule's
 * predicate, in any product file outside the predicates themselves: the rule
 * would escape both the derived guard set and the views' check.
 */
export function findRawRoleRefusals(repository: RepositoryText): string[] {
  const findings: string[] = [];
  for (const [path, text] of repository) {
    if (!SOURCE_FILE.test(path) || isPredicateModule(path) || !/['"`](?:admin|employee)['"`]/.test(text))
      continue;
    const source = parseProductSource(path, text);
    for (const statement of ifStatements(source)) {
      if (refuses(statement, source) && comparesRoleLiteral(statement.expression)) {
        const line = source.getLineAndCharacterOfPosition(statement.getStart(source)).line + 1;
        findings.push(`${path}:${line}`);
      }
    }
  }
  return findings.sort();
}

function isPredicateModule(path: string): boolean {
  return /^lib\/[^/]+(?:\/[^/]+)*\/can-[a-z0-9-]+\.ts$/.test(path);
}

/**
 * Problems of the table and the predicates: a predicate outside
 * `lib/<domain>/can-*.ts` or missing, a predicate module with a value import
 * (it must stay pure, so the client asks the same rule), a context field the
 * action context does not compute with its predicate, an unreasoned or stale
 * exemption.
 */
export function findRolePrecheckTableProblems(
  repository: RepositoryText,
  table: readonly RolePrecheck[],
  { guarded }: RoleRuleFacts,
): string[] {
  const problems: string[] = [];
  for (const [path, text] of repository) {
    if (!isPredicateModule(path)) continue;
    const source = parseProductSource(path, text);
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly) continue;
      problems.push(`${path}: a predicate imports types only, so it stays pure`);
    }
  }
  const context = repository.get('lib/org/action-context.ts') ?? '';
  for (const rule of table) {
    const { module, exportName } = rule.predicate;
    if (!isPredicateModule(module)) problems.push(`${rule.rule}: ${module} is not lib/<domain>/can-*.ts`);
    if (!definesExport(repository.get(module) ?? '', exportName))
      problems.push(`${rule.rule}: ${module} does not export ${exportName}`);
    if (rule.contextField !== null && !new RegExp(`${rule.contextField}:\\s*${exportName}\\(`).test(context))
      problems.push(
        `${rule.rule}: lib/org/action-context.ts does not compute ${rule.contextField} with ${exportName}`,
      );
    if ((guarded.get(rule.rule) ?? []).length === 0)
      problems.push(`${rule.rule}: no Server Action refuses by ${exportName}`);
    for (const [file, reason] of Object.entries(rule.exempt)) {
      if (reason.length < MINIMUM_REASON_LENGTH)
        problems.push(
          `${rule.rule}: the exemption of ${file} needs a reason of ${MINIMUM_REASON_LENGTH} or more characters`,
        );
      const text = repository.get(file) ?? '';
      const imports = moduleFacts(file, text).imports;
      const usesGuarded = (guarded.get(rule.rule) ?? []).some((action) =>
        [...imports.values()].some(
          (entry) => entry.module === withoutExtension(action.module) && entry.name === action.exportName,
        ),
      );
      if (!usesGuarded) problems.push(`${rule.rule}: ${file} is exempt but imports none of its actions`);
    }
  }
  return problems;
}

/**
 * Views that import a guarded action and ask neither its predicate, a listed
 * prop or field, nor inherit one from every importer.
 */
export function findUnpairedRoleViews(
  repository: RepositoryText,
  table: readonly RolePrecheck[],
  { guarded, refusingPages }: RoleRuleFacts,
): UnpairedView[] {
  return findUnpairedActionViews(
    repository,
    table.map((rule) => {
      const leaving = (refusingPages.get(rule.rule) ?? []).map((page): [string, string] => [
        page,
        "Leaves on the guarded read's not_authorized before it renders.",
      ]);
      return {
        kind: rule.rule,
        predicate: rule.predicate,
        wrappers: [],
        actions: guarded.get(rule.rule) ?? [],
        screenedReads: [],
        props: rule.props,
        fields: [...(rule.contextField === null ? [] : [rule.contextField]), ...rule.props],
        exempt: { ...Object.fromEntries(leaving), ...rule.exempt },
      };
    }),
  );
}

/** Unpaired views as the baseline file keys them: view path to `<rule>:<action>` entries. */
export function breachesByView(unpaired: readonly UnpairedView[]): Record<string, string[]> {
  const byView: Record<string, string[]> = {};
  for (const finding of unpaired) {
    const entries = byView[finding.file] ?? [];
    entries.push(...finding.actions.map((action) => `${finding.kind}:${action}`));
    byView[finding.file] = entries.sort();
  }
  return Object.fromEntries(Object.entries(byView).sort(([left], [right]) => left.localeCompare(right)));
}
